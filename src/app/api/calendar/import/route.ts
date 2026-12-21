import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { createTaskWithRecurrence } from "@/lib/db/repository";
import { parseIcsEvents } from "@/lib/ics";

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const MAX_ICS_BYTES = 1024 * 1024;
  let icsText = "";
  const contentType = request.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data")) {
    const fd = await request.formData().catch(() => null);
    const file = fd?.get("file");
    if (file instanceof File) {
      if (file.size > MAX_ICS_BYTES) {
        return jsonError("Calendar import file must be 1 MB or smaller.", 400);
      }
      icsText = await file.text();
    }
  } else {
    const raw = await request.text().catch(() => "");
    if (raw.length > MAX_ICS_BYTES) {
      return jsonError("Calendar import payload must be 1 MB or smaller.", 400);
    }
    try {
      const body = JSON.parse(raw) as { ics?: string } | null;
      icsText = typeof body?.ics === "string" ? body.ics : "";
    } catch {
      icsText = "";
    }
  }

  if (!icsText.includes("BEGIN:VCALENDAR")) {
    return jsonError("Please provide a valid .ics calendar file.", 400);
  }

  const parsed = parseIcsEvents(icsText);
  if (parsed.length === 0) {
    return jsonError("No calendar events were found in the .ics file.", 400);
  }

  let imported = 0;
  for (const ev of parsed.slice(0, 100)) {
    await createTaskWithRecurrence(auth.user.id, {
      title: ev.title,
      description: ev.description,
      scheduledDate: ev.scheduledDate,
      startTime: ev.startTime,
      endTime: ev.endTime,
      timezone: auth.user.profile.timezone || "UTC",
      priority: ev.priority,
      categoryName: ev.categoryName,
      reminderOffsetMinutes: auth.user.preferences.defaultReminderMinutes,
    });
    imported += 1;
  }

  return NextResponse.json({
    message: `Imported ${imported} event(s) into TASKER.`,
    imported,
  });
}
