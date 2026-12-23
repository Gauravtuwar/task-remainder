import { redirect } from "next/navigation";
import { DashboardClient } from "@/components/DashboardClient";
import { getCurrentUserWithStatus } from "@/lib/auth";
import { getTodayDateString, resolveDeviceTimeZone } from "@/lib/dates";
import {
  getUserGems,
  listGemTransactions,
  STREAK_FREEZE_GEM_COST,
} from "@/lib/db/gamification-repo";
import { getSavedDailyPlan } from "@/lib/db/planner-repo";
import {
  evaluateUserStreak,
  listStreakFines,
  listTasks,
} from "@/lib/db/repository";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const authStatus = await getCurrentUserWithStatus({ touchActivity: false });
  if (!authStatus.user) {
    redirect(authStatus.expired ? "/login?reason=session_expired" : "/login");
  }

  const user = authStatus.user;
  const tz = resolveDeviceTimeZone(user.profile.timezone);
  const today = getTodayDateString(tz);

  const [tasks, streak, , gems, gemTransactions, plan] = await Promise.all([
    listTasks(user.id, { timezone: tz }),
    evaluateUserStreak(user.id, tz),
    listStreakFines(user.id),
    getUserGems(user.id),
    listGemTransactions(user.id, 20),
    getSavedDailyPlan(user.id, today, tz),
  ]);

  const razorpayConfigured = Boolean(
    process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET,
  );
  const localUnfreezeAllowed =
    process.env.NODE_ENV !== "production" &&
    process.env.VERCEL !== "1" &&
    process.env.VERCEL_ENV !== "production" &&
    process.env.TASKER_ALLOW_LOCAL_STREAK_UNFREEZE === "true";

  return (
    <DashboardClient
      initialTasks={tasks}
      initialStreakData={{
        streak,
        gems,
        gemTransactions,
        streakFreezeCost: STREAK_FREEZE_GEM_COST,
        razorpayConfigured,
        localUnfreezeAllowed,
      }}
      initialPlan={plan}
      initialPlanLoaded
    />
  );
}
