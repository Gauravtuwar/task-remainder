import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { createRoutine, listRoutines } from "@/lib/db/repository";
import { routineSchema } from "@/lib/validation";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const routines = await listRoutines(auth.user.id);
  return NextResponse.json({ routines });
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

  const parsed = routineSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid routine.", 400);
  }

  const routine = await createRoutine(auth.user.id, parsed.data);
  return NextResponse.json({ routine }, { status: 201 });
}
