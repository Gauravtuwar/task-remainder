package app.tasker.remainder

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import kotlin.math.abs

data class NativeAlarmSpec(
    val id: String,
    val title: String,
    val description: String,
    val alarmTime: String,
    val alarmDate: String?,
    val timezone: String,
    val repeatType: String,
    val repeatDays: List<Int>,
    val ringtone: String,
    val customRingtoneUrl: String?,
    val vibrationEnabled: Boolean,
    val isEnabled: Boolean,
    val nextTriggerAt: String?,
    val snoozedUntil: String?,
    val lastDismissedOccurrenceKey: String?,
)

data class NativeNotificationSettings(
    val tasks: Boolean = true,
    val habits: Boolean = true,
    val streaks: Boolean = true,
    val planner: Boolean = true,
    val calendar: Boolean = true,
    val alarms: Boolean = true,
    val quietHoursEnabled: Boolean = false,
    val quietHoursStart: String = "22:00",
    val quietHoursEnd: String = "07:00",
    val hideSensitiveOnLockScreen: Boolean = true,
)

object AlarmScheduleCalculator {

    private val ALLOWED_PATHS = setOf(
        "/",
        "/dashboard",
        "/today",
        "/upcoming",
        "/tasks",
        "/calendar",
        "/routines",
        "/habits",
        "/notes",
        "/insights",
        "/notifications",
        "/alarms",
        "/settings",
        "/profile",
        "/widget",
        "/login",
        "/signup",
    )

    fun stableRequestCode(alarmId: String): Int {
        val h = alarmId.hashCode()
        val positive = if (h == Int.MIN_VALUE) 1001 else abs(h)
        return 10_000 + (positive % 900_000)
    }

