import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { jsonError } from "@/lib/api-helpers";
import {
  consumeAuthToken,
  createAuthToken,
  findUserByEmail,
  findUserById,
  markEmailVerified,
} from "@/lib/db/repository";
import {
  buildEmailVerificationEmail,
  sendTransactionalEmail,
} from "@/lib/email";
import { checkRateLimitPersistent, getClientIp } from "@/lib/rate-limit";
import {
  getCanonicalRequestOrigin,
  verifySameOriginRequest,
} from "@/lib/security";

export async function GET(request: Request) {
  const ip = getClientIp(request);
  const ipLimit = await checkRateLimitPersistent(`verify-check:ip:${ip}`, 30, 60_000);
  const url = new URL(request.url);
  const origin = getCanonicalRequestOrigin(request);
  if (!ipLimit.allowed) {
    return NextResponse.redirect(
      `${origin}/verify-email?status=error&reason=${encodeURIComponent(
        `Too many verification requests. Please try again in ${ipLimit.retryAfterSeconds}s.`,
      )}`,
      302,
    );
  }
  const token = url.searchParams.get("token") || "";

  if (token.length < 10) {
    return NextResponse.redirect(
      `${origin}/verify-email?status=error&reason=${encodeURIComponent(
        "This verification link is invalid or incomplete.",
      )}`,
      302,
    );
  }

  try {
    const consumed = await consumeAuthToken(token, "verify_email");
    if (!consumed) {
      return NextResponse.redirect(
        `${origin}/verify-email?status=error&reason=${encodeURIComponent(
          "This verification link is invalid, expired, or has already been used.",
        )}`,
        302,
      );
    }

    await markEmailVerified(consumed.userId);
    return NextResponse.redirect(
      `${origin}/verify-email?status=verified&email=${encodeURIComponent(consumed.email)}`,
      302,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Database error";
    console.error(`[TASKER Verify GET Error] ${msg}`);
    return NextResponse.redirect(
      `${origin}/verify-email?status=error&reason=${encodeURIComponent(
        "Unable to verify your email right now. Please try again.",
      )}`,
      302,
    );
  }
}

export async function POST(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return jsonError("Cross-origin request rejected.", 403);
  }

  const ip = getClientIp(request);
  const ipLimit = await checkRateLimitPersistent(`verify-post:ip:${ip}`, 20, 60_000);
  if (!ipLimit.allowed) {
    return jsonError(
      `Too many verification attempts. Please try again in ${ipLimit.retryAfterSeconds}s.`,
      429,
    );
  }

  let body: { token?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  if (!body.token || body.token.length < 10) {
    return jsonError("A valid verification token is required.", 400);
  }

  try {
    const consumed = await consumeAuthToken(body.token, "verify_email");
    if (!consumed) {
      return jsonError(
        "This verification link is invalid, expired, or has already been used.",
        400,
      );
    }

    await markEmailVerified(consumed.userId);
    return NextResponse.json({
      message: "Email verified successfully. Your account is now active.",
      email: consumed.email,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Database error";
    console.error(`[TASKER Verify POST Error] ${msg}`);
    return jsonError("Unable to verify email right now. Please try again.", 500);
  }
}

export async function PUT(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return jsonError("Cross-origin request rejected.", 403);
  }

  const ip = getClientIp(request);
  const ipLimit = await checkRateLimitPersistent(`verify-resend:ip:${ip}`, 8, 60_000);
  if (!ipLimit.allowed) {
    return jsonError(
      `Too many verification requests. Please try again in ${ipLimit.retryAfterSeconds}s.`,
      429,
    );
  }

  let requestedEmail: string | undefined;
  try {
    const body = (await request.json()) as { email?: string };
    if (body?.email && typeof body.email === "string") {
      requestedEmail = body.email.trim().toLowerCase();
    }
  } catch {
    // Empty body supported when authenticated session is present
  }

  try {
    const sessionUser = await getCurrentUser();
    const targetUser = sessionUser
      ? await findUserById(sessionUser.id)
      : requestedEmail
        ? await findUserByEmail(requestedEmail)
        : null;

    if (!sessionUser && !requestedEmail) {
      return jsonError("Please enter your email address to resend verification.", 400);
    }

    const rateKeyEmail = targetUser?.email || requestedEmail || sessionUser?.email || ip;
    const emailLimit = await checkRateLimitPersistent(`verify-resend:email:${rateKeyEmail}`, 3, 5 * 60_000);
    if (!emailLimit.allowed) {
      return jsonError(
        `Please wait ${emailLimit.retryAfterSeconds}s before requesting another verification email.`,
        429,
      );
    }

    // Generic response when unauthenticated & email doesn't match or is already verified
    if (!targetUser) {
      return NextResponse.json({
        message:
          "If an unverified account exists for this email address, a new verification email has been sent.",
      });
    }

    if (targetUser.emailVerified) {
      return NextResponse.json({
        message: sessionUser
          ? "Your email address is already verified."
          : "If an unverified account exists for this email address, a new verification email has been sent.",
        alreadyVerified: Boolean(sessionUser),
      });
    }

    const rawToken = await createAuthToken(
      targetUser.id,
      targetUser.email,
      "verify_email",
      60 * 24,
    );
    const origin = getCanonicalRequestOrigin(request);
    const verifyUrl = `${origin}/api/auth/verify-email?token=${encodeURIComponent(rawToken)}`;
    const emailTemplate = buildEmailVerificationEmail(
      verifyUrl,
      sessionUser?.profile.fullName,
    );

    try {
      const emailResult = await sendTransactionalEmail({
        to: targetUser.email,
        subject: emailTemplate.subject,
        text: emailTemplate.text,
        html: emailTemplate.html,
        actionUrl: verifyUrl,
      });

      return NextResponse.json({
        message: "A fresh verification email has been sent. Please check your inbox.",
        emailDelivery: emailResult,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "SMTP send error";
      console.error(`[TASKER Verification Resend Error] Delivery failed: ${msg}`);
      return jsonError(
        "Unable to send the verification email right now. Please check SMTP configuration.",
        502,
      );
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Database error";
    console.error(`[TASKER Verification Resend DB Error] ${msg}`);
    return jsonError("Unable to process verification request right now. Please try again.", 500);
  }
}
