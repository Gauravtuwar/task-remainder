import { dbAll } from "./db/client";
import { processDueAlarms } from "./db/alarms-repo";
import { processDueHabitReminders } from "./db/gamification-repo";
import { listDueReminders, markReminderDelivered } from "./db/repository";
import {
  buildPrivacyAwarePushText,
  normalizeNotificationSettings,
  shouldDeliverNotificationCategory,
} from "./notifications-config";
import { logOperationalEvent } from "./observability";
import { sendWebPushToUser } from "./push";
import type { NotificationSettingsConfig } from "@/types/seasona";

async function loadUserNotificationPrefsMap(
  userIds: string[],
): Promise<Map<string, { timezone: string; settings: NotificationSettingsConfig }>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  const map = new Map<string, { timezone: string; settings: NotificationSettingsConfig }>();
  if (uniqueIds.length === 0) return map;
  const placeholders = uniqueIds.map(() => "?").join(", ");
  const rows = await dbAll<{
    user_id: string;
    timezone: string | null;
    notification_settings_json: string | null;
  }>(
    `SELECT up.user_id, p.timezone, up.notification_settings_json
     FROM user_preferences up
     LEFT JOIN profiles p ON p.user_id = up.user_id
     WHERE up.user_id IN (${placeholders})`,
    ...uniqueIds,
  );
  for (const r of rows) {
    map.set(String(r.user_id), {
      timezone: r.timezone ? String(r.timezone) : "UTC",
      settings: normalizeNotificationSettings(r.notification_settings_json),
    });
  }
  return map;
}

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

  const userPrefsMap = await loadUserNotificationPrefsMap([
    ...deliveredTaskNotifs.map((i) => i.userId),
    ...dueHabitsRes.map((i) => i.userId),
    ...dueAlarmsRes.map((i) => i.userId),
  ]);

  const [taskPush, habitPush, alarmPush] = await Promise.all([
    runPushBatch(deliveredTaskNotifs, (item) => {
      const ctx = userPrefsMap.get(item.userId);
      if (
        ctx &&
        !shouldDeliverNotificationCategory(ctx.settings, "tasks", ctx.timezone, now)
      ) {
        return Promise.resolve({ sent: 0, failed: 0 });
      }
      const msg = ctx
        ? buildPrivacyAwarePushText(
            "tasks",
            item.notification.title,
            item.notification.body,
            ctx.settings,
          )
        : { title: item.notification.title, body: item.notification.body };
      return sendWebPushToUser(item.userId, {
        title: msg.title,
        body: msg.body,
        taskId: item.taskId,
        notificationId: item.notification.id,
        url: item.taskId ? `/tasks?highlight=${encodeURIComponent(item.taskId)}` : "/notifications",
      }).catch((err) => {
        logOperationalEvent({
          category: "notification_delivery",
          level: "error",
          event: "task_push_failed",
          detail: err instanceof Error ? err.message : "Task push error",
        });
        return { sent: 0, failed: 0 };
      });
    }),
    runPushBatch(dueHabitsRes, (item) => {
      const ctx = userPrefsMap.get(item.userId);
      if (
        ctx &&
        !shouldDeliverNotificationCategory(ctx.settings, "habits", ctx.timezone, now)
      ) {
        return Promise.resolve({ sent: 0, failed: 0 });
      }
      const msg = ctx
        ? buildPrivacyAwarePushText(
            "habits",
            item.notification.title,
            item.notification.body,
            ctx.settings,
          )
        : { title: item.notification.title, body: item.notification.body };
      return sendWebPushToUser(item.userId, {
        title: msg.title,
        body: msg.body,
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
      });
    }),
    runPushBatch(dueAlarmsRes, (item) => {
      const ctx = userPrefsMap.get(item.userId);
      if (
        ctx &&
        !shouldDeliverNotificationCategory(ctx.settings, "alarms", ctx.timezone, now)
      ) {
        return Promise.resolve({ sent: 0, failed: 0 });
      }
      const occKey = item.alarm.lastFiredOccurrenceKey || item.alarm.effectiveTriggerAt || "";
      const msg = ctx
        ? buildPrivacyAwarePushText(
            "alarms",
            item.notification.title,
            item.notification.body,
            ctx.settings,
          )
        : { title: item.notification.title, body: item.notification.body };
      return sendWebPushToUser(item.userId, {
        title: msg.title,
        body: msg.body,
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