    fun parseAlarmsJson(jsonStr: String): List<NativeAlarmSpec> {
        if (jsonStr.isBlank()) return emptyList()
        val arr = JSONArray(jsonStr)
        val out = ArrayList<NativeAlarmSpec>(arr.length())
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            val id = obj.optString("id", "").trim()
            val title = obj.optString("title", "TASKER Alarm").trim().ifEmpty { "TASKER Alarm" }
            val alarmTime = obj.optString("alarmTime", "07:00").trim()
            if (id.isEmpty() || !alarmTime.matches(Regex("^([01]\\d|2[0-3]):[0-5]\\d$"))) continue
            val daysArr = obj.optJSONArray("repeatDays")
            val days = mutableListOf<Int>()
            if (daysArr != null) {
                for (d in 0 until daysArr.length()) {
                    val v = daysArr.optInt(d, -1)
                    if (v in 0..6) days.add(v)
                }
            }
            out.add(
                NativeAlarmSpec(
                    id = id,
                    title = title,
                    description = obj.optString("description", ""),
                    alarmTime = alarmTime,
                    alarmDate = obj.optString("alarmDate", "").ifBlank { null },
                    timezone = obj.optString("timezone", "UTC").ifBlank { "UTC" },
                    repeatType = obj.optString("repeatType", "once").ifBlank { "once" },
                    repeatDays = days,
                    ringtone = obj.optString("ringtone", "default").ifBlank { "default" },
                    customRingtoneUrl = obj.optString("customRingtoneUrl", "").ifBlank { null },
                    vibrationEnabled = obj.optBoolean("vibrationEnabled", true),
                    isEnabled = obj.optBoolean("isEnabled", true),
                    nextTriggerAt = obj.optString("nextTriggerAt", "").ifBlank { null },
                    snoozedUntil = obj.optString("snoozedUntil", "").ifBlank { null },
                    lastDismissedOccurrenceKey = obj.optString("lastDismissedOccurrenceKey", "").ifBlank { null },
                ),
            )
        }
        return out
    }

    fun parseNotificationSettings(jsonObj: JSONObject?): NativeNotificationSettings {
        if (jsonObj == null) return NativeNotificationSettings()
        val cats = jsonObj.optJSONObject("categories")
        return NativeNotificationSettings(
            tasks = cats?.optBoolean("tasks", true) ?: true,
            habits = cats?.optBoolean("habits", true) ?: true,
            streaks = cats?.optBoolean("streaks", true) ?: true,
            planner = cats?.optBoolean("planner", true) ?: true,
            calendar = cats?.optBoolean("calendar", true) ?: true,
            alarms = cats?.optBoolean("alarms", true) ?: true,
            quietHoursEnabled = jsonObj.optBoolean("quietHoursEnabled", false),
            quietHoursStart = jsonObj.optString("quietHoursStart", "22:00").ifBlank { "22:00" },
            quietHoursEnd = jsonObj.optString("quietHoursEnd", "07:00").ifBlank { "07:00" },
            hideSensitiveOnLockScreen = jsonObj.optBoolean("hideSensitiveOnLockScreen", true),
        )
    }

    fun resolveEffectiveTriggerMillis(alarm: NativeAlarmSpec, nowMillis: Long = System.currentTimeMillis()): Long? {
        if (!alarm.isEnabled) return null
        val snoozedMs = alarm.snoozedUntil?.let { parseIsoMillis(it) }
        if (snoozedMs != null && snoozedMs > nowMillis - 30_000L) {
            return snoozedMs
        }
        val nextMs = alarm.nextTriggerAt?.let { parseIsoMillis(it) }
        if (nextMs != null && nextMs > nowMillis - 30_000L) {
            return nextMs
        }
        return computeNextOccurrenceMillis(alarm, nowMillis)
    }

    fun computeNextOccurrenceMillis(alarm: NativeAlarmSpec, nowMillis: Long = System.currentTimeMillis()): Long? {
        if (!alarm.isEnabled) return null
        val parts = alarm.alarmTime.split(":")
        if (parts.size != 2) return null
        val hour = parts[0].toIntOrNull() ?: return null
        val minute = parts[1].toIntOrNull() ?: return null
        val zone = try {
            ZoneId.of(alarm.timezone)
        } catch (_: Exception) {
            ZoneId.systemDefault()
        }

        val nowZoned = ZonedDateTime.ofInstant(Instant.ofEpochMilli(nowMillis), zone)
        val localTime = LocalTime.of(hour, minute)

        if (alarm.repeatType == "once") {
            val baseDate = alarm.alarmDate?.let {
                try { LocalDate.parse(it) } catch (_: Exception) { null }
            } ?: nowZoned.toLocalDate()
            var candidate = ZonedDateTime.of(baseDate, localTime, zone)
            if (alarm.alarmDate == null && !candidate.toInstant().toEpochMilli().let { it > nowMillis }) {
                candidate = candidate.plusDays(1)
            }
            val ms = candidate.toInstant().toEpochMilli()
            return if (ms > nowMillis - 60_000L) ms else null
        }

        val allowedDays: Set<Int> = when (alarm.repeatType) {
            "daily" -> setOf(0, 1, 2, 3, 4, 5, 6)
            "weekdays" -> setOf(1, 2, 3, 4, 5)
            "weekends" -> setOf(0, 6)
            "custom" -> alarm.repeatDays.toSet().ifEmpty { setOf(0, 1, 2, 3, 4, 5, 6) }
            else -> setOf(0, 1, 2, 3, 4, 5, 6)
        }

        val today = nowZoned.toLocalDate()
        for (offset in 0..8) {
            val date = today.plusDays(offset.toLong())
            // java.time DayOfWeek: MONDAY=1..SUNDAY=7 -> convert to JS 0=Sun..6=Sat
            val jsDow = date.dayOfWeek.value % 7
            if (!allowedDays.contains(jsDow)) continue
            val candidate = ZonedDateTime.of(date, localTime, zone)
            val ms = candidate.toInstant().toEpochMilli()
            if (ms > nowMillis) {
                return ms
            }
        }
        return null
    }

    fun isWithinQuietHours(settings: NativeNotificationSettings, timezone: String, nowMillis: Long): Boolean {
        if (!settings.quietHoursEnabled) return false
        val startMin = toMinutes(settings.quietHoursStart) ?: return false
        val endMin = toMinutes(settings.quietHoursEnd) ?: return false
        if (startMin == endMin) return false
        val zone = try {
            ZoneId.of(timezone)
        } catch (_: Exception) {
            ZoneId.systemDefault()
        }
        val z = ZonedDateTime.ofInstant(Instant.ofEpochMilli(nowMillis), zone)
        val nowMin = z.hour * 60 + z.minute
        return if (startMin < endMin) {
            nowMin in startMin until endMin
        } else {
            nowMin >= startMin || nowMin < endMin
        }
    }

    fun sanitizeDeepLinkPath(rawUrlOrPath: String?): String {
        val raw = rawUrlOrPath?.trim().orEmpty()
        if (raw.isEmpty()) return "/dashboard"
        val pathOnly = when {
            raw.startsWith("tasker://") -> "/" + raw.removePrefix("tasker://").trimStart('/')
            raw.startsWith("https://task-remainder-puce.vercel.app") ->
                raw.removePrefix("https://task-remainder-puce.vercel.app").ifEmpty { "/" }
            raw.startsWith("/") && !raw.startsWith("//") -> raw
            else -> return "/dashboard"
        }
        val qIdx = pathOnly.indexOf('?')
        val basePath = if (qIdx >= 0) pathOnly.substring(0, qIdx) else pathOnly
        if (!ALLOWED_PATHS.contains(basePath)) return "/dashboard"
        return pathOnly
    }

    private fun toMinutes(hhmm: String): Int? {
        val parts = hhmm.split(":")
        if (parts.size != 2) return null
        val h = parts[0].toIntOrNull() ?: return null
        val m = parts[1].toIntOrNull() ?: return null
        if (h !in 0..23 || m !in 0..59) return null
        return h * 60 + m
    }

    fun parseIsoMillis(iso: String): Long? {
        return try {
            Instant.parse(iso).toEpochMilli()
        } catch (_: Exception) {
            null
        }
    }
}
