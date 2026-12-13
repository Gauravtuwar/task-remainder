import { listDueReminders, markReminderDelivered } from "./db/repository";
import { sendWebPushToUser } from "./push";

export async function processDueReminders(options?: {
  userId?: string;
  now?: Date;
}): Promise<{
  processed: number;
  deliveredNotifications: number;
  pushSent: number;
}> {
  const due = await listDueReminders(options?.now ?? new Date(), options?.userId);
  let deliveredNotifications = 0;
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

  return {
    processed: due.length,
    deliveredNotifications,
    pushSent,
  };
}
