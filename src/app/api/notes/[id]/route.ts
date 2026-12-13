import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { deleteNote, updateNote } from "@/lib/db/repository";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  let body: { title?: string; content?: string; mood?: string; isPinned?: boolean; noteDate?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  const updated = await updateNote(auth.user.id, id, body);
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
