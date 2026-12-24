package app.tasker.remainder

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import androidx.core.content.ContextCompat

class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tasker:AlarmReceiverLock")
        wakeLock.acquire(15_000L)

        try {
            val alarmId = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_ID) ?: return
            val occurrenceKey = intent.getStringExtra(AlarmScheduler.EXTRA_OCCURRENCE_KEY) ?: ""
            val isTest = intent.getBooleanExtra(AlarmScheduler.EXTRA_IS_TEST, false)

            if (!isTest) {
                val activeAlarm = AlarmStore.loadAlarms(context).firstOrNull { it.id == alarmId }
                if (activeAlarm == null || !activeAlarm.isEnabled) {
                    return
                }
                if (occurrenceKey.isNotEmpty() && AlarmStore.hasFiredOrDismissed(context, alarmId, occurrenceKey)) {
                    return
                }
                if (occurrenceKey.isNotEmpty()) {
                    AlarmStore.markFired(context, alarmId, occurrenceKey)
                }
            }

            val serviceIntent = Intent(context, AlarmRingingService::class.java).apply {
                action = AlarmRingingService.ACTION_START_RINGING
                putExtra(AlarmScheduler.EXTRA_ALARM_ID, alarmId)
                putExtra(AlarmScheduler.EXTRA_ALARM_TITLE, intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_TITLE) ?: "TASKER Alarm")
                putExtra(AlarmScheduler.EXTRA_ALARM_DESCRIPTION, intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_DESCRIPTION) ?: "")
                putExtra(AlarmScheduler.EXTRA_ALARM_TIME, intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_TIME) ?: "")
                putExtra(AlarmScheduler.EXTRA_RINGTONE, intent.getStringExtra(AlarmScheduler.EXTRA_RINGTONE) ?: "default")
                putExtra(AlarmScheduler.EXTRA_CUSTOM_RINGTONE_URL, intent.getStringExtra(AlarmScheduler.EXTRA_CUSTOM_RINGTONE_URL) ?: "")
                putExtra(AlarmScheduler.EXTRA_VIBRATION, intent.getBooleanExtra(AlarmScheduler.EXTRA_VIBRATION, true))
                putExtra(AlarmScheduler.EXTRA_OCCURRENCE_KEY, occurrenceKey)
                putExtra(AlarmScheduler.EXTRA_IS_TEST, isTest)
            }
            ContextCompat.startForegroundService(context, serviceIntent)
        } finally {
            if (wakeLock.isHeld) {
                wakeLock.release()
            }
        }
    }
}
