import crypto from "node:crypto";
import { dbAll, dbBool, dbGet, dbRun } from "./client";
import { computeNextAlarmTriggerAt, resolveAlarmAllowedDays } from "../alarms";
import { getTodayDateString, isValidTimeZone, zonedWallClockToUtc } from "../dates";
import { sanitizeText } from "../security";
import { getTaskById } from "./repository";
import type {
  AlarmActiveState,
  AlarmRecord,
  AlarmRepeatType,
  AlarmRingtoneId,
  NotificationRecord,
} from "@/types/seasona";

function nowIso(): string {
  return new Date().toISOString();
}

function mapAlarm(row: Record<string, unknown>): AlarmRecord {
  let repeatDays: number[] = [];
  try {
    const parsed = JSON.parse(String(row.repeat_days || "[]"));
    if (Array.isArray(parsed)) {
      repeatDays = parsed.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
    }
  } catch {
    repeatDays = [];
  }

  const nextTriggerAt = row.next_trigger_at ? String(row.next_trigger_at) : null;
  const snoozedUntil = row.snoozed_until ? String(row.snoozed_until) : null;
  const activeState = (String(row.active_state || "idle") as AlarmActiveState) || "idle";

  const effectiveTriggerAt =
    snoozedUntil && (!nextTriggerAt || Date.parse(snoozedUntil) <= Date.parse(nextTriggerAt))
      ? snoozedUntil
      : snoozedUntil || nextTriggerAt;

  return {
    id: String(row.id),
    userId: String(row.user_id),
    title: String(row.title),
    description: String(row.description ?? ""),
    alarmTime: String(row.alarm_time),
    alarmDate: row.alarm_date ? String(row.alarm_date) : null,
    timezone: String(row.timezone || "UTC"),
    repeatType: (String(row.repeat_type || "once") as AlarmRepeatType) || "once",
    repeatDays,
    ringtone: (String(row.ringtone || "default") as AlarmRingtoneId) || "default",
    customRingtoneUrl: row.custom_ringtone_url ? String(row.custom_ringtone_url) : null,
    customRingtoneName: row.custom_ringtone_name ? String(row.custom_ringtone_name) : null,
    vibrationEnabled: Boolean(row.vibration_enabled),
    isEnabled: Boolean(row.is_enabled),
    associatedTaskId: row.associated_task_id ? String(row.associated_task_id) : null,
    associatedTaskTitle: row.associated_task_title ? String(row.associated_task_title) : null,
    nextTriggerAt,
    snoozedUntil,
    lastFiredOccurrenceKey: row.last_fired_occurrence_key
      ? String(row.last_fired_occurrence_key)
      : null,
    lastDismissedOccurrenceKey: row.last_dismissed_occurrence_key
      ? String(row.last_dismissed_occurrence_key)
      : null,
    activeState,
    effectiveTriggerAt: Boolean(row.is_enabled) ? effectiveTriggerAt : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listUserAlarms(userId: string): Promise<AlarmRecord[]> {
  const rows = await dbAll<Record<string, unknown>>(
    `SELECT a.*, t.title AS associated_task_title
     FROM alarms a
     LEFT JOIN tasks t ON t.id = a.associated_task_id AND t.user_id = a.user_id
     WHERE a.user_id = ?
     ORDER BY a.is_enabled DESC,
              COALESCE(a.snoozed_until, a.next_trigger_at, '9999-12-31') ASC,
              a.alarm_time ASC`,
    userId,
  );
  return rows.map(mapAlarm);
}

export async function getAlarmById(
  userId: string,
  alarmId: string,
): Promise<AlarmRecord | null> {
  const row = await dbGet<Record<string, unknown>>(
    `SELECT a.*, t.title AS associated_task_title
     FROM alarms a
     LEFT JOIN tasks t ON t.id = a.associated_task_id AND t.user_id = a.user_id
     WHERE a.id = ? AND a.user_id = ?`,
    alarmId,
    userId,
  );
  return row ? mapAlarm(row) : null;
}

export async function createAlarm(
  userId: string,
  input: {
    title: string;
    description?: string;
    alarmTime: string;
    alarmDate?: string | null;
    timezone?: string;
    repeatType?: AlarmRepeatType;
    repeatDays?: number[];
    ringtone?: AlarmRingtoneId;
    customRingtoneUrl?: string | null;
    customRingtoneName?: string | null;
    vibrationEnabled?: boolean;
    isEnabled?: boolean;
    associatedTaskId?: string | null;
    now?: Date;
  },
): Promise<AlarmRecord> {
  const now = input.now ?? new Date();
  const tz = input.timezone && isValidTimeZone(input.timezone) ? input.timezone : "UTC";
  const repeatType: AlarmRepeatType = input.repeatType || "once";
  const repeatDays = resolveAlarmAllowedDays(repeatType, input.repeatDays || []);
  const isEnabled = input.isEnabled ?? true;

  let alarmDate: string | null = repeatType === "once" ? input.alarmDate ?? null : null;
  if (repeatType === "once" && !alarmDate) {
    const todayStr = getTodayDateString(tz, now);
    const todayTrigger = zonedWallClockToUtc(todayStr, input.alarmTime, tz);
    if (todayTrigger.getTime() > now.getTime()) {
      alarmDate = todayStr;
    } else {
      const next = computeNextAlarmTriggerAt({
        alarmTime: input.alarmTime,
        alarmDate: null,
        repeatType: "once",
        repeatDays: [],
        timezone: tz,
        afterDate: now,
      });
      alarmDate = next ? getTodayDateString(tz, new Date(next)) : todayStr;
    }
  }

  let associatedTaskId: string | null = null;
  if (input.associatedTaskId) {
    const task = await getTaskById(userId, input.associatedTaskId);
    if (task) {
      associatedTaskId = task.id;
    }
  }

  const nextTriggerAt = isEnabled
    ? computeNextAlarmTriggerAt({
        alarmTime: input.alarmTime,
        alarmDate,
        repeatType,
        repeatDays,
        timezone: tz,
        afterDate: now,
      })
    : null;

  const id = crypto.randomUUID();
  const ts = nowIso();

  await dbRun(
    `INSERT INTO alarms (
       id, user_id, title, description, alarm_time, alarm_date, timezone,
       repeat_type, repeat_days, ringtone, custom_ringtone_url, custom_ringtone_name,
       vibration_enabled, is_enabled, associated_task_id, next_trigger_at,
       snoozed_until, last_fired_occurrence_key, last_dismissed_occurrence_key,
       active_state, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, 'idle', ?, ?)`,
    id,
    userId,
    sanitizeText(input.title, 140),
    sanitizeText(input.description || "", 1000),
    input.alarmTime,
    alarmDate,
    tz,
    repeatType,
    JSON.stringify(repeatDays),
    input.ringtone || "default",
    input.customRingtoneUrl ? input.customRingtoneUrl.slice(0, 1000) : null,
    input.customRingtoneName ? sanitizeText(input.customRingtoneName, 200) : null,
    dbBool(input.vibrationEnabled ?? true),
    dbBool(isEnabled),
    associatedTaskId,
    nextTriggerAt,
    ts,
    ts,
  );

  return (await getAlarmById(userId, id))!;
}

export async function updateAlarmById(
  userId: string,
  alarmId: string,
  patch: {
    title?: string;
    description?: string;
    alarmTime?: string;
    alarmDate?: string | null;
    timezone?: string;
    repeatType?: AlarmRepeatType;
    repeatDays?: number[];
    ringtone?: AlarmRingtoneId;
    customRingtoneUrl?: string | null;
    customRingtoneName?: string | null;
    vibrationEnabled?: boolean;
    isEnabled?: boolean;
    associatedTaskId?: string | null;
    now?: Date;
  },
): Promise<AlarmRecord | null> {
  const existing = await getAlarmById(userId, alarmId);
  if (!existing) return null;

  const now = patch.now ?? new Date();
  const nextTitle =
    patch.title !== undefined ? sanitizeText(patch.title, 140) : existing.title;
  const nextDesc =
    patch.description !== undefined
      ? sanitizeText(patch.description, 1000)
      : existing.description;
  const nextTime = patch.alarmTime ?? existing.alarmTime;
  const nextTz =
    patch.timezone && isValidTimeZone(patch.timezone)
      ? patch.timezone
      : existing.timezone;
  const nextRepeatType = patch.repeatType ?? existing.repeatType;
  const nextRepeatDays = resolveAlarmAllowedDays(
    nextRepeatType,
    patch.repeatDays ?? existing.repeatDays,
  );
  const nextIsEnabled = patch.isEnabled ?? existing.isEnabled;

  let nextDate: string | null =
    nextRepeatType === "once"
      ? patch.alarmDate !== undefined
        ? patch.alarmDate
        : existing.alarmDate
      : null;
  if (nextRepeatType === "once" && !nextDate && nextIsEnabled) {
    const comp = computeNextAlarmTriggerAt({
      alarmTime: nextTime,
      alarmDate: null,
      repeatType: "once",
      repeatDays: [],
      timezone: nextTz,
      afterDate: now,
    });
    nextDate = comp ? getTodayDateString(nextTz, new Date(comp)) : getTodayDateString(nextTz, now);
  }

  let nextTaskId = existing.associatedTaskId;
  if (patch.associatedTaskId !== undefined) {
    if (!patch.associatedTaskId) {
      nextTaskId = null;
    } else {
      const task = await getTaskById(userId, patch.associatedTaskId);
      nextTaskId = task ? task.id : null;
    }
  }

  const scheduleChanged =
    patch.alarmTime !== undefined ||
    patch.alarmDate !== undefined ||
    patch.timezone !== undefined ||
    patch.repeatType !== undefined ||
    patch.repeatDays !== undefined ||
    patch.isEnabled !== undefined;

  const nextTriggerAt = nextIsEnabled
    ? scheduleChanged
      ? computeNextAlarmTriggerAt({
          alarmTime: nextTime,
          alarmDate: nextDate,
          repeatType: nextRepeatType,
          repeatDays: nextRepeatDays,
          timezone: nextTz,
          afterDate: now,
        })
      : existing.nextTriggerAt
    : null;

  await dbRun(
    `UPDATE alarms
     SET title = ?,
         description = ?,
         alarm_time = ?,
         alarm_date = ?,
         timezone = ?,
         repeat_type = ?,
         repeat_days = ?,
         ringtone = ?,
         custom_ringtone_url = ?,
         custom_ringtone_name = ?,
         vibration_enabled = ?,
         is_enabled = ?,
         associated_task_id = ?,
         next_trigger_at = ?,
         snoozed_until = ?,
         active_state = ?,
         updated_at = ?
     WHERE id = ? AND user_id = ?`,
    nextTitle,
    nextDesc,
    nextTime,
    nextDate,
    nextTz,
    nextRepeatType,
    JSON.stringify(nextRepeatDays),
    patch.ringtone ?? existing.ringtone,
    patch.customRingtoneUrl !== undefined
      ? patch.customRingtoneUrl
        ? patch.customRingtoneUrl.slice(0, 1000)
        : null
      : existing.customRingtoneUrl,
    patch.customRingtoneName !== undefined
      ? patch.customRingtoneName
        ? sanitizeText(patch.customRingtoneName, 200)
        : null
      : existing.customRingtoneName,
    dbBool(patch.vibrationEnabled ?? existing.vibrationEnabled),
    dbBool(nextIsEnabled),
    nextTaskId,
    nextTriggerAt,
    nextIsEnabled && !scheduleChanged ? existing.snoozedUntil : null,
    nextIsEnabled ? (scheduleChanged ? "idle" : existing.activeState) : "idle",
    nowIso(),
    alarmId,
    userId,
  );

  return getAlarmById(userId, alarmId);
}

export async function deleteAlarmById(userId: string, alarmId: string): Promise<boolean> {
  const res = await dbRun("DELETE FROM alarms WHERE id = ? AND user_id = ?", alarmId, userId);
  return res.changes > 0;
}

export async function applyAlarmAction(
  userId: string,
  alarmId: string,
  action: "ring" | "snooze_5" | "snooze_10" | "dismiss",
  options?: { occurrenceKey?: string; now?: Date },
): Promise<AlarmRecord | null> {
  const existing = await getAlarmById(userId, alarmId);
  if (!existing) return null;

  const now = options?.now ?? new Date();
  const occKey =
    options?.occurrenceKey ||
    existing.snoozedUntil ||
    existing.nextTriggerAt ||
    now.toISOString();

  if (action === "ring") {
    // Prevent duplicate ringing on another device if already dismissed for this occurrence
    if (existing.lastDismissedOccurrenceKey === occKey) {
      return existing;
    }
    await dbRun(
      `UPDATE alarms
       SET active_state = 'ringing',
           last_fired_occurrence_key = ?,
           updated_at = ?
       WHERE id = ? AND user_id = ?`,
      occKey,
      nowIso(),
      alarmId,
      userId,
    );
    return getAlarmById(userId, alarmId);
  }

  if (action === "snooze_5" || action === "snooze_10") {
    const minutes = action === "snooze_10" ? 10 : 5;
    const snoozedUntil = new Date(now.getTime() + minutes * 60_000).toISOString();
    await dbRun(
      `UPDATE alarms
       SET active_state = 'snoozed',
           snoozed_until = ?,
           last_fired_occurrence_key = ?,
           updated_at = ?
       WHERE id = ? AND user_id = ?`,
      snoozedUntil,
      occKey,
      nowIso(),
      alarmId,
      userId,
    );
    return getAlarmById(userId, alarmId);
  }

  // Dismiss action: stop alarm, preserve repeating future schedule, disable one-time alarm
  const isRepeating = existing.repeatType !== "once";
  const nextFutureTrigger = isRepeating
    ? computeNextAlarmTriggerAt({
        alarmTime: existing.alarmTime,
        alarmDate: null,
        repeatType: existing.repeatType,
        repeatDays: existing.repeatDays,
        timezone: existing.timezone,
        afterDate: new Date(Math.max(now.getTime(), Date.parse(existing.nextTriggerAt || "0") || 0)),
      })
    : null;

  await dbRun(
    `UPDATE alarms
     SET active_state = ?,
         is_enabled = ?,
         next_trigger_at = ?,
         snoozed_until = NULL,
         last_dismissed_occurrence_key = ?,
         updated_at = ?
     WHERE id = ? AND user_id = ?`,
    isRepeating ? "idle" : "dismissed",
    dbBool(isRepeating ? existing.isEnabled : false),
    nextFutureTrigger,
    occKey,
    nowIso(),
    alarmId,
    userId,
  );

  return getAlarmById(userId, alarmId);
}

export async function processDueAlarms(
  now = new Date(),
  onlyUserId?: string,
): Promise<Array<{ userId: string; alarm: AlarmRecord; notification: NotificationRecord }>> {
  const nowIsoStr = now.toISOString();
  const rows = onlyUserId
    ? await dbAll<Record<string, unknown>>(
        `SELECT a.*, t.title AS associated_task_title
         FROM alarms a
         LEFT JOIN tasks t ON t.id = a.associated_task_id AND t.user_id = a.user_id
         WHERE a.user_id = ?
           AND a.is_enabled = TRUE
           AND ((a.snoozed_until IS NOT NULL AND a.snoozed_until <= ?)
                OR (a.snoozed_until IS NULL AND a.next_trigger_at IS NOT NULL AND a.next_trigger_at <= ?))`,
        onlyUserId,
        nowIsoStr,
        nowIsoStr,
      )
    : await dbAll<Record<string, unknown>>(
        `SELECT a.*, t.title AS associated_task_title
         FROM alarms a
         LEFT JOIN tasks t ON t.id = a.associated_task_id AND t.user_id = a.user_id
         WHERE a.is_enabled = TRUE
           AND ((a.snoozed_until IS NOT NULL AND a.snoozed_until <= ?)
                OR (a.snoozed_until IS NULL AND a.next_trigger_at IS NOT NULL AND a.next_trigger_at <= ?))`,
        nowIsoStr,
        nowIsoStr,
      );

  const triggered: Array<{ userId: string; alarm: AlarmRecord; notification: NotificationRecord }> = [];

  for (const r of rows) {
    const alarm = mapAlarm(r);
    const occKey = alarm.snoozedUntil || alarm.nextTriggerAt || nowIsoStr;

    // Duplicate prevention: skip if already fired or dismissed for this exact occurrenceKey
    if (
      alarm.lastFiredOccurrenceKey === occKey ||
      alarm.lastDismissedOccurrenceKey === occKey
    ) {
      continue;
    }

    // Atomically mark fired occurrence so concurrent crons/tabs never double-send
    const markRes = await dbRun(
      `UPDATE alarms
       SET last_fired_occurrence_key = ?,
           active_state = 'ringing',
           updated_at = ?
       WHERE id = ?
         AND user_id = ?
         AND (last_fired_occurrence_key IS NULL OR last_fired_occurrence_key != ?)
         AND (last_dismissed_occurrence_key IS NULL OR last_dismissed_occurrence_key != ?)`,
      occKey,
      nowIso(),
      alarm.id,
      alarm.userId,
      occKey,
      occKey,
    );
    if (markRes.changes === 0) continue;

    const notifId = crypto.randomUUID();
    const ts = nowIso();
    const title = `Alarm: ${alarm.title}`;
    const body = alarm.description
      ? alarm.description
      : alarm.associatedTaskTitle
        ? `Linked task: ${alarm.associatedTaskTitle}`
        : `Scheduled for ${alarm.alarmTime} (${alarm.timezone})`;

    await dbRun(
      `INSERT INTO notifications (id, user_id, reminder_id, task_id, title, body, kind, is_read, created_at)
       VALUES (?, ?, NULL, ?, ?, ?, 'reminder', FALSE, ?)`,
      notifId,
      alarm.userId,
      alarm.associatedTaskId,
      title,
      body,
      ts,
    );

    const updatedAlarm: AlarmRecord = {
      ...alarm,
      lastFiredOccurrenceKey: occKey,
      activeState: "ringing",
      updatedAt: ts,
    };
    triggered.push({
      userId: alarm.userId,
      alarm: updatedAlarm,
      notification: {
        id: notifId,
        userId: alarm.userId,
        reminderId: null,
        taskId: alarm.associatedTaskId,
        title,
        body,
        kind: "reminder",
        isRead: false,
        readAt: null,
        actionTaken: null,
        createdAt: ts,
      },
    });
  }

  return triggered;
}
