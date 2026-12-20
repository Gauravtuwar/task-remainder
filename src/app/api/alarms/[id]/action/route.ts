import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { applyAlarmAction } from "@/lib/db/alarms-repo";
import { alarmActionSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON payload.", 400);
  }

  const parsed = alarmActionSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid alarm action.", 400);
  }

  const updated = await applyAlarmAction(auth.user.id, id, parsed.data.action, {
    occurrenceKey: parsed.data.occurrenceKey,
  });
  if (!updated) {
    return jsonError("Alarm not found.", 404);
  }

  const message =
    parsed.data.action === "snooze_5"
      ? "Alarm snoozed for 5 minutes."
      : parsed.data.action === "snooze_10"
        ? "Alarm snoozed for 10 minutes."
        : parsed.data.action === "dismiss"
          ? "Alarm dismissed."
          : "Alarm ringing.";

  return NextResponse.json({ alarm: updated, message });
}
