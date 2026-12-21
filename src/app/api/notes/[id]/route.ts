import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { deleteNote, updateNote } from "@/lib/db/repository";
import { notePatchSchema } from "@/lib/validation";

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
    return jsonError("Invalid JSON request.", 400);
  }

  const parsed = notePatchSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid note update.", 400);
  }

  const updated = await updateNote(auth.user.id, id, parsed.data);
  if (!updated) return jsonError("Note not found.", 404);
  return NextResponse.json({ note: updated });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  const deleted = await deleteNote(auth.user.id, id);
  if (!deleted) return jsonError("Note not found.", 404);
  return NextResponse.json({ message: "Note deleted." });
}
