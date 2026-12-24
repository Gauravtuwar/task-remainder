import type {
  NotificationCategoryKey,
  NotificationSettingsConfig,
} from "../types/seasona";
import { getCurrentTimeString, isValidTimeZone } from "./dates";

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettingsConfig = {
  categories: {
    tasks: true,
    habits: true,
    streaks: true,
    planner: true,
    calendar: true,
    alarms: true,
  },
  quietHoursEnabled: false,
  quietHoursStart: "22:00",
  quietHoursEnd: "07:00",
  hideSensitiveOnLockScreen: true,
};

export function normalizeNotificationSettings(
  raw: unknown,
): NotificationSettingsConfig {
  let obj: Record<string, unknown> | null = null;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      obj = null;
    }
  } else if (raw && typeof raw === "object") {
    obj = raw as Record<string, unknown>;
  }

  const cats =
    obj?.categories && typeof obj.categories === "object"
      ? (obj.categories as Record<string, unknown>)
      : {};

  const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
  const start =
    typeof obj?.quietHoursStart === "string" && hhmm.test(obj.quietHoursStart)
      ? obj.quietHoursStart
      : DEFAULT_NOTIFICATION_SETTINGS.quietHoursStart;
  const end =
    typeof obj?.quietHoursEnd === "string" && hhmm.test(obj.quietHoursEnd)
      ? obj.quietHoursEnd
      : DEFAULT_NOTIFICATION_SETTINGS.quietHoursEnd;

  return {
    categories: {
      tasks: cats.tasks !== undefined ? Boolean(cats.tasks) : true,
      habits: cats.habits !== undefined ? Boolean(cats.habits) : true,
      streaks: cats.streaks !== undefined ? Boolean(cats.streaks) : true,
      planner: cats.planner !== undefined ? Boolean(cats.planner) : true,
      calendar: cats.calendar !== undefined ? Boolean(cats.calendar) : true,
      alarms: cats.alarms !== undefined ? Boolean(cats.alarms) : true,
    },
    quietHoursEnabled:
      obj?.quietHoursEnabled !== undefined
        ? Boolean(obj.quietHoursEnabled)
        : DEFAULT_NOTIFICATION_SETTINGS.quietHoursEnabled,
    quietHoursStart: start,
    quietHoursEnd: end,
    hideSensitiveOnLockScreen:
      obj?.hideSensitiveOnLockScreen !== undefined
        ? Boolean(obj.hideSensitiveOnLockScreen)
        : DEFAULT_NOTIFICATION_SETTINGS.hideSensitiveOnLockScreen,
  };
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

export function isWithinQuietHours(
  settings: NotificationSettingsConfig,
  timezone = "UTC",
  now = new Date(),
): boolean {
  if (!settings.quietHoursEnabled) return false;
  const tz = isValidTimeZone(timezone) ? timezone : "UTC";
  const currentHHmm = getCurrentTimeString(tz, now);
  const nowMin = toMinutes(currentHHmm);
  const startMin = toMinutes(settings.quietHoursStart);
  const endMin = toMinutes(settings.quietHoursEnd);

  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  // Overnight quiet window (e.g., 22:00 -> 07:00)
  return nowMin >= startMin || nowMin < endMin;
}

export function shouldDeliverNotificationCategory(
  settings: NotificationSettingsConfig,
  category: NotificationCategoryKey,
  timezone = "UTC",
  now = new Date(),
): boolean {
  if (!settings.categories[category]) return false;
  if (category !== "alarms" && isWithinQuietHours(settings, timezone, now)) {
    return false;
  }
  return true;
}

export function buildPrivacyAwarePushText(
  category: NotificationCategoryKey,
  title: string,
  body: string,
  settings: NotificationSettingsConfig,
): { title: string; body: string } {
  if (!settings.hideSensitiveOnLockScreen) {
    return { title, body };
  }
  switch (category) {
    case "alarms":
      return {
        title: "TASKER Alarm",
        body: "Tap to open your active TASKER alarm.",
      };
    case "habits":
      return {
        title: "TASKER Habit Check-in",
        body: "Open TASKER to view your scheduled habit reminder.",
      };
    case "streaks":
      return {
        title: "TASKER Streak Update",
        body: "Open TASKER to keep your daily streak on track.",
      };
    case "planner":
      return {
        title: "TASKER Daily Plan",
        body: "Your daily plan update is ready in TASKER.",
      };
    case "calendar":
      return {
        title: "TASKER Calendar",
        body: "Open TASKER to view an upcoming schedule item.",
      };
    case "tasks":
    default:
      return {
        title: "TASKER Reminder",
        body: "Open TASKER to view your scheduled task reminder.",
      };
  }
}
