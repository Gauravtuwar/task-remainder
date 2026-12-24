package app.tasker.remainder

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextClock
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import java.util.Calendar

class AlarmRingingActivity : AppCompatActivity() {

    private var alarmId: String = "__unknown__"
    private var alarmTitle: String = "TASKER Alarm"
    private var alarmDescription: String = ""
    private var alarmTime: String = ""
    private var ringtone: String = "default"
    private var customUrl: String = ""
    private var vibrationEnabled: Boolean = true
    private var occurrenceKey: String = ""
    private var isTest: Boolean = false

    private val closeReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            finish()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableLockscreenWakeFlags()

        alarmId = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_ID) ?: "__unknown__"
        alarmTitle = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_TITLE) ?: "TASKER Alarm"
        alarmDescription = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_DESCRIPTION) ?: ""
        alarmTime = intent.getStringExtra(AlarmScheduler.EXTRA_ALARM_TIME) ?: ""
        ringtone = intent.getStringExtra(AlarmScheduler.EXTRA_RINGTONE) ?: "default"
        customUrl = intent.getStringExtra(AlarmScheduler.EXTRA_CUSTOM_RINGTONE_URL) ?: ""
        vibrationEnabled = intent.getBooleanExtra(AlarmScheduler.EXTRA_VIBRATION, true)
        occurrenceKey = intent.getStringExtra(AlarmScheduler.EXTRA_OCCURRENCE_KEY) ?: ""
        isTest = intent.getBooleanExtra(AlarmScheduler.EXTRA_IS_TEST, false)

        val settings = AlarmStore.loadNotificationSettings(this)
        val km = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
        val hideSensitive = settings.hideSensitiveOnLockScreen && km.isKeyguardLocked

        val displayTitle = if (hideSensitive) "TASKER Smart Alarm" else alarmTitle
        val displaySubtitle = if (hideSensitive) {
            "Unlock your phone to view full alarm details"
        } else {
            alarmDescription.ifBlank { "Scheduled smart alarm reminder" }
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(56, 96, 56, 56)
            background = GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                intArrayOf(
                    Color.parseColor("#08131A"),
                    Color.parseColor("#0D242E"),
                    Color.parseColor("#09151B"),
                ),
            )
        }

        val badge = TextView(this).apply {
            text = if (isTest) "TASKER NATIVE ALARM TEST" else "TASKER SMART ALARM"
            textSize = 12f
            letterSpacing = 0.14f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.parseColor("#5EEAD4"))
            gravity = Gravity.CENTER
            setPadding(0, 24, 0, 24)
        }

        val clock = TextClock(this).apply {
            format12Hour = "hh:mm a"
            format24Hour = "HH:mm"
            textSize = 56f
            setTypeface(Typeface.DEFAULT, Typeface.BOLD)
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setPadding(0, 32, 0, 16)
        }

        val titleView = TextView(this).apply {
            text = displayTitle
            textSize = 24f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(Color.parseColor("#F8FAFC"))
            gravity = Gravity.CENTER
            setPadding(0, 24, 0, 12)
        }

        val descView = TextView(this).apply {
            text = displaySubtitle
            textSize = 15f
            setTextColor(Color.parseColor("#CBD5E1"))
            gravity = Gravity.CENTER
            setPadding(0, 0, 0, 48)
        }

        val dismissButton = createPillButton(
            label = "Dismiss Alarm",
            bgColor = Color.parseColor("#0F766E"),
            textColor = Color.WHITE,
        ).apply {
            setOnClickListener { dispatchAlarmAction(AlarmActionReceiver.ACTION_DISMISS) }
        }

        val snoozeRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(0, 28, 0, 28)
        }

        val snooze5 = createPillButton(
            label = "Snooze 5 min",
            bgColor = Color.parseColor("#1E293B"),
            textColor = Color.parseColor("#E2E8F0"),
        ).apply {
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginEnd = 16
            }
            setOnClickListener { dispatchAlarmAction(AlarmActionReceiver.ACTION_SNOOZE_5) }
        }

        val snooze10 = createPillButton(
            label = "Snooze 10 min",
            bgColor = Color.parseColor("#1E293B"),
            textColor = Color.parseColor("#E2E8F0"),
        ).apply {
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                marginStart = 16
            }
            setOnClickListener { dispatchAlarmAction(AlarmActionReceiver.ACTION_SNOOZE_10) }
        }

        snoozeRow.addView(snooze5)
        snoozeRow.addView(snooze10)

        val spacer = LinearLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1f,
            )
        }

        val credit = TextView(this).apply {
            val year = Calendar.getInstance().get(Calendar.YEAR)
            text = "Developed by Gaurav Tuwar © $year"
            textSize = 11f
            setTextColor(Color.parseColor("#94A3B8"))
            gravity = Gravity.CENTER
            setPadding(0, 24, 0, 8)
        }

        root.addView(badge)
        root.addView(clock)
        root.addView(titleView)
        root.addView(descView)
        root.addView(dismissButton)
        root.addView(snoozeRow)
        root.addView(spacer)
        root.addView(credit)

        setContentView(root)

        ContextCompat.registerReceiver(
            this,
            closeReceiver,
            IntentFilter(AlarmActionReceiver.ACTION_CLOSE_RINGING_UI),
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )
    }

    private fun createPillButton(label: String, bgColor: Int, textColor: Int): Button {
        return Button(this).apply {
            text = label
            isAllCaps = false
            textSize = 16f
            setTypeface(typeface, Typeface.BOLD)
            setTextColor(textColor)
            setPadding(44, 34, 44, 34)
            background = GradientDrawable().apply {
                cornerRadius = 40f
                setColor(bgColor)
            }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
        }
    }

    private fun enableLockscreenWakeFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                    WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD,
            )
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private fun dispatchAlarmAction(action: String) {
        val intent = Intent(this, AlarmActionReceiver::class.java).apply {
            this.action = action
            putExtra(AlarmScheduler.EXTRA_ALARM_ID, alarmId)
            putExtra(AlarmScheduler.EXTRA_ALARM_TITLE, alarmTitle)
            putExtra(AlarmScheduler.EXTRA_ALARM_DESCRIPTION, alarmDescription)
            putExtra(AlarmScheduler.EXTRA_ALARM_TIME, alarmTime)
            putExtra(AlarmScheduler.EXTRA_RINGTONE, ringtone)
            putExtra(AlarmScheduler.EXTRA_CUSTOM_RINGTONE_URL, customUrl)
            putExtra(AlarmScheduler.EXTRA_VIBRATION, vibrationEnabled)
            putExtra(AlarmScheduler.EXTRA_OCCURRENCE_KEY, occurrenceKey)
            putExtra(AlarmScheduler.EXTRA_IS_TEST, isTest)
        }
        sendBroadcast(intent)
        finish()
    }

    override fun onDestroy() {
        try {
            unregisterReceiver(closeReceiver)
        } catch (_: Exception) {
        }
        super.onDestroy()
    }
}
