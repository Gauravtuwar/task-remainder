import type { TaskPriority, TaskRecord } from "@/types/seasona";
import { zonedWallClockToUtc } from "./dates";

function formatIcsUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function unescapeIcsText(text: string): string {
  return text
    .replace(/\\n/g, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

export function buildIcsCalendar(tasks: TaskRecord[], calendarName = "TASKER Tasks"): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//TASKER//Daily Planner//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  const stamp = formatIcsUtc(new Date());

  for (const task of tasks) {
    const startUtc = zonedWallClockToUtc(
      task.scheduledDate,
      task.startTime || "09:00",
      task.timezone || "UTC",
    );
    const endUtc = task.endTime
      ? zonedWallClockToUtc(task.scheduledDate, task.endTime, task.timezone || "UTC")
      : new Date(startUtc.getTime() + 30 * 60_000);

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${task.id}@seasona.app`);
    lines.push(`DTSTAMP:${stamp}`);
    if (task.startTime) {
      lines.push(`DTSTART:${formatIcsUtc(startUtc)}`);
      lines.push(`DTEND:${formatIcsUtc(endUtc)}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${task.scheduledDate.replace(/-/g, "")}`);
    }
    lines.push(`SUMMARY:${escapeIcsText(task.title)}`);
    if (task.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(task.description)}`);
    }
    lines.push(`CATEGORIES:${escapeIcsText(task.categoryName)}`);
    lines.push(
      `STATUS:${task.status === "completed" ? "COMPLETED" : task.status === "skipped" ? "CANCELLED" : "CONFIRMED"}`,
    );
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

export interface ParsedIcsTask {
  title: string;
  description: string;
  scheduledDate: string;
  startTime: string | null;
  endTime: string | null;
  categoryName: string;
  priority: TaskPriority;
}

function parseIcsDateTime(raw: string): { date: string; time: string | null } | null {
  const clean = raw.trim();
  const dateOnly = clean.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly) {
    return { date: `${dateOnly[1]}-${dateOnly[2]}-${dateOnly[3]}`, time: null };
  }
  const dtMatch = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!dtMatch) return null;
  const [, y, m, d, hh, mm, ss, isUtc] = dtMatch;
  if (isUtc === "Z") {
    const dt = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}Z`);
    return {
      date: dt.toISOString().slice(0, 10),
      time: dt.toISOString().slice(11, 16),
    };
  }
  return { date: `${y}-${m}-${d}`, time: `${hh}:${mm}` };
}

export function parseIcsEvents(icsContent: string): ParsedIcsTask[] {
  // Unfold folded lines (RFC 5545)
  const unfolded = icsContent.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);
  const events: ParsedIcsTask[] = [];

  let current: Partial<ParsedIcsTask> | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      current = {
        title: "Imported Event",
        description: "",
        categoryName: "Personal",
        priority: "normal",
        startTime: null,
        endTime: null,
      };
      continue;
    }
    if (line === "END:VEVENT" && current) {
      if (current.scheduledDate && current.title) {
        events.push(current as ParsedIcsTask);
      }
      current = null;
      continue;
    }
    if (!current) continue;

    const colonIdx = line.indexOf(":");
    if (colonIdx === -1) continue;
    const keyPart = line.slice(0, colonIdx).split(";")[0].toUpperCase();
    const val = line.slice(colonIdx + 1);

    if (keyPart === "SUMMARY") current.title = unescapeIcsText(val).slice(0, 180) || "Imported Event";
    if (keyPart === "DESCRIPTION") current.description = unescapeIcsText(val).slice(0, 2000);
    if (keyPart === "CATEGORIES") current.categoryName = unescapeIcsText(val.split(",")[0]).slice(0, 50) || "Personal";
    if (keyPart === "DTSTART") {
      const parsed = parseIcsDateTime(val);
      if (parsed) {
        current.scheduledDate = parsed.date;
        current.startTime = parsed.time;
      }
    }
    if (keyPart === "DTEND") {
      const parsed = parseIcsDateTime(val);
      if (parsed && parsed.time) {
        current.endTime = parsed.time;
      }
    }
  }

  return events;
}
