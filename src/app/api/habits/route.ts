import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  createHabit,
  listHabitsWithStats,
  queueIncompleteHabitReminders,
} from "@/lib/db/gamification-repo";
import { habitCreateSchema } from "@/lib/validation";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const tz = auth.user.profile.timezone || "UTC";
  await queueIncompleteHabitReminders(auth.user.id, tz);
  const habits = await listHabitsWithStats(auth.user.id, tz);
  return NextResponse.json({ habits });
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  const parsed = habitCreateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid habit details.", 400);
  }

  const habit = await createHabit(auth.user.id, parsed.data);
  return NextResponse.json({ habit }, { status: 201 });
}
