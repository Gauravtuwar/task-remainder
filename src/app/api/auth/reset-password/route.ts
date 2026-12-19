import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-helpers";
import {
  consumeAuthToken,
  markEmailVerified,
  revokeAllUserSessions,
  updateUserPasswordHash,
  validateAuthToken,
} from "@/lib/db/repository";
import { checkRateLimitPersistent, getClientIp } from "@/lib/rate-limit";
import { hashPassword, verifySameOriginRequest } from "@/lib/security";
import { resetPasswordSchema } from "@/lib/validation";

export async function GET(request: Request) {
  const ip = getClientIp(request);
  const limit = await checkRateLimitPersistent(`reset:check:${ip}`, 30, 60_000);
  if (!limit.allowed) {
    return jsonError(`Too many requests. Try again in ${limit.retryAfterSeconds}s.`, 429);
  }

  const url = new URL(request.url);
  const token = url.searchParams.get("token") || "";
  if (token.length < 10) {
    return NextResponse.json(
      { valid: false, error: "This password reset link is invalid or incomplete." },
      { status: 400 },
    );
  }

  try {
    const valid = await validateAuthToken(token, "reset_password");
    if (!valid) {
      return NextResponse.json(
        { valid: false, error: "This password reset link has expired or has already been used." },
        { status: 400 },
      );
    }

    return NextResponse.json({ valid: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Database error";
    console.error(`[TASKER Reset Token Check Error] ${msg}`);
    return NextResponse.json(
      { valid: false, error: "Unable to verify your reset link right now. Please try again." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return jsonError("Cross-origin request rejected.", 403);
  }

  const ip = getClientIp(request);
  const limit = await checkRateLimitPersistent(`reset:submit:${ip}`, 10, 60_000);
  if (!limit.allowed) {
    return jsonError(`Too many attempts. Please try again in ${limit.retryAfterSeconds}s.`, 429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid reset request.", 400);
  }

  try {
    const consumed = await consumeAuthToken(parsed.data.token, "reset_password");
    if (!consumed) {
      return jsonError("This password reset link is invalid, expired, or has already been used.", 400);
    }

    await updateUserPasswordHash(consumed.userId, hashPassword(parsed.data.password));
    await markEmailVerified(consumed.userId);
    await revokeAllUserSessions(consumed.userId);

    return NextResponse.json({
      message: "Your password has been updated. You can now sign in with your new password.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Database error";
    console.error(`[TASKER Reset Password Error] ${msg}`);
    return jsonError("Unable to update your password right now. Please try again.", 500);
  }
}
