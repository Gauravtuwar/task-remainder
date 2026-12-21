import { NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/auth";
import { jsonError } from "@/lib/api-helpers";
import { createSessionRecord, findUserByEmail, MaxActiveDevicesError } from "@/lib/db/repository";
import { checkRateLimitPersistent, getClientIp } from "@/lib/rate-limit";
import { verifyPassword, verifySameOriginRequest } from "@/lib/security";
import { logOperationalEvent, reportSlowEndpoint } from "@/lib/observability";
import { loginSchema } from "@/lib/validation";

export async function POST(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return jsonError("Cross-origin request rejected.", 403);
  }

  const startedAt = performance.now();
  const ip = getClientIp(request);
  const limit = await checkRateLimitPersistent(`login:${ip}`, 20, 60_000);
  if (!limit.allowed) {
    logOperationalEvent({
      category: "auth_failure",
      level: "warn",
      event: "login_rate_limited_ip",
      route: "/api/auth/login",
      status: 429,
    });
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
      logOperationalEvent({
        category: "auth_failure",
        level: "warn",
        event: "login_unknown_or_oauth_account",
        route: "/api/auth/login",
        status: 401,
      });
      return jsonError(
        user && user.authProvider === "google"
          ? "This account uses Google Sign-In. Please continue with Google."
          : "Incorrect email address or password.",
        401,
      );
    }

    if (!verifyPassword(password, user.passwordHash)) {
      logOperationalEvent({
        category: "auth_failure",
        level: "warn",
        event: "login_invalid_password",
        route: "/api/auth/login",
        status: 401,
      });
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
    reportSlowEndpoint("/api/auth/login", startedAt);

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
    logOperationalEvent({
      category: "db_error",
      level: "error",
      event: "login_unexpected_error",
      route: "/api/auth/login",
      status: 500,
      detail: msg,
    });
    return jsonError("Unable to complete sign-in right now. Please try again.", 500);
  }
}
