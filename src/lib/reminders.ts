import { processDueHabitReminders } from "./db/gamification-repo";
import { listDueReminders, markReminderDelivered } from "./db/repository";
import { sendWebPushToUser } from "./push";

export async function processDueReminders(options?: {
  userId?: string;
  now?: Date;
}): Promise<{
  processed: number;
  deliveredNotifications: number;
  habitNotifications: number;
  pushSent: number;
}> {
  const now = options?.now ?? new Date();
  const due = await listDueReminders(now, options?.userId);
  let deliveredNotifications = 0;
  let habitNotifications = 0;
  let pushSent = 0;

  for (const item of due) {
    const notification = await markReminderDelivered(
      item.reminder.id,
      item.reminder.userId,
      item.task,
    );
    if (!notification) continue;
    deliveredNotifications += 1;

    const pushResult = await sendWebPushToUser(item.reminder.userId, {
      title: notification.title,
      body: notification.body,
      taskId: item.task.id,
      notificationId: notification.id,
      url: "/notifications",
    });
    pushSent += pushResult.sent;
  }

  const dueHabits = await processDueHabitReminders(now, options?.userId);
  for (const item of dueHabits) {
    deliveredNotifications += 1;
    habitNotifications += 1;
    const pushResult = await sendWebPushToUser(item.userId, {
      title: item.notification.title,
      body: item.notification.body,
      taskId: "",
      notificationId: item.notification.id,
      url: "/habits",
    });
    pushSent += pushResult.sent;
  }

  return {
    processed: due.length,
    deliveredNotifications,
    habitNotifications,
    pushSent,
  };
}
