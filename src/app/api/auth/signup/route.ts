import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-helpers";
import {
  createAuthToken,
  createUserAccount,
  findUserByEmail,
} from "@/lib/db/repository";
import {
  buildEmailVerificationEmail,
  sendTransactionalEmail,
} from "@/lib/email";
import { checkRateLimitPersistent, getClientIp } from "@/lib/rate-limit";
import {
  getCanonicalRequestOrigin,
  hashPassword,
  verifySameOriginRequest,
} from "@/lib/security";
import { signupSchema } from "@/lib/validation";

export async function POST(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return jsonError("Cross-origin request rejected.", 403);
  }

  const ip = getClientIp(request);
  const limit = await checkRateLimitPersistent(`signup:${ip}`, 15, 60_000);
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
  try {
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

    const rawVerifyToken = await createAuthToken(
      user.id,
      user.email,
      "verify_email",
      60 * 24,
    );
    const origin = getCanonicalRequestOrigin(request);
    const verifyUrl = `${origin}/api/auth/verify-email?token=${encodeURIComponent(rawVerifyToken)}`;
    const emailTemplate = buildEmailVerificationEmail(verifyUrl, fullName);

    let emailResult;
    try {
      emailResult = await sendTransactionalEmail({
        to: user.email,
        subject: emailTemplate.subject,
        text: emailTemplate.text,
        html: emailTemplate.html,
        actionUrl: verifyUrl,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "SMTP send error";
      console.error(`[TASKER Verification Email Error] Delivery failed for signup: ${msg}`);
      return jsonError(
        "Your account was created, but the verification email could not be delivered right now. Please click resend verification on the login page.",
        502,
        {
          requiresEmailVerification: true,
          email: user.email,
        },
      );
    }

    return NextResponse.json(
      {
        message:
          "Account created! Please check your email and click Verify My Email before signing in.",
        requiresEmailVerification: true,
        email: user.email,
        user: {
          id: user.id,
          email: user.email,
          emailVerified: user.emailVerified,
        },
        emailDelivery: emailResult,
      },
      { status: 201 },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Database error";
    console.error(`[TASKER Signup Error] ${msg}`);
    return jsonError("Unable to create your account right now. Please try again.", 500);
  }
}
