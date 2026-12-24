package app.tasker.remainder

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

class AlarmRingingService : Service() {

    companion object {
        const val ACTION_START_RINGING = "app.tasker.remainder.START_RINGING"
        const val ACTION_STOP_RINGING = "app.tasker.remainder.STOP_RINGING"
        const val NOTIF_ID_RINGING = 4041
        private const val AUTO_TIMEOUT_MS = 5 * 60 * 1000L
    }

    private var mediaPlayer: MediaPlayer? = null
    private var vibrator: Vibrator? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private val handler = Handler(Looper.getMainLooper())
    private val stopTimeoutRunnable = Runnable {
        stopRingingAndSelf()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP_RINGING) {
            stopRingingAndSelf()
            return START_NOT_STICKY
        }

        TaskerNotificationChannels.ensureAllChannels(this)

        val alarmId = intent?.getStringExtra(AlarmScheduler.EXTRA_ALARM_ID) ?: "__unknown__"
        val title = intent?.getStringExtra(AlarmScheduler.EXTRA_ALARM_TITLE) ?: "TASKER Alarm"
        val description = intent?.getStringExtra(AlarmScheduler.EXTRA_ALARM_DESCRIPTION) ?: ""
        val alarmTime = intent?.getStringExtra(AlarmScheduler.EXTRA_ALARM_TIME) ?: ""
        val ringtone = intent?.getStringExtra(AlarmScheduler.EXTRA_RINGTONE) ?: "default"
        val customUrl = intent?.getStringExtra(AlarmScheduler.EXTRA_CUSTOM_RINGTONE_URL) ?: ""
        val vibrationEnabled = intent?.getBooleanExtra(AlarmScheduler.EXTRA_VIBRATION, true) ?: true
        val occurrenceKey = intent?.getStringExtra(AlarmScheduler.EXTRA_OCCURRENCE_KEY) ?: ""
        val isTest = intent?.getBooleanExtra(AlarmScheduler.EXTRA_IS_TEST, false) ?: false

        val settings = AlarmStore.loadNotificationSettings(this)

        val fullScreenIntent = Intent(this, AlarmRingingActivity::class.java).apply {
            this.flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_NO_USER_ACTION
            putExtra(AlarmScheduler.EXTRA_ALARM_ID, alarmId)
            putExtra(AlarmScheduler.EXTRA_ALARM_TITLE, title)
            putExtra(AlarmScheduler.EXTRA_ALARM_DESCRIPTION, description)
            putExtra(AlarmScheduler.EXTRA_ALARM_TIME, alarmTime)
            putExtra(AlarmScheduler.EXTRA_RINGTONE, ringtone)
            putExtra(AlarmScheduler.EXTRA_CUSTOM_RINGTONE_URL, customUrl)
            putExtra(AlarmScheduler.EXTRA_VIBRATION, vibrationEnabled)
            putExtra(AlarmScheduler.EXTRA_OCCURRENCE_KEY, occurrenceKey)
            putExtra(AlarmScheduler.EXTRA_IS_TEST, isTest)
        }
        val fullScreenPending = PendingIntent.getActivity(
            this,
            5101,
            fullScreenIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val snooze5Pending = buildActionPending(
            AlarmActionReceiver.ACTION_SNOOZE_5,
            5102,
            alarmId,
            title,
            description,
            alarmTime,
            ringtone,
            customUrl,
            vibrationEnabled,
            occurrenceKey,
            isTest,
        )
        val snooze10Pending = buildActionPending(
            AlarmActionReceiver.ACTION_SNOOZE_10,
            5103,
            alarmId,
            title,
            description,
            alarmTime,
            ringtone,
            customUrl,
            vibrationEnabled,
            occurrenceKey,
            isTest,
        )
        val dismissPending = buildActionPending(
            AlarmActionReceiver.ACTION_DISMISS,
            5104,
            alarmId,
            title,
            description,
            alarmTime,
            ringtone,
            customUrl,
            vibrationEnabled,
            occurrenceKey,
            isTest,
        )

        val publicVersion = TaskerNotificationChannels.buildPublicLockscreenNotification(
            context = this,
            channelId = TaskerNotificationChannels.CHANNEL_ALARMS,
            genericTitle = "TASKER Smart Alarm",
            genericBody = if (alarmTime.isNotEmpty()) "Alarm at $alarmTime" else "Scheduled alarm is ringing",
        )

        val builder = NotificationCompat.Builder(this, TaskerNotificationChannels.CHANNEL_ALARMS)
            .setSmallIcon(R.drawable.tasker_logo)
            .setContentTitle(title)
            .setContentText(description.ifBlank { "Tap to open alarm controls" })
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setOngoing(true)
            .setAutoCancel(false)
            .setFullScreenIntent(fullScreenPending, true)
            .setContentIntent(fullScreenPending)
            .addAction(0, "Snooze 5m", snooze5Pending)
            .addAction(0, "Snooze 10m", snooze10Pending)
            .addAction(0, "Dismiss", dismissPending)
            .setVisibility(
                if (settings.hideSensitiveOnLockScreen) NotificationCompat.VISIBILITY_PRIVATE
                else NotificationCompat.VISIBILITY_PUBLIC,
            )
            .setPublicVersion(publicVersion)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)

