package app.tasker.remainder

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

object AlarmStore {
    private const val PREFS_NAME = "tasker_native_store"
    private const val KEY_ALARMS_JSON = "alarms_json"
    private const val KEY_NOTIF_SETTINGS_JSON = "notif_settings_json"
    private const val KEY_TIMEZONE = "user_timezone"
    private const val KEY_API_BASE_URL = "api_base_url"
    private const val KEY_USER_ID = "user_id"
    private const val KEY_FIRED_OCCURRENCES = "fired_occurrences"
    private const val KEY_DISMISSED_OCCURRENCES = "dismissed_occurrences"
    private const val KEY_PENDING_ACTIONS_JSON = "pending_actions_json"
    private const val DEFAULT_BASE_URL = "https://task-remainder-puce.vercel.app"

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun saveAlarmsJson(context: Context, json: String) {
        prefs(context).edit().putString(KEY_ALARMS_JSON, json).apply()
    }

    fun loadAlarms(context: Context): List<NativeAlarmSpec> {
        val raw = prefs(context).getString(KEY_ALARMS_JSON, "[]") ?: "[]"
        return AlarmScheduleCalculator.parseAlarmsJson(raw)
    }

    fun saveConfigJson(context: Context, rawConfigJson: String) {
        try {
            val obj = JSONObject(rawConfigJson)
            val editor = prefs(context).edit()
            val uid = obj.optString("userId", "")
            if (uid.isNotBlank()) editor.putString(KEY_USER_ID, uid)
            val tz = obj.optString("timezone", "")
            if (tz.isNotBlank()) editor.putString(KEY_TIMEZONE, tz)
            val baseUrl = obj.optString("apiBaseUrl", "").trim().trimEnd('/')
            if (baseUrl.startsWith("https://") || baseUrl.startsWith("http://")) {
                editor.putString(KEY_API_BASE_URL, baseUrl)
            }
            val notifObj = obj.optJSONObject("notificationSettings")
            if (notifObj != null) {
                editor.putString(KEY_NOTIF_SETTINGS_JSON, notifObj.toString())
            }
            editor.apply()
        } catch (_: Exception) {
            // ignore malformed bridge config
        }
    }

    fun loadNotificationSettings(context: Context): NativeNotificationSettings {
        val raw = prefs(context).getString(KEY_NOTIF_SETTINGS_JSON, null) ?: return NativeNotificationSettings()
        return try {
            AlarmScheduleCalculator.parseNotificationSettings(JSONObject(raw))
        } catch (_: Exception) {
            NativeNotificationSettings()
        }
    }

    fun getTimezone(context: Context): String {
        return prefs(context).getString(KEY_TIMEZONE, "UTC") ?: "UTC"
    }

    fun getApiBaseUrl(context: Context): String {
        return prefs(context).getString(KEY_API_BASE_URL, DEFAULT_BASE_URL) ?: DEFAULT_BASE_URL
    }

    fun getUserId(context: Context): String? {
        return prefs(context).getString(KEY_USER_ID, null)?.ifBlank { null }
    }

    fun hasFiredOrDismissed(context: Context, alarmId: String, occurrenceKey: String): Boolean {
        val key = "$alarmId|$occurrenceKey"
        val fired = prefs(context).getStringSet(KEY_FIRED_OCCURRENCES, emptySet()) ?: emptySet()
        val dismissed = prefs(context).getStringSet(KEY_DISMISSED_OCCURRENCES, emptySet()) ?: emptySet()
        return fired.contains(key) || dismissed.contains(key)
    }

    fun markFired(context: Context, alarmId: String, occurrenceKey: String) {
        addOccurrenceMarker(context, KEY_FIRED_OCCURRENCES, "$alarmId|$occurrenceKey")
    }

    fun markDismissed(context: Context, alarmId: String, occurrenceKey: String) {
        addOccurrenceMarker(context, KEY_DISMISSED_OCCURRENCES, "$alarmId|$occurrenceKey")
    }

