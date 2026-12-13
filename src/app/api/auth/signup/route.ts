import { NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/auth";
import { jsonError } from "@/lib/api-helpers";
import {
  createAuthToken,
  createSessionRecord,
  createUserAccount,
  findUserByEmail,
} from "@/lib/db/repository";
import { sendTransactionalEmail } from "@/lib/email";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { getAppOrigin, hashPassword, verifySameOriginRequest } from "@/lib/security";
import { signupSchema } from "@/lib/validation";

export async function POST(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return jsonError("Cross-origin request rejected.", 403);
  }

  const ip = getClientIp(request);
  const limit = checkRateLimit(`signup:${ip}`, 15, 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Too many signup attempts. Please try again in ${limit.retryAfterSeconds} seconds.`,
      429,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request body.", 400);
  }

  const parsed = signupSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return jsonError(firstIssue?.message || "Invalid signup information.", 400, {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  const { fullName, email, password, timezone } = parsed.data;
  const existing = await findUserByEmail(email);
  if (existing) {
    return jsonError("An account with this email address already exists.", 409);
  }

  const passwordHash = hashPassword(password);
  const user = await createUserAccount({
    email,
    fullName,
    passwordHash,
    authProvider: "email",
    emailVerified: false,
    timezone: timezone || "UTC",
  });

  const rawVerifyToken = await createAuthToken(user.id, user.email, "verify_email", 60 * 24);
  const verifyUrl = `${getAppOrigin(request.url)}/verify-email?token=${encodeURIComponent(rawVerifyToken)}`;

  const emailResult = await sendTransactionalEmail({
    to: user.email,
    subject: "Verify your TASKER email address",
    text: `Welcome to TASKER! Please verify your email by visiting: ${verifyUrl}`,
    html: `<p>Welcome to <strong>TASKER</strong>, ${fullName}!</p><p><a href="${verifyUrl}">Verify your email address</a></p>`,
    actionUrl: verifyUrl,
  });

  const session = await createSessionRecord(
    user.id,
    false,
    request.headers.get("user-agent") || "",
  );
  await setSessionCookie(session.rawToken, session.expiresAt, request);

  return NextResponse.json(
    {
      message: "Account created successfully.",
      user: {
        id: user.id,
        email: user.email,
        emailVerified: user.emailVerified,
      },
      emailDelivery: emailResult,
    },
    { status: 201 },
  );
}
