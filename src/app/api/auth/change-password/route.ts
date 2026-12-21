import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { findUserById, revokeOtherUserSessions, updateUserPasswordHash } from "@/lib/db/repository";
import { checkRateLimitPersistent, getClientIp } from "@/lib/rate-limit";
import { hashPassword, verifyPassword } from "@/lib/security";
import { changePasswordSchema } from "@/lib/validation";

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const ip = getClientIp(request);
  const limit = await checkRateLimitPersistent(`change-pw:${auth.user.id}:${ip}`, 10, 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Too many password change attempts. Please try again in ${limit.retryAfterSeconds}s.`,
      429,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid password input.", 400);
  }

  try {
    const user = await findUserById(auth.user.id);
    if (!user || !user.passwordHash) {
      return jsonError(
        "Password change is only available for email/password accounts.",
        400,
      );
    }

    if (!verifyPassword(parsed.data.currentPassword, user.passwordHash)) {
      return jsonError("Current password is incorrect.", 401);
    }

    await updateUserPasswordHash(user.id, hashPassword(parsed.data.newPassword));
    const cookieStore = await cookies();
    const currentRawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    await revokeOtherUserSessions(user.id, currentRawToken);
    return NextResponse.json({ message: "Password updated successfully." });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Database error";
    console.error(`[TASKER Change Password Error] ${msg}`);
    return jsonError("Unable to update password right now. Please try again.", 500);
  }
}
