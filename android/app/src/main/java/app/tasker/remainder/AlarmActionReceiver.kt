package app.tasker.remainder

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import java.time.Instant

class AlarmActionReceiver : BroadcastReceiver() {
    companion object {
        const val ACTION_DISMISS = "app.tasker.remainder.ACTION_ALARM_DISMISS"
        const val ACTION_SNOOZE_5 = "app.tasker.remainder.ACTION_ALARM_SNOOZE_5"
        const val ACTION_SNOOZE_10 = "app.tasker.remainder.ACTION_ALARM_SNOOZE_10"
        const val ACTION_CLOSE_RINGING_UI = "app.tasker.remainder.CLOSE_RINGING_UI"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        val alarmId = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_ID) ?: return
        val title = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_TITLE) ?: "TASKER Alarm"
        val description = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_DESCRIPTION) ?: ""
        val alarmTime = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_TIME) ?: "07:00"
        val ringtone = intent.getStringExtra(AlarmScheduler.EXTRA_RINGTONE) ?: "default"
        val customUrl = intent.getStringExtra(AlarmScheduler.EXTRA_CUSTOM_RINGTONE_URL)
        val vibration = intent.getBooleanExtra(AlarmScheduler.EXTRA_VIBRATION, true)
        val occurrenceKey = intent.getStringExtra(AlarmScheduler.EXTRA_OCCURRENCE_KEY) ?: ""
        val isTest = intent.getBooleanExtra(AlarmScheduler.EXTRA_IS_TEST, false)

        // Stop ringing service & close ringing screen
        val stopServiceIntent = Intent(context, AlarmRingingService::class.java).apply {
            this.action = AlarmRingingService.ACTION_STOP_RINGING
        }
        context.startService(stopServiceIntent)
        context.sendBroadcast(Intent(ACTION_CLOSE_RINGING_UI).setPackage(context.packageName))

        if (isTest || alarmId == "__test_alarm__") {
            return
        }

        if (occurrenceKey.isNotEmpty()) {
            AlarmStore.markDismissed(context, alarmId, occurrenceKey)
        }

        val apiAction = when (action) {
            ACTION_SNOOZE_5 -> {
                val snoozeUntil = Instant.ofEpochMilli(System.currentTimeMillis() + 5 * 60_000L).toString()
                AlarmStore.updateAlarmAfterSnoozeOrDismiss(context, alarmId, "snooze_5", occurrenceKey, snoozeUntil)
                AlarmScheduler.scheduleSnooze(
                    context,
                    alarmId,
                    5,
                    title,
                    description,
                    alarmTime,
                    ringtone,
                    customUrl,
                    vibration,
                )
                "snooze_5"
            }
            ACTION_SNOOZE_10 -> {
                val snoozeUntil = Instant.ofEpochMilli(System.currentTimeMillis() + 10 * 60_000L).toString()
                AlarmStore.updateAlarmAfterSnoozeOrDismiss(context, alarmId, "snooze_10", occurrenceKey, snoozeUntil)
                AlarmScheduler.scheduleSnooze(
                    context,
                    alarmId,
                    10,
                    title,
                    description,
                    alarmTime,
                    ringtone,
                    customUrl,
                    vibration,
                )
                "snooze_10"
            }
            else -> {
                AlarmStore.updateAlarmAfterSnoozeOrDismiss(context, alarmId, "dismiss", occurrenceKey, null)
                AlarmScheduler.rescheduleAll(context)
                "dismiss"
            }
        }

        AlarmStore.enqueuePendingAction(context, alarmId, apiAction, occurrenceKey)
        AlarmSyncWorker.enqueueOneTime(context)
    }
}
