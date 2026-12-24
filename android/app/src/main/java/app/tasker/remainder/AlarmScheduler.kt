package app.tasker.remainder

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build

object AlarmScheduler {
    const val EXTRA_ALARM_ID = "extra_alarm_id"
    const val EXTRA_ALARM_TITLE = "extra_alarm_title"
    const val EXTRA_ALARM_DESCRIPTION = "extra_alarm_description"
    const val EXTRA_ALARM_TIME = "extra_alarm_time"
    const val EXTRA_RINGTONE = "extra_ringtone"
    const val EXTRA_CUSTOM_RINGTONE_URL = "extra_custom_ringtone_url"
    const val EXTRA_VIBRATION = "extra_vibration"
    const val EXTRA_OCCURRENCE_KEY = "extra_occurrence_key"
    const val EXTRA_IS_TEST = "extra_is_test"

    private const val PREF_TRACKED_CODES = "tasker_scheduled_alarm_codes"
    private const val KEY_CODES = "codes"

    fun canScheduleExactAlarms(context: Context): Boolean {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            am.canScheduleExactAlarms()
        } else {
            true
        }
    }

    fun getScheduledAlarmCount(context: Context): Int {
        val prefs = context.applicationContext.getSharedPreferences(PREF_TRACKED_CODES, Context.MODE_PRIVATE)
        return (prefs.getStringSet(KEY_CODES, emptySet()) ?: emptySet()).size
    }

    fun rescheduleAll(context: Context) {
        TaskerNotificationChannels.ensureAllChannels(context)
        val alarms = AlarmStore.loadAlarms(context)
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val now = System.currentTimeMillis()

        val activeCodes = mutableSetOf<String>()
        for (alarm in alarms) {
            if (!alarm.isEnabled) {
                cancelAlarm(context, alarm.id)
                continue
            }
            val triggerMs = AlarmScheduleCalculator.resolveEffectiveTriggerMillis(alarm, now) ?: continue
            val clampedTriggerMs = if (triggerMs <= now) now + 1_200L else triggerMs
            val occurrenceKey = "${alarm.id}:${triggerMs / 60_000L}"
            if (alarm.lastDismissedOccurrenceKey == occurrenceKey ||
                AlarmStore.hasFiredOrDismissed(context, alarm.id, occurrenceKey)
            ) {
                continue
            }
            val reqCode = AlarmScheduleCalculator.stableRequestCode(alarm.id)
            activeCodes.add(reqCode.toString())
            val pending = buildAlarmPendingIntent(context, alarm, occurrenceKey, reqCode, isTest = false)
            scheduleExactClock(context, am, clampedTriggerMs, pending, reqCode)
        }

        // Cancel orphaned alarm intents that were removed/deleted
        val prefs = context.applicationContext.getSharedPreferences(PREF_TRACKED_CODES, Context.MODE_PRIVATE)
        val previous = prefs.getStringSet(KEY_CODES, emptySet()) ?: emptySet()
        for (oldCodeStr in previous) {
            if (!activeCodes.contains(oldCodeStr)) {
                val oldCode = oldCodeStr.toIntOrNull() ?: continue
                cancelPendingByCode(context, am, oldCode)
            }
        }
        prefs.edit().putStringSet(KEY_CODES, activeCodes).apply()
    }

    fun scheduleSnooze(
        context: Context,
        alarmId: String,
        minutes: Int,
        title: String,
        description: String,
        alarmTime: String,
        ringtone: String,
        customRingtoneUrl: String?,
        vibrationEnabled: Boolean,
    ) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val triggerMs = System.currentTimeMillis() + minutes * 60_000L
        val occurrenceKey = "${alarmId}:snooze:${triggerMs / 60_000L}"
        val reqCode = AlarmScheduleCalculator.stableRequestCode(alarmId)
        val spec = NativeAlarmSpec(
            id = alarmId,
            title = title,
            description = description,
            alarmTime = alarmTime,
            alarmDate = null,
            timezone = AlarmStore.getTimezone(context),
            repeatType = "once",
            repeatDays = emptyList(),
            ringtone = ringtone,
            customRingtoneUrl = customRingtoneUrl,
            vibrationEnabled = vibrationEnabled,
            isEnabled = true,
            nextTriggerAt = null,
            snoozedUntil = null,
            lastDismissedOccurrenceKey = null,
        )
        val pending = buildAlarmPendingIntent(context, spec, occurrenceKey, reqCode, isTest = false)
        scheduleExactClock(context, am, triggerMs, pending, reqCode)
    }

    fun scheduleTestAlarm5s(context: Context, customTitle: String = "TASKER Smart Alarm Test"): Long {
        TaskerNotificationChannels.ensureAllChannels(context)
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val triggerMs = System.currentTimeMillis() + 5_000L
        val spec = NativeAlarmSpec(
            id = "__test_alarm__",
            title = customTitle,
            description = "Native Android exact alarm & full-screen alert verification.",
            alarmTime = "00:00",
            alarmDate = null,
            timezone = AlarmStore.getTimezone(context),
            repeatType = "once",
            repeatDays = emptyList(),
            ringtone = "bell_tower",
            customRingtoneUrl = null,
            vibrationEnabled = true,
            isEnabled = true,
            nextTriggerAt = null,
            snoozedUntil = null,
            lastDismissedOccurrenceKey = null,
        )
        val reqCode = 9_999
        val pending = buildAlarmPendingIntent(
            context = context,
            alarm = spec,
            occurrenceKey = "test_${triggerMs}",
            requestCode = reqCode,
            isTest = true,
        )
        scheduleExactClock(context, am, triggerMs, pending, reqCode)
        return triggerMs
    }

    fun cancelAlarm(context: Context, alarmId: String) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val reqCode = AlarmScheduleCalculator.stableRequestCode(alarmId)
        cancelPendingByCode(context, am, reqCode)
    }

    fun cancelAll(context: Context) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val prefs = context.applicationContext.getSharedPreferences(PREF_TRACKED_CODES, Context.MODE_PRIVATE)
        val previous = prefs.getStringSet(KEY_CODES, emptySet()) ?: emptySet()
        for (codeStr in previous) {
            codeStr.toIntOrNull()?.let { cancelPendingByCode(context, am, it) }
        }
        cancelPendingByCode(context, am, 9_999)
        prefs.edit().remove(KEY_CODES).apply()
    }

    private fun scheduleExactClock(
        context: Context,
        am: AlarmManager,
        triggerMs: Long,
        operation: PendingIntent,
        requestCode: Int,
    ) {
        val showIntent = TaskerNotificationChannels.buildDeepLinkPendingIntent(
            context,
            "/alarms",
            requestCode + 2_000_000,
        )
        try {
            if (canScheduleExactAlarms(context)) {
                am.setAlarmClock(AlarmManager.AlarmClockInfo(triggerMs, showIntent), operation)
                return
            }
        } catch (_: SecurityException) {
            // Fall through to inexact/windowed alarm if exact alarm permission was revoked
        }
        try {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMs, operation)
        } catch (_: Exception) {
            am.set(AlarmManager.RTC_WAKEUP, triggerMs, operation)
        }
    }

    private fun cancelPendingByCode(context: Context, am: AlarmManager, requestCode: Int) {
        val intent = Intent(context, AlarmReceiver::class.java)
        val existing = PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
        )
        if (existing != null) {
            am.cancel(existing)
            existing.cancel()
        }
    }

    private fun buildAlarmPendingIntent(
        context: Context,
        alarm: NativeAlarmSpec,
        occurrenceKey: String,
        requestCode: Int,
        isTest: Boolean,
    ): PendingIntent {
        val intent = Intent(context, AlarmReceiver::class.java).apply {
            action = "app.tasker.remainder.ACTION_ALARM_TRIGGER_${alarm.id}"
            putExtra(EXTRA_ALARM_ID, alarm.id)
            putExtra(EXTRA_ALARM_TITLE, alarm.title)
            putExtra(EXTRA_ALARM_DESCRIPTION, alarm.description)
            putExtra(EXTRA_ALARM_TIME, alarm.alarmTime)
            putExtra(EXTRA_RINGTONE, alarm.ringtone)
            putExtra(EXTRA_CUSTOM_RINGTONE_URL, alarm.customRingtoneUrl ?: "")
            putExtra(EXTRA_VIBRATION, alarm.vibrationEnabled)
            putExtra(EXTRA_OCCURRENCE_KEY, occurrenceKey)
            putExtra(EXTRA_IS_TEST, isTest)
        }
        return PendingIntent.getBroadcast(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }
}
