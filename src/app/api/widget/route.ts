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
  const tasks = await listTasks(auth.user.id, { timezone: tz });
  const todayTasks = tasks.filter((t) => t.scheduledDate === today);
  const completedToday = todayTasks.filter((t) => t.status === "completed").length;
  const remainingToday = todayTasks.filter((t) => t.status === "pending").length;
  const dailyProgressPct =
    todayTasks.length > 0 ? Math.round((completedToday / todayTasks.length) * 100) : 0;

  const upcomingImportant = tasks
    .filter(
      (t) =>
        t.status === "pending" &&
        t.scheduledDate >= today &&
        (t.priority === "high" || t.priority === "urgent" || t.scheduledDate === today),
    )
    .slice(0, 4)
    .map((t) => ({
      id: t.id,
      title: t.title,
      scheduledDate: t.scheduledDate,
      startTime: t.startTime,
      priority: t.priority,
      categoryName: t.categoryName,
    }));

  const streak = await evaluateUserStreak(auth.user.id, tz);
  const gems = await getUserGems(auth.user.id);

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
