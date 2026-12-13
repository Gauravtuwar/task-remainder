import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { jsonError } from "@/lib/api-helpers";
import { consumeAuthToken, createAuthToken, markEmailVerified } from "@/lib/db/repository";
import { sendTransactionalEmail } from "@/lib/email";
import { getAppOrigin, verifySameOriginRequest } from "@/lib/security";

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
    return jsonError("This verification link is invalid or has expired.", 400);
  }

  await markEmailVerified(consumed.userId);
  return NextResponse.json({
    message: "Your email address has been verified.",
    email: consumed.email,
  });
}

export async function PUT(request: Request) {
  if (!verifySameOriginRequest(request)) {
    return jsonError("Cross-origin request rejected.", 403);
  }

  const user = await getCurrentUser();
  if (!user) {
    return jsonError("Please sign in to resend your verification email.", 401);
  }
  if (user.emailVerified) {
    return NextResponse.json({ message: "Your email address is already verified." });
  }

  const rawToken = await createAuthToken(user.id, user.email, "verify_email", 60 * 24);
  const verifyUrl = `${getAppOrigin(request.url)}/verify-email?token=${encodeURIComponent(rawToken)}`;

  const emailResult = await sendTransactionalEmail({
    to: user.email,
    subject: "Verify your TASKER email address",
    text: `Please verify your email address: ${verifyUrl}`,
    html: `<p><a href="${verifyUrl}">Verify your TASKER email address</a></p>`,
    actionUrl: verifyUrl,
  });

  return NextResponse.json({
    message: "Verification link prepared.",
    emailDelivery: emailResult,
  });
}
