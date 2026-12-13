import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/auth";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { deleteUserAccount, updateProfile } from "@/lib/db/repository";
import { isValidTimeZone } from "@/lib/dates";
import { profileUpdateSchema } from "@/lib/validation";

export async function PATCH(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid profile details.", 400);
  }

  if (parsed.data.timezone && !isValidTimeZone(parsed.data.timezone)) {
    return jsonError("Please provide a valid IANA time zone (e.g. Asia/Kolkata).", 400);
  }

  const profile = await updateProfile(auth.user.id, parsed.data);
  return NextResponse.json({ profile });
}

export async function DELETE(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  await deleteUserAccount(auth.user.id);
  await clearSessionCookie(request);
  return NextResponse.json({ message: "Your account and all personal data have been deleted." });
}
