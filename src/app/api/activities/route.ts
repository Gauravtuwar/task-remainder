import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  createActivitySession,
  listActivitySessions,
} from "@/lib/db/gamification-repo";
import { activityCreateSchema } from "@/lib/validation";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const sessions = await listActivitySessions(auth.user.id, 40);
  return NextResponse.json({ sessions });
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

  const parsed = activityCreateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid digital activity.", 400);
  }

  const session = await createActivitySession(auth.user.id, parsed.data);
  return NextResponse.json({ session }, { status: 201 });
}
