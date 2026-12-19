import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/api-helpers";
import { evaluateUserStreak, listStreakFines } from "@/lib/db/repository";
import { getUserGems, listGemTransactions, STREAK_FREEZE_GEM_COST } from "@/lib/db/gamification-repo";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const url = new URL(request.url);
  const clientTz = url.searchParams.get("tz");
  const tz =
    auth.user.profile.timezone && auth.user.profile.timezone !== "UTC"
      ? auth.user.profile.timezone
      : clientTz || auth.user.profile.timezone || "UTC";

  const streak = await evaluateUserStreak(auth.user.id, tz);
  const fines = await listStreakFines(auth.user.id);
  const gems = await getUserGems(auth.user.id);
  const gemTransactions = await listGemTransactions(auth.user.id, 20);

  const razorpayConfigured = Boolean(
    process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET,
  );
  const localUnfreezeAllowed =
    process.env.NODE_ENV !== "production" &&
    process.env.VERCEL !== "1" &&
    process.env.VERCEL_ENV !== "production" &&
    process.env.TASKER_ALLOW_LOCAL_STREAK_UNFREEZE === "true";

  return NextResponse.json({
    streak,
    fines,
    gems,
    gemTransactions,
    streakFreezeCost: STREAK_FREEZE_GEM_COST,
    razorpayConfigured,
    localUnfreezeAllowed,
  });
}
