import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { createNote, listNotes } from "@/lib/db/repository";
import { noteSchema } from "@/lib/validation";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const url = new URL(request.url);
  const search = url.searchParams.get("search") || undefined;
  const notes = await listNotes(auth.user.id, search);
  return NextResponse.json({ notes });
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

  const parsed = noteSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid note.", 400);
  }

  const note = await createNote(auth.user.id, parsed.data);
  return NextResponse.json({ note }, { status: 201 });
}
