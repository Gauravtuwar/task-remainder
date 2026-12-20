import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { createAlarm, listUserAlarms } from "@/lib/db/alarms-repo";
import { isValidTimeZone } from "@/lib/dates";
import { alarmCreateSchema } from "@/lib/validation";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const alarms = await listUserAlarms(auth.user.id);
  const nowMs = Date.now();
  const nextAlarm =
    alarms
      .filter((a) => a.isEnabled && a.effectiveTriggerAt)
      .sort(
        (a, b) =>
          Date.parse(a.effectiveTriggerAt || "9999-12-31") -
          Date.parse(b.effectiveTriggerAt || "9999-12-31"),
      )[0] || null;

  const dueAlarms = alarms.filter((a) => {
    if (!a.isEnabled || !a.effectiveTriggerAt) return false;
    const triggerMs = Date.parse(a.effectiveTriggerAt);
    if (!Number.isFinite(triggerMs) || triggerMs > nowMs) return false;
    const occKey = a.snoozedUntil || a.nextTriggerAt || "";
    return a.lastDismissedOccurrenceKey !== occKey;
  });

  return NextResponse.json({
    alarms,
    nextAlarm,
    dueAlarms,
    serverNow: new Date(nowMs).toISOString(),
  });
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON payload.", 400);
  }

  const parsed = alarmCreateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid alarm settings.", 400);
  }

  const tz =
    parsed.data.timezone && isValidTimeZone(parsed.data.timezone)
      ? parsed.data.timezone
      : auth.user.profile.timezone || "UTC";

  const alarm = await createAlarm(auth.user.id, {
    ...parsed.data,
    timezone: tz,
  });

  return NextResponse.json(
    {
      alarm,
      message: "Alarm created.",
    },
    { status: 201 },
  );
}
