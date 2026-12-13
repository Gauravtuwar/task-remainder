import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  listNotifications,
  listTasks,
  markAllNotificationsRead,
} from "@/lib/db/repository";
import { dbAll } from "@/lib/db/client";
import { isTaskOverdue } from "@/lib/dates";
import { processDueReminders } from "@/lib/reminders";

export async function GET(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  // Deliver any due or missed reminders for this user cleanly (deduplicated)
  const delivery = await processDueReminders({ userId: auth.user.id });

  const notifications = await listNotifications(auth.user.id, 80);
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const upcomingReminders = await dbAll<Record<string, unknown>>(
    `SELECT r.id, r.task_id, r.trigger_at, r.offset_minutes, r.status, t.title, t.scheduled_date, t.start_time, t.category_name
     FROM reminders r
     JOIN tasks t ON t.id = r.task_id
     WHERE r.user_id = ? AND r.status IN ('scheduled', 'snoozed') AND t.status = 'pending'
     ORDER BY r.trigger_at ASC
     LIMIT 20`,
    auth.user.id,
  );

  const allTasks = await listTasks(auth.user.id, { timezone: auth.user.profile.timezone });
  const missedTasks = allTasks.filter((t) =>
    isTaskOverdue(t.scheduledDate, t.startTime, t.status, auth.user.profile.timezone),
  );

  return NextResponse.json({
    notifications,
    unreadCount,
    newlyDelivered: delivery.deliveredNotifications,
    upcomingReminders: upcomingReminders.map((r) => ({
      id: String(r.id),
      taskId: String(r.task_id),
      triggerAt: String(r.trigger_at),
      offsetMinutes: Number(r.offset_minutes),
      status: String(r.status),
      taskTitle: String(r.title),
      scheduledDate: String(r.scheduled_date),
      startTime: r.start_time ? String(r.start_time) : null,
      categoryName: String(r.category_name),
    })),
    missedTasks,
  });
}

export async function PATCH(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  await markAllNotificationsRead(auth.user.id);
  return NextResponse.json({ message: "All notifications marked as read." });
}
