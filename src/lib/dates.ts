export function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function resolveDeviceTimeZone(profileTimezone?: string | null): string {
  if (profileTimezone && profileTimezone !== "UTC" && isValidTimeZone(profileTimezone)) {
    return profileTimezone;
  }
  if (typeof Intl !== "undefined") {
    const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (localTz && isValidTimeZone(localTz)) return localTz;
  }
  return profileTimezone && isValidTimeZone(profileTimezone) ? profileTimezone : "UTC";
}

function timeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function findOverlappingTasks<
  T extends {
    id?: string;
    title: string;
    scheduledDate: string;
    startTime: string | null;
    endTime: string | null;
    status: string;
  },
>(
  candidate: {
    id?: string;
    scheduledDate: string;
    startTime: string | null | undefined;
    endTime?: string | null | undefined;
  },
  existingTasks: T[],
): Array<{ taskId: string; title: string; startTime: string | null; endTime: string | null }> {
  if (!candidate.startTime) return [];
  const candStart = timeToMinutes(candidate.startTime);
  const candEnd = candidate.endTime
    ? Math.max(candStart + 5, timeToMinutes(candidate.endTime))
    : candStart + 30;

  const overlaps: Array<{
    taskId: string;
    title: string;
    startTime: string | null;
    endTime: string | null;
  }> = [];

  for (const t of existingTasks) {
    if (candidate.id && t.id === candidate.id) continue;
    if (t.status !== "pending") continue;
    if (t.scheduledDate !== candidate.scheduledDate) continue;
    if (!t.startTime) continue;

    const tStart = timeToMinutes(t.startTime);
    const tEnd = t.endTime ? Math.max(tStart + 5, timeToMinutes(t.endTime)) : tStart + 30;

    if (candStart < tEnd && candEnd > tStart) {
      overlaps.push({
        taskId: t.id || "",
        title: t.title,
        startTime: t.startTime,
        endTime: t.endTime,
      });
    }
  }

  return overlaps;
}

export function getTodayDateString(timezone = "UTC", now = new Date()): string {
  const safeTz = isValidTimeZone(timezone) ? timezone : "UTC";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

export function getCurrentTimeString(timezone = "UTC", now = new Date()): string {
  const safeTz = isValidTimeZone(timezone) ? timezone : "UTC";
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: safeTz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const h = parts.find((p) => p.type === "hour")?.value ?? "00";
  const min = parts.find((p) => p.type === "minute")?.value ?? "00";
  return `${h === "24" ? "00" : h}:${min}`;
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return dt.toISOString().slice(0, 10);
}

export function getTimeGreeting(
  timezone = "UTC",
  now = new Date(),
  language: "en" | "hi" | "mr" = "en",
): string {
  const [hourStr] = getCurrentTimeString(timezone, now).split(":");
  const hour = Number(hourStr);
  if (language === "hi") {
    if (hour < 12) return "सुप्रभात";
    if (hour < 17) return "शुभ दोपहर";
    return "शुभ संध्या";
  }
  if (language === "mr") {
    if (hour < 12) return "सुप्रभात";
    if (hour < 17) return "शुभ दुपार";
    return "शुभ संध्याकाळ";
  }
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/**
 * Converts a wall-clock date (YYYY-MM-DD) + time (HH:mm) in a given IANA timezone
 * into a UTC Date accurately across Daylight Saving Time transitions.
 */
export function zonedWallClockToUtc(
  dateStr: string,
  timeStr: string | null | undefined,
  timezone = "UTC",
): Date {
  const safeTz = isValidTimeZone(timezone) ? timezone : "UTC";
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute] = (timeStr || "09:00").split(":").map(Number);

  // Initial UTC guess
  const utcGuess = Date.UTC(year, (month || 1) - 1, day || 1, hour || 0, minute || 0, 0, 0);

  const getOffsetMs = (utcMs: number): number => {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: safeTz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).formatToParts(new Date(utcMs));
    const p = (type: string) => Number(parts.find((x) => x.type === type)?.value ?? 0);
    const h = p("hour") === 24 ? 0 : p("hour");
    const asUtc = Date.UTC(p("year"), p("month") - 1, p("day"), h, p("minute"), p("second"));
    return asUtc - utcMs;
  };

  // Refine twice for DST transitions
  const offset1 = getOffsetMs(utcGuess);
  const candidate1 = utcGuess - offset1;
  const offset2 = getOffsetMs(candidate1);
  return new Date(utcGuess - offset2);
}

export function formatReadableDate(
  dateStr: string,
  timezone = "UTC",
  locale = "en-US",
): string {
  const dt = zonedWallClockToUtc(dateStr, "12:00", timezone);
  return new Intl.DateTimeFormat(locale, {
    timeZone: isValidTimeZone(timezone) ? timezone : "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(dt);
}

export function formatFullHeaderDate(
  timezone = "UTC",
  now = new Date(),
  locale = "en-US",
): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: isValidTimeZone(timezone) ? timezone : "UTC",
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(now);
}

export function formatTimeDisplay(
  timeStr: string | null | undefined,
  locale = "en-US",
): string {
  if (!timeStr) {
    if (locale.startsWith("hi")) return "कभी भी";
    if (locale.startsWith("mr")) return "केव्हाही";
    return "Anytime";
  }
  const [hStr, mStr] = timeStr.split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return timeStr;
  if (locale === "en-US" || locale.startsWith("en")) {
    const suffix = h >= 12 ? "PM" : "AM";
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
  }
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(Date.UTC(2026, 0, 1, h, m, 0)));
}

export function isTaskOverdue(
  scheduledDate: string,
  startTime: string | null,
  status: string,
  timezone = "UTC",
  now = new Date(),
): boolean {
  if (status !== "pending") return false;
  const today = getTodayDateString(timezone, now);
  if (scheduledDate < today) return true;
  if (scheduledDate > today) return false;
  if (!startTime) return false;
  const currentTime = getCurrentTimeString(timezone, now);
  return startTime < currentTime;
}
