import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { checkRateLimitPersistent } from "@/lib/rate-limit";
import { spendGemsForStreakUnfreeze, STREAK_FREEZE_GEM_COST } from "@/lib/db/gamification-repo";
import {
  evaluateUserStreak,
  listStreakFines,
  resetUserStreak,
  STREAK_FINE_INR,
  unfreezeUserStreakWithFine,
} from "@/lib/db/repository";

function isLocalDevUnfreezeAllowed(): boolean {
  const isProduction =
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL === "1" ||
    process.env.VERCEL_ENV === "production";
  return !isProduction && process.env.TASKER_ALLOW_LOCAL_STREAK_UNFREEZE === "true";
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const limit = await checkRateLimitPersistent(`streak:unfreeze:${auth.user.id}`, 10, 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Too many streak unfreeze requests. Please wait ${limit.retryAfterSeconds}s.`,
      429,
    );
  }

  let body: {
    action?: "unfreeze" | "reset";
    paymentMethod?: "razorpay" | "gems" | "local_dev";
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

  if (body.paymentMethod === "gems") {
    const debit = await spendGemsForStreakUnfreeze(auth.user.id, current.frozenDate);
    if (!debit.ok) {
      return jsonError(
        debit.error || `You need ${STREAK_FREEZE_GEM_COST} Gems to unfreeze your streak.`,
        400,
      );
    }
    const result = await unfreezeUserStreakWithFine(auth.user.id, tz, {
      paymentStatus: "recorded_local",
      paymentReference: `GEMS-${STREAK_FREEZE_GEM_COST}-${Date.now()}`,
    });
    return NextResponse.json({
      message: `Used ${STREAK_FREEZE_GEM_COST} Gems. Your ${result.streak.currentStreak}-day fire streak is unfrozen!`,
      ...result,
      fines: await listStreakFines(auth.user.id),
    });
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
    if (!timingSafeHexEqual(expectedSig, body.razorpaySignature)) {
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

  if (isLocalDevUnfreezeAllowed()) {
    const result = await unfreezeUserStreakWithFine(auth.user.id, tz, {
      paymentStatus: "recorded_local",
      paymentReference: `LOCAL-DEV-FINE-${Date.now()}`,
    });
    return NextResponse.json({
      message: `₹${STREAK_FINE_INR} fine recorded in development mode. Your ${result.streak.currentStreak}-day fire streak is unfrozen!`,
      ...result,
      fines: await listStreakFines(auth.user.id),
    });
  }

  return jsonError(
    `Online fine payment is not configured. Use ${STREAK_FREEZE_GEM_COST} Gems or reset your streak to continue.`,
    402,
  );
}
