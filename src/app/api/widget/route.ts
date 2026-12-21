import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/api-helpers";
import { getTodayDateString, resolveDeviceTimeZone } from "@/lib/dates";
import { getUserGems } from "@/lib/db/gamification-repo";
import { evaluateUserStreak, listTasks } from "@/lib/db/repository";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const tz = resolveDeviceTimeZone(auth.user.profile.timezone);
  const today = getTodayDateString(tz);

  const [todayTasks, importantPending, streak, gems] = await Promise.all([
    listTasks(auth.user.id, {
      fromDate: today,
      toDate: today,
      timezone: tz,
    }),
    listTasks(auth.user.id, {
      filter: "pending",
      fromDate: today,
      timezone: tz,
      limit: 24,
    }),
    evaluateUserStreak(auth.user.id, tz),
    getUserGems(auth.user.id),
  ]);

  const completedToday = todayTasks.filter((t) => t.status === "completed").length;
  const remainingToday = todayTasks.filter((t) => t.status === "pending").length;
  const dailyProgressPct =
    todayTasks.length > 0 ? Math.round((completedToday / todayTasks.length) * 100) : 0;

  const upcomingImportant = importantPending
    .filter((t) => t.priority === "high" || t.priority === "urgent" || t.scheduledDate === today)
    .slice(0, 4)
    .map((t) => ({
      id: t.id,
      title: t.title,
      scheduledDate: t.scheduledDate,
      startTime: t.startTime,
      priority: t.priority,
      categoryName: t.categoryName,
    }));

  return NextResponse.json({
    today,
    remainingToday,
    completedToday,
    totalToday: todayTasks.length,
    dailyProgressPct,
    currentStreak: streak.currentStreak,
    isFrozen: streak.isFrozen,
    gemsBalance: gems.balance,
    upcomingImportant,
  });
}
