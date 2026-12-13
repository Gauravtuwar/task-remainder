import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  evaluateUserStreak,
  listStreakFines,
  resetUserStreak,
  STREAK_FINE_INR,
  unfreezeUserStreakWithFine,
} from "@/lib/db/repository";

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  let body: {
    action?: "unfreeze" | "reset";
    timezone?: string;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
    razorpaySignature?: string;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  const tz =
    auth.user.profile.timezone && auth.user.profile.timezone !== "UTC"
      ? auth.user.profile.timezone
      : body.timezone || auth.user.profile.timezone || "UTC";

  if (body.action === "reset") {
    const streak = await resetUserStreak(auth.user.id, tz);
    return NextResponse.json({
      message: "Streak reset to 0.",
      streak,
      fines: await listStreakFines(auth.user.id),
    });
  }

  const current = await evaluateUserStreak(auth.user.id, tz);
  if (!current.isFrozen) {
    return jsonError("Your streak is not frozen right now.", 400);
  }

  const razorpayConfigured = Boolean(
    process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET,
  );

  if (razorpayConfigured) {
    if (!body.razorpayOrderId || !body.razorpayPaymentId || !body.razorpaySignature) {
      return jsonError(
        `A verified Razorpay payment of ₹${STREAK_FINE_INR} is required to unfreeze.`,
        402,
      );
    }
    const expectedSig = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!)
      .update(`${body.razorpayOrderId}|${body.razorpayPaymentId}`)
      .digest("hex");
    if (expectedSig !== body.razorpaySignature) {
      return jsonError("Invalid payment signature.", 403);
    }

    const result = await unfreezeUserStreakWithFine(auth.user.id, tz, {
      paymentStatus: "paid_razorpay",
      paymentReference: body.razorpayPaymentId,
    });
    return NextResponse.json({
      message: `₹${STREAK_FINE_INR} fine paid. Your ${result.streak.currentStreak}-day fire streak is unfrozen!`,
      ...result,
      fines: await listStreakFines(auth.user.id),
    });
  }

  // Standalone local mode: record ₹5 fine in database ledger transparently
  const result = await unfreezeUserStreakWithFine(auth.user.id, tz, {
    paymentStatus: "recorded_local",
    paymentReference: `LOCAL-FINE-${Date.now()}`,
  });

  return NextResponse.json({
    message: `₹${STREAK_FINE_INR} fine recorded in your streak ledger. Your ${result.streak.currentStreak}-day fire streak is unfrozen!`,
    ...result,
    fines: await listStreakFines(auth.user.id),
  });
}