    fun updateAlarmAfterSnoozeOrDismiss(
        context: Context,
        alarmId: String,
        action: String,
        occurrenceKey: String,
        snoozedUntilIso: String?,
    ) {
        val alarms = loadAlarms(context).toMutableList()
        val idx = alarms.indexOfFirst { it.id == alarmId }
        if (idx >= 0) {
            val current = alarms[idx]
            val updated = when (action) {
                "snooze_5", "snooze_10" -> current.copy(
                    snoozedUntil = snoozedUntilIso,
                    lastDismissedOccurrenceKey = occurrenceKey,
                )
                "dismiss" -> {
                    val nextDisable = current.repeatType == "once"
                    current.copy(
                        snoozedUntil = null,
                        isEnabled = if (nextDisable) false else current.isEnabled,
                        lastDismissedOccurrenceKey = occurrenceKey,
                        nextTriggerAt = null,
                    )
                }
                else -> current
            }
            alarms[idx] = updated
            saveAlarmsJson(context, serializeAlarms(alarms))
        }
    }

    fun enqueuePendingAction(context: Context, alarmId: String, action: String, occurrenceKey: String) {
        val raw = prefs(context).getString(KEY_PENDING_ACTIONS_JSON, "[]") ?: "[]"
        val arr = try { JSONArray(raw) } catch (_: Exception) { JSONArray() }
        val entry = JSONObject()
            .put("alarmId", alarmId)
            .put("action", action)
            .put("occurrenceKey", occurrenceKey)
            .put("queuedAt", System.currentTimeMillis())
        arr.put(entry)
        prefs(context).edit().putString(KEY_PENDING_ACTIONS_JSON, arr.toString()).apply()
    }

    fun drainPendingActions(context: Context): List<JSONObject> {
        val raw = prefs(context).getString(KEY_PENDING_ACTIONS_JSON, "[]") ?: "[]"
        val arr = try { JSONArray(raw) } catch (_: Exception) { JSONArray() }
        val list = mutableListOf<JSONObject>()
        for (i in 0 until arr.length()) {
            arr.optJSONObject(i)?.let { list.add(it) }
        }
        return list
    }

    fun replacePendingActions(context: Context, remaining: List<JSONObject>) {
        val arr = JSONArray()
        for (item in remaining) arr.put(item)
        prefs(context).edit().putString(KEY_PENDING_ACTIONS_JSON, arr.toString()).apply()
    }

    fun clearAllUserData(context: Context) {
        prefs(context).edit()
            .remove(KEY_ALARMS_JSON)
            .remove(KEY_USER_ID)
            .remove(KEY_FIRED_OCCURRENCES)
            .remove(KEY_DISMISSED_OCCURRENCES)
            .remove(KEY_PENDING_ACTIONS_JSON)
            .apply()
    }

    private fun addOccurrenceMarker(context: Context, prefKey: String, entry: String) {
        val current = prefs(context).getStringSet(prefKey, emptySet())?.toMutableSet() ?: mutableSetOf()
        current.add(entry)
        if (current.size > 200) {
            val trimmed = current.toList().takeLast(120).toSet()
            prefs(context).edit().putStringSet(prefKey, trimmed).apply()
        } else {
            prefs(context).edit().putStringSet(prefKey, current).apply()
        }
    }

    private fun serializeAlarms(alarms: List<NativeAlarmSpec>): String {
        val arr = JSONArray()
        for (a in alarms) {
            val days = JSONArray()
            a.repeatDays.forEach { days.put(it) }
            val obj = JSONObject()
                .put("id", a.id)
                .put("title", a.title)
                .put("description", a.description)
                .put("alarmTime", a.alarmTime)
                .put("alarmDate", a.alarmDate ?: JSONObject.NULL)
                .put("timezone", a.timezone)
                .put("repeatType", a.repeatType)
                .put("repeatDays", days)
                .put("ringtone", a.ringtone)
                .put("customRingtoneUrl", a.customRingtoneUrl ?: JSONObject.NULL)
                .put("vibrationEnabled", a.vibrationEnabled)
                .put("isEnabled", a.isEnabled)
                .put("nextTriggerAt", a.nextTriggerAt ?: JSONObject.NULL)
                .put("snoozedUntil", a.snoozedUntil ?: JSONObject.NULL)
                .put("lastDismissedOccurrenceKey", a.lastDismissedOccurrenceKey ?: JSONObject.NULL)
            arr.put(obj)
        }
        return arr.toString()
    }
}
