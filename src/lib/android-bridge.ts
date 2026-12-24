"use client";

import type {
  AlarmRecord,
  NotificationSettingsConfig,
} from "../types/seasona";
import { DEFAULT_NOTIFICATION_SETTINGS } from "./notifications-config";

export interface AndroidBridgeCapabilities {
  available: boolean;
  sdkInt: number;
  canScheduleExactAlarms: boolean;
  hasNotificationPermission: boolean;
  isIgnoringBatteryOptimizations: boolean;
  scheduledAlarmCount: number;
  appVersion?: string;
}

interface TaskerAndroidNativeInterface {
  getCapabilitiesJson?: () => string;
  syncAlarmsJson?: (json: string) => void;
  syncConfigJson?: (json: string) => void;
  requestNotificationPermission?: () => void;
  openExactAlarmSettings?: () => void;
  requestBatteryOptimizationExemption?: () => void;
  scheduleTestAlarm?: (title: string) => boolean;
  clearUserData?: () => void;
}

declare global {
  interface Window {
    TaskerAndroid?: TaskerAndroidNativeInterface;
    __taskerHandleNativeDeepLink?: (path: string) => void;
    __taskerHandleNativeAlarmSynced?: () => void;
  }
}

export function getTaskerAndroidBridge(): TaskerAndroidNativeInterface | null {
  if (typeof window === "undefined") return null;
  return window.TaskerAndroid ?? null;
}

export function isNativeAndroidApp(): boolean {
  return Boolean(getTaskerAndroidBridge());
}

export function getAndroidCapabilities(): AndroidBridgeCapabilities {
  const bridge = getTaskerAndroidBridge();
  if (!bridge?.getCapabilitiesJson) {
    return {
      available: false,
      sdkInt: 0,
      canScheduleExactAlarms: false,
      hasNotificationPermission: false,
      isIgnoringBatteryOptimizations: false,
      scheduledAlarmCount: 0,
    };
  }
  try {
    const parsed = JSON.parse(bridge.getCapabilitiesJson()) as Partial<AndroidBridgeCapabilities>;
    return {
      available: true,
      sdkInt: Number(parsed.sdkInt ?? 0),
      canScheduleExactAlarms: Boolean(parsed.canScheduleExactAlarms),
      hasNotificationPermission: Boolean(parsed.hasNotificationPermission),
      isIgnoringBatteryOptimizations: Boolean(parsed.isIgnoringBatteryOptimizations),
      scheduledAlarmCount: Number(parsed.scheduledAlarmCount ?? 0),
      appVersion: typeof parsed.appVersion === "string" ? parsed.appVersion : undefined,
    };
  } catch {
    return {
      available: true,
      sdkInt: 0,
      canScheduleExactAlarms: false,
      hasNotificationPermission: false,
      isIgnoringBatteryOptimizations: false,
      scheduledAlarmCount: 0,
    };
  }
}

export function syncAlarmsToAndroid(alarms: AlarmRecord[]): void {
  const bridge = getTaskerAndroidBridge();
  if (!bridge?.syncAlarmsJson) return;
  try {
    bridge.syncAlarmsJson(JSON.stringify(alarms));
  } catch {
    // ignore native serialization errors
  }
}

export function syncNotificationSettingsToAndroid(params: {
  settings?: NotificationSettingsConfig | null;
  timezone: string;
  apiBaseUrl: string;
  userId: string;
}): void {
  const bridge = getTaskerAndroidBridge();
  if (!bridge?.syncConfigJson) return;
  try {
    bridge.syncConfigJson(
      JSON.stringify({
        userId: params.userId,
        timezone: params.timezone || "UTC",
        apiBaseUrl: params.apiBaseUrl,
        notificationSettings: params.settings ?? DEFAULT_NOTIFICATION_SETTINGS,
      }),
    );
  } catch {
    // ignore
  }
}

export function requestAndroidNotificationPermission(): boolean {
  const bridge = getTaskerAndroidBridge();
  if (!bridge?.requestNotificationPermission) return false;
  bridge.requestNotificationPermission();
  return true;
}

export function openAndroidExactAlarmSettings(): boolean {
  const bridge = getTaskerAndroidBridge();
  if (!bridge?.openExactAlarmSettings) return false;
  bridge.openExactAlarmSettings();
  return true;
}

export function requestAndroidBatteryExemption(): boolean {
  const bridge = getTaskerAndroidBridge();
  if (!bridge?.requestBatteryOptimizationExemption) return false;
  bridge.requestBatteryOptimizationExemption();
  return true;
}

export function scheduleTestNativeAndroidAlarm(title = "TASKER Smart Alarm Test"): boolean {
  const bridge = getTaskerAndroidBridge();
  if (!bridge?.scheduleTestAlarm) return false;
  try {
    return Boolean(bridge.scheduleTestAlarm(title));
  } catch {
    return false;
  }
}

export function clearAndroidUserData(): void {
  const bridge = getTaskerAndroidBridge();
  if (!bridge?.clearUserData) return;
  try {
    bridge.clearUserData();
  } catch {
    // ignore
  }
}

export function sanitizeNativeDeepLinkPath(rawPath: string): string | null {
  const trimmed = String(rawPath || "").trim();
  if (!trimmed) return null;
  try {
    const base = typeof window !== "undefined" ? window.location.origin : "https://task-remainder-puce.vercel.app";
    const url = new URL(trimmed, base);
    if (url.origin !== base) return null;
    if (!url.pathname.startsWith("/") || url.pathname.startsWith("//")) return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}
