import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { getTodayDateString } from "@/lib/dates";
import { deleteRoutine, toggleRoutineCompletedToday } from "@/lib/db/repository";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  const today = getTodayDateString(auth.user.profile.timezone);
  const routine = await toggleRoutineCompletedToday(auth.user.id, id, today);
  if (!routine) return jsonError("Routine item not found.", 404);
  return NextResponse.json({ routine });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  const deleted = await deleteRoutine(auth.user.id, id);
  if (!deleted) return jsonError("Routine item not found.", 404);
  return NextResponse.json({ message: "Routine removed." });
}
