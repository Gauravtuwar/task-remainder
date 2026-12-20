import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  deleteAlarmById,
  getAlarmById,
  updateAlarmById,
} from "@/lib/db/alarms-repo";
import { alarmPatchSchema } from "@/lib/validation";

export async function PATCH(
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

  const parsed = alarmPatchSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid alarm update.", 400);
  }

  const existing = await getAlarmById(auth.user.id, id);
  if (!existing) {
    return jsonError("Alarm not found.", 404);
  }

  const nextRingtone = parsed.data.ringtone ?? existing.ringtone;
  const nextCustomUrl =
    parsed.data.customRingtoneUrl !== undefined
      ? parsed.data.customRingtoneUrl
      : existing.customRingtoneUrl;
  if (nextRingtone === "custom" && !nextCustomUrl?.trim()) {
    return jsonError(
      "Upload an audio file (.mp3, .wav, .m4a, .aac, or .ogg) for Custom Uploaded Audio.",
      400,
    );
  }

  const updated = await updateAlarmById(auth.user.id, id, parsed.data);
  if (!updated) {
    return jsonError("Alarm not found.", 404);
  }

  return NextResponse.json({ alarm: updated, message: "Alarm updated." });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const existing = await getAlarmById(auth.user.id, id);
  if (!existing) {
    return jsonError("Alarm not found.", 404);
  }

  await deleteAlarmById(auth.user.id, id);
  return NextResponse.json({ message: "Alarm deleted." });
}
