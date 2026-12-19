import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-helpers";
import { createAuthToken, findUserByEmail } from "@/lib/db/repository";
import {
  buildPasswordResetEmail,
  isSmtpConfigured,
  sendTransactionalEmail,
} from "@/lib/email";
import { checkRateLimitPersistent, getClientIp } from "@/lib/rate-limit";
import { getCanonicalRequestOrigin, verifySameOriginRequest } from "@/lib/security";
import { forgotPasswordSchema } from "@/lib/validation";

const GENERIC_SUCCESS_MESSAGE =
  "If an account exists for this email address, password reset instructions have been sent.";

export async function POST(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return jsonError("Cross-origin request rejected.", 403);
  }

  const ip = getClientIp(request);
  const ipLimit = await checkRateLimitPersistent(`forgot:ip:${ip}`, 8, 60_000);
  if (!ipLimit.allowed) {
    return jsonError(
      `Too many password reset requests. Please try again in ${ipLimit.retryAfterSeconds}s.`,
      429,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  const parsed = forgotPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Please enter a valid email address.", 400);
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const emailLimit = await checkRateLimitPersistent(`forgot:email:${normalizedEmail}`, 3, 5 * 60_000);
  if (!emailLimit.allowed) {
    return jsonError(
      `Please wait ${emailLimit.retryAfterSeconds}s before requesting another reset email.`,
      429,
    );
  }

  if (!isSmtpConfigured()) {
    return jsonError(
      "Real email delivery is not configured yet. Add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM in .env.local.",
      503,
    );
  }

  try {
    const user = await findUserByEmail(normalizedEmail);
    if (user) {
      const rawToken = await createAuthToken(user.id, user.email, "reset_password", 30);
      const origin = getCanonicalRequestOrigin(request);
      const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(rawToken)}`;
      const emailContent = buildPasswordResetEmail(resetUrl);

      try {
        await sendTransactionalEmail({
          to: user.email,
          subject: emailContent.subject,
          text: emailContent.text,
          html: emailContent.html,
          actionUrl: resetUrl,
          requireSmtp: true,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "SMTP send error";
        console.error(`[TASKER Reset Email Error] Failed to deliver reset email: ${msg}`);
        return jsonError(
          "Unable to send the password reset email right now. Please check your SMTP settings and try again.",
          502,
        );
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Database error";
    console.error(`[TASKER Forgot Password Error] ${msg}`);
    return jsonError("Unable to process password reset right now. Please try again.", 500);
  }

  // Never disclose whether the email address is registered
  return NextResponse.json({
    message: GENERIC_SUCCESS_MESSAGE,
  });
}