        val notification: Notification = builder.build()
        val serviceType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        } else {
            0
        }
        ServiceCompat.startForeground(this, NOTIF_ID_RINGING, notification, serviceType)

        acquireWakeLock()
        startAlarmAudio(ringtone, customUrl)
        if (vibrationEnabled) {
            startVibration()
        }

        // Attempt direct activity presentation when screen is unlocked / app in foreground
        try {
            startActivity(fullScreenIntent)
        } catch (_: Exception) {
            // Full-screen intent on notification handles background restriction cleanly
        }

        handler.removeCallbacks(stopTimeoutRunnable)
        handler.postDelayed(stopTimeoutRunnable, AUTO_TIMEOUT_MS)

        return START_NOT_STICKY
    }

    private fun buildActionPending(
        action: String,
        reqCode: Int,
        alarmId: String,
        title: String,
        description: String,
        alarmTime: String,
        ringtone: String,
        customUrl: String,
        vibrationEnabled: Boolean,
        occurrenceKey: String,
        isTest: Boolean,
    ): PendingIntent {
        val intent = Intent(this, AlarmActionReceiver::class.java).apply {
            this.action = action
            putExtra(AlarmScheduler.EXTRA_ALARM_ID, alarmId)
            putExtra(AlarmScheduler.EXTRA_ALARM_TITLE, title)
            putExtra(AlarmScheduler.EXTRA_ALARM_DESCRIPTION, description)
            putExtra(AlarmScheduler.EXTRA_ALARM_TIME, alarmTime)
            putExtra(AlarmScheduler.EXTRA_RINGTONE, ringtone)
            putExtra(AlarmScheduler.EXTRA_CUSTOM_RINGTONE_URL, customUrl)
            putExtra(AlarmScheduler.EXTRA_VIBRATION, vibrationEnabled)
            putExtra(AlarmScheduler.EXTRA_OCCURRENCE_KEY, occurrenceKey)
            putExtra(AlarmScheduler.EXTRA_IS_TEST, isTest)
        }
        return PendingIntent.getBroadcast(
            this,
            reqCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun acquireWakeLock() {
        try {
            wakeLock?.let { if (it.isHeld) it.release() }
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tasker:RingingServiceLock").apply {
                acquire(AUTO_TIMEOUT_MS + 10_000L)
            }
        } catch (_: Exception) {
        }
    }

    private fun startAlarmAudio(ringtone: String, customUrl: String) {
        stopAudio()
        val resolvedCustom = customUrl.trim()
        if (resolvedCustom.isNotEmpty() && ringtone == "custom") {
            val fullUrl = when {
                resolvedCustom.startsWith("https://") -> resolvedCustom
                resolvedCustom.startsWith("/") -> AlarmStore.getApiBaseUrl(this) + resolvedCustom
                else -> ""
            }
            if (fullUrl.isNotEmpty()) {
                try {
                    val mp = MediaPlayer().apply {
                        setAudioAttributes(
                            AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_ALARM)
                                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                                .build(),
                        )
                        isLooping = true
                        setOnPreparedListener { it.start() }
                        setOnErrorListener { failedPlayer, _, _ ->
                            try {
                                failedPlayer.release()
                            } catch (_: Exception) {
                            }
                            playBuiltInRingtone("bell_tower")
                            true
                        }
                        setDataSource(fullUrl)
                        prepareAsync()
                    }
                    mediaPlayer = mp
                    return
                } catch (_: Exception) {
                    // Fallback to bundled alarm sound below
                }
            }
        }
        playBuiltInRingtone(ringtone)
    }

    private fun playBuiltInRingtone(ringtone: String) {
        stopAudio()
        val rawResId = when (ringtone) {
            "bell_tower", "bell-tower" -> R.raw.bell_tower
            "crystal_chime", "crystal-chime" -> R.raw.crystal_chime
            "gentle_breeze", "gentle-breeze" -> R.raw.gentle_breeze
            "rooster_morning", "rooster-morning" -> R.raw.rooster_morning
            else -> R.raw.bell_tower
        }

        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        try {
            val uri = Uri.parse("android.resource://$packageName/$rawResId")
            val mp = MediaPlayer().apply {
                setAudioAttributes(attrs)
                setDataSource(applicationContext, uri)
                isLooping = true
                prepare()
                start()
            }
            mediaPlayer = mp
        } catch (_: Exception) {
            try {
                val systemAlarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                    ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                val mp = MediaPlayer().apply {
                    setAudioAttributes(attrs)
                    setDataSource(applicationContext, systemAlarmUri)
                    isLooping = true
                    prepare()
                    start()
                }
                mediaPlayer = mp
            } catch (_: Exception) {
            }
        }
    }

    private fun startVibration() {
        stopVibration()
        val v = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
            vm.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
        }
        vibrator = v
        if (!v.hasVibrator()) return
        val pattern = longArrayOf(0L, 450L, 250L, 650L, 450L)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            v.vibrate(VibrationEffect.createWaveform(pattern, 0))
        } else {
            @Suppress("DEPRECATION")
            v.vibrate(pattern, 0)
        }
    }

    private fun stopAudio() {
        try {
            mediaPlayer?.let {
                if (it.isPlaying) it.stop()
                it.release()
            }
        } catch (_: Exception) {
        }
        mediaPlayer = null
    }

    private fun stopVibration() {
        try {
            vibrator?.cancel()
        } catch (_: Exception) {
        }
        vibrator = null
    }

    private fun stopRingingAndSelf() {
        handler.removeCallbacks(stopTimeoutRunnable)
        stopAudio()
        stopVibration()
        try {
            wakeLock?.let { if (it.isHeld) it.release() }
        } catch (_: Exception) {
        }
        wakeLock = null
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        handler.removeCallbacks(stopTimeoutRunnable)
        stopAudio()
        stopVibration()
        try {
            wakeLock?.let { if (it.isHeld) it.release() }
        } catch (_: Exception) {
        }
        wakeLock = null
        super.onDestroy()
    }
}
