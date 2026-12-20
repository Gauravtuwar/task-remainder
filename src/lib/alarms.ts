import {
  addDaysToDateString,
  getTodayDateString,
  isValidTimeZone,
  zonedWallClockToUtc,
} from "./dates";
import type { AlarmRepeatType } from "@/types/seasona";

export const WEEKDAY_LABELS = [
  { day: 0, short: "Sun", label: "Sunday" },
  { day: 1, short: "Mon", label: "Monday" },
  { day: 2, short: "Tue", label: "Tuesday" },
  { day: 3, short: "Wed", label: "Wednesday" },
  { day: 4, short: "Thu", label: "Thursday" },
  { day: 5, short: "Fri", label: "Friday" },
  { day: 6, short: "Sat", label: "Saturday" },
] as const;

export function getWeekdayOfDateString(dateStr: string): number {
  const dt = new Date(`${dateStr}T12:00:00Z`);
  return Number.isNaN(dt.getTime()) ? 0 : dt.getUTCDay();
}

export function resolveAlarmAllowedDays(
  repeatType: AlarmRepeatType,
  repeatDays: number[],
): number[] {
  switch (repeatType) {
    case "daily":
      return [0, 1, 2, 3, 4, 5, 6];
    case "weekdays":
      return [1, 2, 3, 4, 5];
    case "weekends":
      return [0, 6];
    case "custom": {
      const clean = [...new Set(repeatDays.filter((d) => d >= 0 && d <= 6))].sort(
        (a, b) => a - b,
      );
      return clean.length > 0 ? clean : [1, 2, 3, 4, 5];
    }
    case "once":
    default:
      return [];
  }
}

export function computeNextAlarmTriggerAt(params: {
  alarmTime: string;
  alarmDate: string | null;
  repeatType: AlarmRepeatType;
  repeatDays: number[];
  timezone: string;
  afterDate?: Date;
}): string | null {
  const tz = isValidTimeZone(params.timezone) ? params.timezone : "UTC";
  const after = params.afterDate ?? new Date();
  const afterMs = after.getTime();
  const todayStr = getTodayDateString(tz, after);

  if (params.repeatType === "once") {
    if (params.alarmDate) {
      const candidate = zonedWallClockToUtc(params.alarmDate, params.alarmTime, tz);
      return candidate.getTime() > afterMs ? candidate.toISOString() : null;
    }
    const todayCandidate = zonedWallClockToUtc(todayStr, params.alarmTime, tz);
    if (todayCandidate.getTime() > afterMs) {
      return todayCandidate.toISOString();
    }
    const tomorrowStr = addDaysToDateString(todayStr, 1);
    return zonedWallClockToUtc(tomorrowStr, params.alarmTime, tz).toISOString();
  }

  const allowed = new Set(
    resolveAlarmAllowedDays(params.repeatType, params.repeatDays),
  );
  for (let offset = 0; offset <= 8; offset += 1) {
    const dateStr = addDaysToDateString(todayStr, offset);
    const weekday = getWeekdayOfDateString(dateStr);
    if (!allowed.has(weekday)) continue;
    const candidate = zonedWallClockToUtc(dateStr, params.alarmTime, tz);
    if (candidate.getTime() > afterMs) {
      return candidate.toISOString();
    }
  }

  return null;
}

export function formatAlarmCountdown(triggerAtIso: string | null, now = new Date()): string {
  if (!triggerAtIso) return "Not scheduled";
  const diffMs = Date.parse(triggerAtIso) - now.getTime();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return "Due now";
  const totalMins = Math.ceil(diffMs / 60_000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `In ${days}d ${hours}h`;
  if (hours > 0) return `In ${hours}h ${mins}m`;
  return `In ${mins}m`;
}

export function format12HourParts(hhmm: string): {
  hour12: number;
  minute: number;
  period: "AM" | "PM";
  display: string;
} {
  const [hStr, mStr] = hhmm.split(":");
  const h = Math.max(0, Math.min(23, Number(hStr) || 0));
  const m = Math.max(0, Math.min(59, Number(mStr) || 0));
  const period: "AM" | "PM" = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return {
    hour12,
    minute: m,
    period,
    display: `${String(hour12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`,
  };
}

export function to24HourTime(hour12: number, minute: number, period: "AM" | "PM"): string {
  let h = Math.max(1, Math.min(12, Math.round(hour12)));
  const m = Math.max(0, Math.min(59, Math.round(minute)));
  if (period === "AM") {
    h = h === 12 ? 0 : h;
  } else {
    h = h === 12 ? 12 : h + 12;
  }
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function describeAlarmRepeat(
  repeatType: AlarmRepeatType,
  repeatDays: number[],
  alarmDate: string | null,
): string {
  switch (repeatType) {
    case "daily":
      return "Every day";
    case "weekdays":
      return "Weekdays (Mon–Fri)";
    case "weekends":
      return "Weekends (Sat–Sun)";
    case "custom": {
      const names = [...new Set(repeatDays)]
        .sort((a, b) => a - b)
        .map((d) => WEEKDAY_LABELS.find((w) => w.day === d)?.short)
        .filter(Boolean);
      return names.length > 0 ? names.join(", ") : "Custom";
    }
    case "once":
    default:
      return alarmDate ? `Once on ${alarmDate}` : "Once";
  }
}
