import { processDueAlarms } from "./db/alarms-repo";
import { processDueHabitReminders } from "./db/gamification-repo";
import { listDueReminders, markReminderDelivered } from "./db/repository";
import { logOperationalEvent } from "./observability";
import { sendWebPushToUser } from "./push";

export async function processDueReminders(options?: {
  userId?: string;
  now?: Date;
}): Promise<{
  processed: number;
  deliveredNotifications: number;
  habitNotifications: number;
  alarmNotifications: number;
  pushSent: number;
  pushFailed: number;
}> {
  const now = options?.now ?? new Date();
  const due = await listDueReminders(now, options?.userId);
  let deliveredNotifications = 0;
  let habitNotifications = 0;
  let alarmNotifications = 0;
  let pushSent = 0;
  let pushFailed = 0;

  for (const item of due) {
    try {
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
      pushFailed += pushResult.failed;
    } catch (err) {
      logOperationalEvent({
        category: "notification_delivery",
        level: "error",
        event: "task_reminder_delivery_failed",
        detail: err instanceof Error ? err.message : "Reminder error",
      });
    }
  }

  try {
    const dueHabits = await processDueHabitReminders(now, options?.userId);
    for (const item of dueHabits) {
      try {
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
        pushFailed += pushResult.failed;
      } catch (err) {
        logOperationalEvent({
          category: "notification_delivery",
          level: "error",
          event: "habit_push_failed",
          detail: err instanceof Error ? err.message : "Habit push error",
        });
      }
    }
  } catch (err) {
    logOperationalEvent({
      category: "notification_delivery",
      level: "error",
      event: "habit_reminder_batch_failed",
      detail: err instanceof Error ? err.message : "Habit batch error",
    });
  }

  try {
    const dueAlarms = await processDueAlarms(now, options?.userId);
    for (const item of dueAlarms) {
      try {
        deliveredNotifications += 1;
        alarmNotifications += 1;
        const occKey = item.alarm.lastFiredOccurrenceKey || item.alarm.effectiveTriggerAt || "";
        const pushResult = await sendWebPushToUser(item.userId, {
          title: item.notification.title,
          body: item.notification.body,
          taskId: item.alarm.associatedTaskId || "",
          notificationId: item.notification.id,
          url: `/alarms?ring=${encodeURIComponent(item.alarm.id)}&occ=${encodeURIComponent(occKey)}`,
        });
        pushSent += pushResult.sent;
        pushFailed += pushResult.failed;
      } catch (err) {
        logOperationalEvent({
          category: "notification_delivery",
          level: "error",
          event: "alarm_push_failed",
          detail: err instanceof Error ? err.message : "Alarm push error",
        });
      }
    }
  } catch (err) {
    logOperationalEvent({
      category: "notification_delivery",
      level: "error",
      event: "alarm_batch_failed",
      detail: err instanceof Error ? err.message : "Alarm batch error",
    });
  }

  return {
    processed: due.length,
    deliveredNotifications,
    habitNotifications,
    alarmNotifications,
    pushSent,
    pushFailed,
  };
}
