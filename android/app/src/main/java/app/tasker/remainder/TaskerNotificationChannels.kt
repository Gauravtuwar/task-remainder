package app.tasker.remainder

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat

object TaskerNotificationChannels {
    const val CHANNEL_ALARMS = "tasker_alarms"
    const val CHANNEL_TASKS = "tasker_tasks"
    const val CHANNEL_HABITS = "tasker_habits"
    const val CHANNEL_STREAKS = "tasker_streaks"
    const val CHANNEL_PLANNER = "tasker_planner"
    const val CHANNEL_CALENDAR = "tasker_calendar"

    fun ensureAllChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        val alarmSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val alarmAttrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        val channels = listOf(
            NotificationChannel(
                CHANNEL_ALARMS,
                "Smart Alarms",
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = "Full-screen wake-up & task smart alarms"
                setBypassDnd(true)
                enableVibration(true)
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
                setSound(alarmSound, alarmAttrs)
            },
            NotificationChannel(
                CHANNEL_TASKS,
                "Task Reminders & Deadlines",
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = "Scheduled task alerts and approaching deadlines"
                enableVibration(true)
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            },
            NotificationChannel(
                CHANNEL_HABITS,
                "Habit Reminders",
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply {
                description = "Daily habit check-ins"
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            },
            NotificationChannel(
                CHANNEL_STREAKS,
                "Streak Protection",
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply {
                description = "Daily streak status and freeze alerts"
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            },
            NotificationChannel(
                CHANNEL_PLANNER,
                "Daily Planning",
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply {
                description = "AI Daily Planner schedule updates"
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            },
            NotificationChannel(
                CHANNEL_CALENDAR,
                "Calendar Events",
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = "Synced calendar schedule notifications"
                lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            },
        )
        nm.createNotificationChannels(channels)
    }

    fun buildDeepLinkPendingIntent(
        context: Context,
        routePath: String,
        requestCode: Int,
    ): PendingIntent {
        val safePath = AlarmScheduleCalculator.sanitizeDeepLinkPath(routePath)
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("tasker_deep_link", safePath)
        }
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    fun buildPublicLockscreenNotification(
        context: Context,
        channelId: String,
        genericTitle: String,
        genericBody: String,
    ): Notification {
        return NotificationCompat.Builder(context, channelId)
            .setSmallIcon(R.drawable.tasker_logo)
            .setContentTitle(genericTitle)
            .setContentText(genericBody)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build()
    }
}
