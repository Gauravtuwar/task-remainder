import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  deleteHabit,
  toggleHabitCompletion,
} from "@/lib/db/gamification-repo";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  let dateStr: string | undefined;
  try {
    const body = (await request.json()) as { date?: string };
    if (body?.date && /^\d{4}-\d{2}-\d{2}$/.test(body.date)) {
      dateStr = body.date;
    }
  } catch {
    // body optional
  }

  const res = await toggleHabitCompletion(
    auth.user.id,
    id,
    auth.user.profile.timezone || "UTC",
    dateStr,
  );
  if (!res.habit) return jsonError("Habit not found.", 404);
  return NextResponse.json(res);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  const ok = await deleteHabit(auth.user.id, id);
  if (!ok) return jsonError("Habit not found.", 404);
  return NextResponse.json({ message: "Habit deleted." });
}
