package app.tasker.remainder

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.webkit.JavascriptInterface
import androidx.core.content.ContextCompat
import org.json.JSONObject

class TaskerJsBridge(
    private val activity: MainActivity,
) {

    @JavascriptInterface
    fun getCapabilitiesJson(): String {
        val pm = activity.getSystemService(Context.POWER_SERVICE) as PowerManager
        val ignoringBattery = pm.isIgnoringBatteryOptimizations(activity.packageName)
        val hasNotificationPermission = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                activity,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
        val versionName = try {
            activity.packageManager.getPackageInfo(activity.packageName, 0).versionName ?: "1.0"
        } catch (_: Exception) {
            "1.0"
        }
        return JSONObject()
            .put("isNativeAndroidApp", true)
            .put("sdkInt", Build.VERSION.SDK_INT)
            .put("hasNotificationPermission", hasNotificationPermission)
            .put("canScheduleExactAlarms", AlarmScheduler.canScheduleExactAlarms(activity))
            .put("isIgnoringBatteryOptimizations", ignoringBattery)
            .put("scheduledAlarmCount", AlarmScheduler.getScheduledAlarmCount(activity))
            .put("appVersion", versionName)
            .toString()
    }

    @JavascriptInterface
    fun syncAlarmsJson(alarmsJson: String) {
        AlarmStore.saveAlarmsJson(activity, alarmsJson)
        AlarmScheduler.rescheduleAll(activity)
    }

    @JavascriptInterface
    fun syncConfigJson(configJson: String) {
        AlarmStore.saveConfigJson(activity, configJson)
        TaskerNotificationChannels.ensureAllChannels(activity)
    }

    @JavascriptInterface
    fun requestNotificationPermission() {
        activity.runOnUiThread {
            activity.requestPostNotificationsPermissionFromBridge()
        }
    }

    @JavascriptInterface
    fun openExactAlarmSettings() {
        activity.runOnUiThread {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
                    data = Uri.parse("package:${activity.packageName}")
                }
                try {
                    activity.startActivity(intent)
                } catch (_: Exception) {
                    openSystemNotificationSettings()
                }
            } else {
                openSystemNotificationSettings()
            }
        }
    }

    @JavascriptInterface
    fun requestBatteryOptimizationExemption() {
        activity.runOnUiThread {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:${activity.packageName}")
            }
            try {
                activity.startActivity(intent)
            } catch (_: Exception) {
                val fallback = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                try {
                    activity.startActivity(fallback)
                } catch (_: Exception) {
                }
            }
        }
    }

    @JavascriptInterface
    fun scheduleTestAlarm(title: String?): Boolean {
        return try {
            val safeTitle = title?.trim().orEmpty().ifBlank { "TASKER Smart Alarm Test" }
            AlarmScheduler.scheduleTestAlarm5s(activity, safeTitle)
            true
        } catch (_: Exception) {
            false
        }
    }

    @JavascriptInterface
    fun openSystemNotificationSettings() {
        activity.runOnUiThread {
            val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
            }
            try {
                activity.startActivity(intent)
            } catch (_: Exception) {
            }
        }
    }

    @JavascriptInterface
    fun clearUserData() {
        AlarmScheduler.cancelAll(activity)
        AlarmStore.clearAllUserData(activity)
    }
}
