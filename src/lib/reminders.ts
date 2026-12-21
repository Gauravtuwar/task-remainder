import { processDueAlarms } from "./db/alarms-repo";
import { processDueHabitReminders } from "./db/gamification-repo";
import { listDueReminders, markReminderDelivered } from "./db/repository";
import { logOperationalEvent } from "./observability";
import { sendWebPushToUser } from "./push";

async function runPushBatch<T>(
  items: T[],
  fn: (item: T) => Promise<{ sent: number; failed: number }>,
  concurrency = 8,
): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < items.length; i += concurrency) {
    const chunk = items.slice(i, i + concurrency);
    const results = await Promise.all(chunk.map((item) => fn(item).catch(() => ({ sent: 0, failed: 0 }))));
    for (const r of results) {
      sent += r.sent;
      failed += r.failed;
    }
  }
  return { sent, failed };
}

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
  const [due, dueHabitsRes, dueAlarmsRes] = await Promise.all([
    listDueReminders(now, options?.userId),
    processDueHabitReminders(now, options?.userId).catch((err) => {
      logOperationalEvent({
        category: "notification_delivery",
        level: "error",
        event: "habit_reminder_batch_failed",
        detail: err instanceof Error ? err.message : "Habit batch error",
      });
      return [] as Awaited<ReturnType<typeof processDueHabitReminders>>;
    }),
    processDueAlarms(now, options?.userId).catch((err) => {
      logOperationalEvent({
        category: "notification_delivery",
        level: "error",
        event: "alarm_batch_failed",
        detail: err instanceof Error ? err.message : "Alarm batch error",
      });
      return [] as Awaited<ReturnType<typeof processDueAlarms>>;
    }),
  ]);

  let deliveredNotifications = 0;
  let habitNotifications = 0;
  let alarmNotifications = 0;
  let pushSent = 0;
  let pushFailed = 0;

  const deliveredTaskNotifs: Array<{ userId: string; taskId: string; notification: { id: string; title: string; body: string } }> = [];
  for (const item of due) {
    try {
      const notification = await markReminderDelivered(
        item.reminder.id,
        item.reminder.userId,
        item.task,
      );
      if (!notification) continue;
      deliveredNotifications += 1;
      deliveredTaskNotifs.push({ userId: item.reminder.userId, taskId: item.task.id, notification });
    } catch (err) {
      logOperationalEvent({
        category: "notification_delivery",
        level: "error",
        event: "task_reminder_delivery_failed",
        detail: err instanceof Error ? err.message : "Reminder error",
      });
    }
  }

  habitNotifications = dueHabitsRes.length;
  alarmNotifications = dueAlarmsRes.length;
  deliveredNotifications += habitNotifications + alarmNotifications;

  const [taskPush, habitPush, alarmPush] = await Promise.all([
    runPushBatch(deliveredTaskNotifs, (item) =>
      sendWebPushToUser(item.userId, {
        title: item.notification.title,
        body: item.notification.body,
        taskId: item.taskId,
        notificationId: item.notification.id,
        url: "/notifications",
      }).catch((err) => {
        logOperationalEvent({
          category: "notification_delivery",
          level: "error",
          event: "task_push_failed",
          detail: err instanceof Error ? err.message : "Task push error",
        });
        return { sent: 0, failed: 0 };
      }),
    ),
    runPushBatch(dueHabitsRes, (item) =>
      sendWebPushToUser(item.userId, {
        title: item.notification.title,
        body: item.notification.body,
        taskId: "",
        notificationId: item.notification.id,
        url: "/habits",
      }).catch((err) => {
        logOperationalEvent({
          category: "notification_delivery",
          level: "error",
          event: "habit_push_failed",
          detail: err instanceof Error ? err.message : "Habit push error",
        });
        return { sent: 0, failed: 0 };
      }),
    ),
    runPushBatch(dueAlarmsRes, (item) => {
      const occKey = item.alarm.lastFiredOccurrenceKey || item.alarm.effectiveTriggerAt || "";
      return sendWebPushToUser(item.userId, {
        title: item.notification.title,
        body: item.notification.body,
        taskId: item.alarm.associatedTaskId || "",
        notificationId: item.notification.id,
        url: `/alarms?ring=${encodeURIComponent(item.alarm.id)}&occ=${encodeURIComponent(occKey)}`,
      }).catch((err) => {
        logOperationalEvent({
          category: "notification_delivery",
          level: "error",
          event: "alarm_push_failed",
          detail: err instanceof Error ? err.message : "Alarm push error",
        });
        return { sent: 0, failed: 0 };
      });
    }),
  ]);

  pushSent = taskPush.sent + habitPush.sent + alarmPush.sent;
  pushFailed = taskPush.failed + habitPush.failed + alarmPush.failed;

  return {
    processed: due.length,
    deliveredNotifications,
    habitNotifications,
    alarmNotifications,
    pushSent,
    pushFailed,
  };
}
