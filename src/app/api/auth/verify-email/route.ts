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
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import {
  getAppOrigin,
  getRequestOrigin,
  verifySameOriginRequest,
} from "@/lib/security";

function getVerificationOrigin(request: Request): string {
  if (process.env.VERCEL_ENV === "production" && process.env.NEXT_PUBLIC_APP_URL) {
    return getAppOrigin(request.url);
  }
  return getRequestOrigin(request);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = getVerificationOrigin(request);
  const token = url.searchParams.get("token") || "";

  if (token.length < 10) {
    return NextResponse.redirect(
      `${origin}/verify-email?status=error&reason=${encodeURIComponent(
        "This verification link is invalid or incomplete.",
      )}`,
      302,
    );
  }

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
}

export async function POST(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return jsonError("Cross-origin request rejected.", 403);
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
}

export async function PUT(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return jsonError("Cross-origin request rejected.", 403);
  }

  const ip = getClientIp(request);
  const ipLimit = checkRateLimit(`verify-resend:ip:${ip}`, 8, 60_000);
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
  const emailLimit = checkRateLimit(`verify-resend:email:${rateKeyEmail}`, 3, 5 * 60_000);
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
  const origin = getVerificationOrigin(request);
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
}
