import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { checkRateLimitPersistent } from "@/lib/rate-limit";
import { evaluateUserStreak } from "@/lib/db/repository";
import {
  getUserGems,
  listGemTransactions,
  purchaseStreakFreezeWithGems,
  STREAK_FREEZE_GEM_COST,
} from "@/lib/db/gamification-repo";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const gems = await getUserGems(auth.user.id);
  const transactions = await listGemTransactions(auth.user.id, 40);
  const streak = await evaluateUserStreak(auth.user.id, auth.user.profile.timezone || "UTC");

  return NextResponse.json({
    gems,
    transactions,
    streakFreezesOwned: streak.streakFreezesOwned,
    streakFreezeCost: STREAK_FREEZE_GEM_COST,
  });
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const limit = await checkRateLimitPersistent(`gems:spend:${auth.user.id}`, 15, 60_000);
  if (!limit.allowed) {
    return jsonError(
      `Too many Gem requests. Please wait ${limit.retryAfterSeconds}s.`,
      429,
    );
  }

  let body: { action?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON request.", 400);
  }

  if (body.action !== "buy_streak_freeze") {
    return jsonError("Unsupported Gems action.", 400);
  }

  const res = await purchaseStreakFreezeWithGems(auth.user.id);
  if (!res.ok) {
    return jsonError(res.error || "Unable to purchase Streak Freeze.", 400);
  }

  const streak = await evaluateUserStreak(auth.user.id, auth.user.profile.timezone || "UTC");
  return NextResponse.json({
    message: `Purchased 1 Streak Freeze for ${STREAK_FREEZE_GEM_COST} Gems!`,
    gems: res.gems,
    streakFreezesOwned: streak.streakFreezesOwned,
    streak,
    transactions: await listGemTransactions(auth.user.id, 20),
  });
}
