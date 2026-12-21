import { NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/auth";
import { jsonError } from "@/lib/api-helpers";
import { createSessionRecord, findUserByEmail, MaxActiveDevicesError } from "@/lib/db/repository";
import { checkRateLimitPersistent, getClientIp } from "@/lib/rate-limit";
import { verifyPassword, verifySameOriginRequest } from "@/lib/security";
import { loginSchema } from "@/lib/validation";

export async function POST(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return jsonError("Cross-origin request rejected.", 403);
  }

  const ip = getClientIp(request);
  const limit = await checkRateLimitPersistent(`login:${ip}`, 20, 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Too many login attempts. Please wait ${limit.retryAfterSeconds} seconds.`,
      429,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request body.", 400);
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid credentials.", 400);
  }

  const { email, password, rememberMe } = parsed.data;
  const normalizedEmail = email.trim().toLowerCase();
  const acctLimit = await checkRateLimitPersistent(`login:email:${normalizedEmail}`, 25, 15 * 60_000);
  if (!acctLimit.allowed) {
    return jsonError(
      `Too many login attempts for this account. Please wait ${acctLimit.retryAfterSeconds} seconds.`,
      429,
    );
  }
  try {
    const user = await findUserByEmail(normalizedEmail);

    if (!user || !user.passwordHash) {
      return jsonError(
        user && user.authProvider === "google"
          ? "This account uses Google Sign-In. Please continue with Google."
          : "Incorrect email address or password.",
        401,
      );
    }

    if (!verifyPassword(password, user.passwordHash)) {
      return jsonError("Incorrect email address or password.", 401);
    }

    if (!user.emailVerified) {
      return jsonError("Please verify your email address before logging in.", 403, {
        requiresEmailVerification: true,
        email: user.email,
      });
    }

    const session = await createSessionRecord(
      user.id,
      Boolean(rememberMe),
      request.headers.get("user-agent") || "",
    );
    await setSessionCookie(session.rawToken, session.expiresAt, request);

    return NextResponse.json({
      message: "Signed in successfully.",
      user: {
        id: user.id,
        email: user.email,
        emailVerified: user.emailVerified,
      },
    });
  } catch (err) {
    if (err instanceof MaxActiveDevicesError) {
      return jsonError(err.message, 403, {
        code: "MAX_ACTIVE_DEVICES",
        maxDevices: 4,
      });
    }
    const msg = err instanceof Error ? err.message : "Database error";
    console.error(`[TASKER Login Error] ${msg}`);
    return jsonError("Unable to complete sign-in right now. Please try again.", 500);
  }
}
