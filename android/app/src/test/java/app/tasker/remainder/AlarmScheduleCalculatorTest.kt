package app.tasker.remainder

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZonedDateTime

class AlarmScheduleCalculatorTest {

    @Test
    fun stableRequestCode_isPositiveAndDeterministic() {
        val code1 = AlarmScheduleCalculator.stableRequestCode("alarm-abc-123")
        val code2 = AlarmScheduleCalculator.stableRequestCode("alarm-abc-123")
        val code3 = AlarmScheduleCalculator.stableRequestCode("alarm-xyz-999")
        assertEquals(code1, code2)
        assertTrue(code1 in 10_000..910_000)
        assertNotEquals(code1, code3)
    }

    @Test
    fun parseAlarmsJson_filtersMalformedEntriesAndParsesValid() {
        val raw = """
            [
              {"id":"a1","title":"Morning Focus","alarmTime":"07:30","repeatType":"weekdays","repeatDays":[1,2,3,4,5],"timezone":"Asia/Kolkata","ringtone":"bell_tower","vibrationEnabled":true,"isEnabled":true},
              {"id":"","title":"Invalid"},
              {"id":"badtime","alarmTime":"99:99"}
            ]
        """.trimIndent()
        val parsed = AlarmScheduleCalculator.parseAlarmsJson(raw)
        assertEquals(1, parsed.size)
        assertEquals("a1", parsed[0].id)
        assertEquals("Morning Focus", parsed[0].title)
        assertEquals("07:30", parsed[0].alarmTime)
        assertEquals(listOf(1, 2, 3, 4, 5), parsed[0].repeatDays)
    }

    @Test
    fun computeNextOccurrenceMillis_respectsTimezoneAndWeekdays() {
        val alarm = NativeAlarmSpec(
            id = "weekday-1",
            title = "Standup",
            description = "",
            alarmTime = "09:00",
            alarmDate = null,
            timezone = "Asia/Kolkata",
            repeatType = "weekdays",
            repeatDays = listOf(1, 2, 3, 4, 5),
            ringtone = "bell_tower",
            customRingtoneUrl = null,
            vibrationEnabled = true,
            isEnabled = true,
            nextTriggerAt = null,
            snoozedUntil = null,
            lastDismissedOccurrenceKey = null,
        )
        // Saturday 2026-12-26T10:00:00+05:30 -> next weekday should be Monday 2026-12-28 09:00+05:30
        val satNow = ZonedDateTime.parse("2026-12-26T10:00:00+05:30").toInstant().toEpochMilli()
        val nextMs = AlarmScheduleCalculator.computeNextOccurrenceMillis(alarm, satNow)
        assertNotNull(nextMs)
        val expected = ZonedDateTime.parse("2026-12-28T09:00:00+05:30").toInstant().toEpochMilli()
        assertEquals(expected, nextMs)
    }

    @Test
    fun isWithinQuietHours_handlesOvernightWindowAndSameDayWindow() {
        val overnight = AlarmScheduleCalculator.parseNotificationSettings(
            JSONObject("""{"quietHoursEnabled":true,"quietHoursStart":"22:00","quietHoursEnd":"07:00"}"""),
        )
        val at2300 = ZonedDateTime.parse("2026-12-23T23:00:00+05:30").toInstant().toEpochMilli()
        val at0630 = ZonedDateTime.parse("2026-12-24T06:30:00+05:30").toInstant().toEpochMilli()
        val at1200 = ZonedDateTime.parse("2026-12-24T12:00:00+05:30").toInstant().toEpochMilli()
        assertTrue(AlarmScheduleCalculator.isWithinQuietHours(overnight, "Asia/Kolkata", at2300))
        assertTrue(AlarmScheduleCalculator.isWithinQuietHours(overnight, "Asia/Kolkata", at0630))
        assertFalse(AlarmScheduleCalculator.isWithinQuietHours(overnight, "Asia/Kolkata", at1200))

        val sameDay = AlarmScheduleCalculator.parseNotificationSettings(
            JSONObject("""{"quietHoursEnabled":true,"quietHoursStart":"13:00","quietHoursEnd":"15:00"}"""),
        )
        val at1400 = ZonedDateTime.parse("2026-12-24T14:00:00+05:30").toInstant().toEpochMilli()
        assertTrue(AlarmScheduleCalculator.isWithinQuietHours(sameDay, "Asia/Kolkata", at1400))
        assertFalse(AlarmScheduleCalculator.isWithinQuietHours(sameDay, "Asia/Kolkata", at1200))
    }

    @Test
    fun sanitizeDeepLinkPath_blocksExternalOriginsAndInvalidPaths() {
        assertEquals("/tasks?highlight=123", AlarmScheduleCalculator.sanitizeDeepLinkPath("/tasks?highlight=123"))
        assertEquals("/alarms", AlarmScheduleCalculator.sanitizeDeepLinkPath("https://task-remainder-puce.vercel.app/alarms"))
        assertEquals("/habits", AlarmScheduleCalculator.sanitizeDeepLinkPath("tasker://habits"))
        assertEquals("/dashboard", AlarmScheduleCalculator.sanitizeDeepLinkPath("https://evil.example/phish"))
        assertEquals("/dashboard", AlarmScheduleCalculator.sanitizeDeepLinkPath("//evil.example"))
    }
}
