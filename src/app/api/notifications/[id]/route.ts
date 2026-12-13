import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { markNotificationRead } from "@/lib/db/repository";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;
  const { id } = await context.params;

  const updated = await markNotificationRead(auth.user.id, id);
  if (!updated) return jsonError("Notification not found.", 404);
  return NextResponse.json({ message: "Notification marked as read." });
}
