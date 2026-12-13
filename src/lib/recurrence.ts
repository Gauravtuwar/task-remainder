import type { RecurrenceFrequency, RecurringRuleRecord } from "@/types/seasona";
import { addDaysToDateString } from "./dates";

export interface RecurrenceSpec {
  frequency: RecurrenceFrequency;
  intervalValue: number;
  daysOfWeek: number[];
  dayOfMonth: number | null;
  monthOfYear: number | null;
  endDate: string | null;
  countLimit: number | null;
  exceptions?: string[];
}

function getDayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function daysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export function generateOccurrenceDates(
  startDate: string,
  rule: RecurrenceSpec,
  horizonDays = 60,
  maxOccurrences = 45,
): string[] {
  const results: string[] = [];
  const exceptions = new Set(rule.exceptions ?? []);
  const interval = Math.max(1, rule.intervalValue || 1);
  const limit = Math.min(rule.countLimit ?? maxOccurrences, maxOccurrences);
  const horizonEnd = addDaysToDateString(startDate, horizonDays);
  const effectiveEnd = rule.endDate && rule.endDate < horizonEnd ? rule.endDate : horizonEnd;

  if (rule.frequency === "daily" || rule.frequency === "custom") {
    let cursor = startDate;
    while (cursor <= effectiveEnd && results.length < limit) {
      if (!exceptions.has(cursor)) results.push(cursor);
      cursor = addDaysToDateString(cursor, interval);
    }
    return results;
  }

  if (rule.frequency === "weekdays") {
    let cursor = startDate;
    while (cursor <= effectiveEnd && results.length < limit) {
      const dow = getDayOfWeek(cursor);
      if (dow >= 1 && dow <= 5 && !exceptions.has(cursor)) {
        results.push(cursor);
      }
      cursor = addDaysToDateString(cursor, 1);
    }
    return results;
  }

  if (rule.frequency === "weekends") {
    let cursor = startDate;
    while (cursor <= effectiveEnd && results.length < limit) {
      const dow = getDayOfWeek(cursor);
      if ((dow === 0 || dow === 6) && !exceptions.has(cursor)) {
        results.push(cursor);
      }
      cursor = addDaysToDateString(cursor, 1);
    }
    return results;
  }

  if (rule.frequency === "weekly") {
    const targetDays =
      rule.daysOfWeek && rule.daysOfWeek.length > 0
        ? new Set(rule.daysOfWeek)
        : new Set([getDayOfWeek(startDate)]);

    let cursor = startDate;
    let weekOffset = 0;
    const startDow = getDayOfWeek(startDate);

    while (cursor <= effectiveEnd && results.length < limit) {
      const dow = getDayOfWeek(cursor);
      const diffDays = Math.round(
        (Date.parse(cursor + "T00:00:00Z") - Date.parse(startDate + "T00:00:00Z")) / 86_400_000,
      );
      weekOffset = Math.floor((diffDays + startDow) / 7);
      if (weekOffset % interval === 0 && targetDays.has(dow) && !exceptions.has(cursor)) {
        results.push(cursor);
      }
      cursor = addDaysToDateString(cursor, 1);
    }
    return results;
  }

  if (rule.frequency === "monthly") {
    const [startY, startM, startD] = startDate.split("-").map(Number);
    const targetDay = rule.dayOfMonth ?? startD;
    let monthIndex = 0;
    while (results.length < limit) {
      const totalMonths = startM - 1 + monthIndex * interval;
      const y = startY + Math.floor(totalMonths / 12);
      const m = (totalMonths % 12) + 1;
      const d = Math.min(targetDay, daysInMonth(y, m));
      const candidate = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      if (candidate > effectiveEnd) break;
      if (candidate >= startDate && !exceptions.has(candidate)) {
        results.push(candidate);
      }
      monthIndex += 1;
    }
    return results;
  }

  if (rule.frequency === "yearly") {
    const [startY, startM, startD] = startDate.split("-").map(Number);
    const targetMonth = rule.monthOfYear ?? startM;
    const targetDay = rule.dayOfMonth ?? startD;
    let yearOffset = 0;
    while (results.length < limit && yearOffset < 10) {
      const y = startY + yearOffset * interval;
      const d = Math.min(targetDay, daysInMonth(y, targetMonth));
      const candidate = `${y}-${String(targetMonth).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      if (candidate > effectiveEnd) break;
      if (candidate >= startDate && !exceptions.has(candidate)) {
        results.push(candidate);
      }
      yearOffset += 1;
    }
    return results;
  }

  return [startDate];
}

export function describeRecurrence(rule: RecurringRuleRecord | RecurrenceSpec | null | undefined): string {
  if (!rule) return "Does not repeat";
  const interval = rule.intervalValue || 1;
  switch (rule.frequency) {
    case "daily":
      return interval === 1 ? "Every day" : `Every ${interval} days`;
    case "weekdays":
      return "Every weekday (Mon–Fri)";
    case "weekends":
      return "Every weekend (Sat–Sun)";
    case "weekly":
      return interval === 1 ? "Every week" : `Every ${interval} weeks`;
    case "monthly":
      return interval === 1 ? "Every month" : `Every ${interval} months`;
    case "yearly":
      return interval === 1 ? "Every year" : `Every ${interval} years`;
    case "custom":
      return `Every ${interval} days`;
    default:
      return "Repeats";
  }
}
