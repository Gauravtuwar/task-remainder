import crypto from "node:crypto";
import type {
  AuthenticatedSessionUser,
  CalendarIntegrationRecord,
  CategoryRecord,
  DailyNoteRecord,
  DailyRoutineRecord,
  DigitalActivityType,
  NotificationRecord,
  ProductivityRecord,
  ProfileRecord,
  PushSubscriptionRecord,
  RecurrenceEditScope,
  RecurringRuleRecord,
  ReminderRecord,
  StreakFineRecord,
  TaskDifficulty,
  TaskHistoryRecord,
  TaskPriority,
  TaskRecord,
  TaskStatus,
  TaskVerificationMethod,
  TaskVerificationStatus,
  UserPreferencesRecord,
  UserRecord,
  UserStreakRecord,
} from "@/types/seasona";
import {
  awardGemsIdempotent,
  ensureUserGemsRow,
  evaluateTaskCompletionVerification,
  getGemsForDifficulty,
} from "./gamification-repo";
import { dbAll, dbBool, dbGet, dbRun, isPostgresMode, withDbTransaction } from "./client";
import { generateOccurrenceDates, type RecurrenceSpec } from "../recurrence";
import {
  addDaysToDateString,
  getTodayDateString,
  isTaskOverdue,
  zonedWallClockToUtc,
} from "../dates";
import {
  decryptSecret,
  encryptSecret,
  generateOpaqueToken,
  hashToken,
  sanitizeText,
} from "../security";
import { deleteAllUserAttachments } from "../storage";

const DEFAULT_CATEGORIES = [
  { name: "Personal", slug: "personal", color: "#3B82F6", icon: "user" },
  { name: "Study", slug: "study", color: "#8B5CF6", icon: "book-open" },
  { name: "Work", slug: "work", color: "#EA580C", icon: "briefcase" },
  { name: "Health", slug: "health", color: "#10B981", icon: "heart-pulse" },
  { name: "Family", slug: "family", color: "#EC4899", icon: "home" },
  { name: "Shopping", slug: "shopping", color: "#F59E0B", icon: "shopping-bag" },
  { name: "Exercise", slug: "exercise", color: "#06B6D4", icon: "dumbbell" },
  { name: "Other", slug: "other", color: "#64748B", icon: "tag" },
];

function nowIso(): string {
  return new Date().toISOString();
}

function mapUser(row: Record<string, unknown>): UserRecord {
  return {
    id: String(row.id),
    email: String(row.email),
    emailVerified: Boolean(row.email_verified),
    passwordHash: row.password_hash ? String(row.password_hash) : null,
    authProvider: (row.auth_provider as "email" | "google") || "email",
    providerAccountId: row.provider_account_id ? String(row.provider_account_id) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapProfile(row: Record<string, unknown>): ProfileRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    fullName: String(row.full_name),
    avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
    bio: String(row.bio ?? ""),
    timezone: String(row.timezone || "UTC"),
    locationLabel: String(row.location_label ?? ""),
    referralCode: row.referral_code ? String(row.referral_code) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function normalizeLanguage(raw: unknown): "en" | "hi" | "mr" {
  const val = String(raw || "en").toLowerCase();
  if (val === "hi" || val === "mr") return val;
  return "en";
}

function mapPreferences(row: Record<string, unknown>): UserPreferencesRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    themeMode: row.theme_mode as UserPreferencesRecord["themeMode"],
    manualSeason: row.manual_season as UserPreferencesRecord["manualSeason"],
    seasonCalendar: row.season_calendar as UserPreferencesRecord["seasonCalendar"],
    easyMode: Boolean(row.easy_mode),
    fontScale: row.font_scale as UserPreferencesRecord["fontScale"],
    highContrast: Boolean(row.high_contrast),
    reducedMotion: Boolean(row.reduced_motion),
    soundEnabled: Boolean(row.sound_enabled),
    soundVolume: Number(row.sound_volume ?? 70),
    soundChoice: row.sound_choice as UserPreferencesRecord["soundChoice"],
    defaultReminderMinutes: Number(row.default_reminder_minutes ?? 10),
    desktopNotifications: Boolean(row.desktop_notifications),
    morningSummaryEnabled: Boolean(row.morning_summary_enabled),
    morningSummaryTime: String(row.morning_summary_time || "08:00"),
    eveningSummaryEnabled: Boolean(row.evening_summary_enabled),
    eveningSummaryTime: String(row.evening_summary_time || "20:00"),
    weekStartsOn: Number(row.week_starts_on ?? 1),
    showWeather: Boolean(row.show_weather),
    weatherLat: row.weather_lat !== null && row.weather_lat !== undefined ? Number(row.weather_lat) : null,
    weatherLon: row.weather_lon !== null && row.weather_lon !== undefined ? Number(row.weather_lon) : null,
    weeklyReportEnabled: row.weekly_report_enabled !== undefined ? Boolean(row.weekly_report_enabled) : true,
    weeklyReportDay: row.weekly_report_day !== undefined ? Number(row.weekly_report_day) : 0,
    language: normalizeLanguage(row.language),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapRecurringRule(row: Record<string, unknown>): RecurringRuleRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    frequency: row.frequency as RecurringRuleRecord["frequency"],
    intervalValue: Number(row.interval_value ?? 1),
    daysOfWeek: JSON.parse(String(row.days_of_week || "[]")) as number[],
    dayOfMonth: row.day_of_month !== null && row.day_of_month !== undefined ? Number(row.day_of_month) : null,
    monthOfYear: row.month_of_year !== null && row.month_of_year !== undefined ? Number(row.month_of_year) : null,
    endDate: row.end_date ? String(row.end_date) : null,
    countLimit: row.count_limit !== null && row.count_limit !== undefined ? Number(row.count_limit) : null,
    exceptions: JSON.parse(String(row.exceptions_json || "[]")) as string[],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapTask(row: Record<string, unknown>): TaskRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    categoryId: row.category_id ? String(row.category_id) : null,
    categoryName: String(row.category_name || "Personal"),
    recurringRuleId: row.recurring_rule_id ? String(row.recurring_rule_id) : null,
    parentTaskId: row.parent_task_id ? String(row.parent_task_id) : null,
    title: String(row.title),
    description: String(row.description ?? ""),
    notes: String(row.notes ?? ""),
    scheduledDate: String(row.scheduled_date),
    startTime: row.start_time ? String(row.start_time) : null,
    endTime: row.end_time ? String(row.end_time) : null,
    timezone: String(row.timezone || "UTC"),
    priority: row.priority as TaskPriority,
    status: row.status as TaskStatus,
    completedAt: row.completed_at ? String(row.completed_at) : null,
    skippedAt: row.skipped_at ? String(row.skipped_at) : null,
    attachmentName: row.attachment_name ? String(row.attachment_name) : null,
    attachmentUrl: row.attachment_url ? String(row.attachment_url) : null,
    attachmentSize: row.attachment_size !== null && row.attachment_size !== undefined ? Number(row.attachment_size) : null,
    attachmentType: row.attachment_type ? String(row.attachment_type) : null,
    googleEventId: row.google_event_id ? String(row.google_event_id) : null,
    isBreak: Boolean(row.is_break),
    difficulty: (row.difficulty as TaskDifficulty) || "easy",
    verificationMethod: (row.verification_method as TaskVerificationMethod) || "manual",
    verificationStatus: (row.verification_status as TaskVerificationStatus) || "unverified",
    verificationNote: String(row.verification_note ?? ""),
    verifiedAt: row.verified_at ? String(row.verified_at) : null,
    rewardClaimed: Boolean(row.reward_claimed),
    activityType: row.activity_type ? (String(row.activity_type) as DigitalActivityType) : null,
    targetDurationMinutes:
      row.target_duration_minutes !== null && row.target_duration_minutes !== undefined
        ? Number(row.target_duration_minutes)
        : null,
    trackedSeconds: Number(row.tracked_seconds ?? 0),
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapReminder(row: Record<string, unknown>): ReminderRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    taskId: String(row.task_id),
    triggerAt: String(row.trigger_at),
    offsetMinutes: Number(row.offset_minutes ?? 0),
    channel: row.channel as ReminderRecord["channel"],
    status: row.status as ReminderRecord["status"],
    snoozeCount: Number(row.snooze_count ?? 0),
    lastError: row.last_error ? String(row.last_error) : null,
    sentAt: row.sent_at ? String(row.sent_at) : null,
    acknowledgedAt: row.acknowledged_at ? String(row.acknowledged_at) : null,
    dedupeKey: String(row.dedupe_key),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapNotification(row: Record<string, unknown>): NotificationRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    reminderId: row.reminder_id ? String(row.reminder_id) : null,
    taskId: row.task_id ? String(row.task_id) : null,
    title: String(row.title),
    body: String(row.body),
    kind: row.kind as NotificationRecord["kind"],
    isRead: Boolean(row.is_read),
    readAt: row.read_at ? String(row.read_at) : null,
    actionTaken: row.action_taken ? String(row.action_taken) : null,
    createdAt: String(row.created_at),
  };
}

function mapRoutine(row: Record<string, unknown>): DailyRoutineRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    period: row.period as DailyRoutineRecord["period"],
    title: String(row.title),
    timeSlot: String(row.time_slot || "08:00"),
    durationMinutes: Number(row.duration_minutes ?? 15),
    isActive: Boolean(row.is_active),
    sortOrder: Number(row.sort_order ?? 0),
    lastCompletedDate: row.last_completed_date ? String(row.last_completed_date) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapNote(row: Record<string, unknown>): DailyNoteRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    noteDate: String(row.note_date),
    title: String(row.title),
    content: String(row.content),
    mood: String(row.mood || "calm"),
    isPinned: Boolean(row.is_pinned),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapIntegration(row: Record<string, unknown>): CalendarIntegrationRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    provider: row.provider as CalendarIntegrationRecord["provider"],
    status: row.status as CalendarIntegrationRecord["status"],
    externalCalendarId: row.external_calendar_id ? String(row.external_calendar_id) : null,
    icsFeedToken: row.ics_feed_token ? String(row.ics_feed_token) : null,
    lastSyncedAt: row.last_synced_at ? String(row.last_synced_at) : null,
    syncError: row.sync_error ? String(row.sync_error) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function ensureUserDefaults(
  userId: string,
  fullName: string,
  timezone = "UTC",
): Promise<void> {
  const ts = nowIso();

  const existingProfile = await dbGet(
    "SELECT id FROM profiles WHERE user_id = ?",
    userId,
  );
  if (!existingProfile) {
    const refCode = `TSK-${generateOpaqueToken(4).slice(0, 6).toUpperCase()}`;
    await dbRun(
      `INSERT INTO profiles (id, user_id, full_name, bio, timezone, location_label, referral_code, created_at, updated_at)
       VALUES (?, ?, ?, '', ?, '', ?, ?, ?)`,
      crypto.randomUUID(),
      userId,
      sanitizeText(fullName, 100),
      timezone || "UTC",
      refCode,
      ts,
      ts,
    );
  }
  await ensureUserGemsRow(userId);

  const existingPrefs = await dbGet(
    "SELECT id FROM user_preferences WHERE user_id = ?",
    userId,
  );
  if (!existingPrefs) {
    const calendar = timezone.startsWith("Asia/") ? "indian" : "auto";
    await dbRun(
      `INSERT INTO user_preferences (id, user_id, season_calendar, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      crypto.randomUUID(),
      userId,
      calendar,
      ts,
      ts,
    );
  }

  const catCountRow = await dbGet<{ cnt: number }>(
    "SELECT COUNT(*) as cnt FROM categories WHERE user_id = ?",
    userId,
  );
  if (Number(catCountRow?.cnt ?? 0) === 0) {
    for (const cat of DEFAULT_CATEGORIES) {
      await dbRun(
        `INSERT INTO categories (id, user_id, name, slug, color, icon, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, TRUE, ?, ?)`,
        crypto.randomUUID(),
        userId,
        cat.name,
        cat.slug,
        cat.color,
        cat.icon,
        ts,
        ts,
      );
    }
  }

  const icsRow = await dbGet(
    "SELECT id FROM calendar_integrations WHERE user_id = ? AND provider = 'apple_ics'",
    userId,
  );
  if (!icsRow) {
    await dbRun(
      `INSERT INTO calendar_integrations (id, user_id, provider, status, ics_feed_token, created_at, updated_at)
       VALUES (?, ?, 'apple_ics', 'connected', ?, ?, ?)`,
      crypto.randomUUID(),
      userId,
      generateOpaqueToken(24),
      ts,
      ts,
    );
  }
}

export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  const row = await dbGet<Record<string, unknown>>(
    "SELECT * FROM users WHERE lower(email) = lower(?)",
    email.trim(),
  );
  return row ? mapUser(row) : null;
}

export async function findUserById(userId: string): Promise<UserRecord | null> {
  const row = await dbGet<Record<string, unknown>>(
    "SELECT * FROM users WHERE id = ?",
    userId,
  );
  return row ? mapUser(row) : null;
}

export async function createUserAccount(params: {
  id?: string;
  email: string;
  fullName: string;
  passwordHash: string | null;
  authProvider: "email" | "google";
  providerAccountId?: string | null;
  emailVerified?: boolean;
  timezone?: string;
}): Promise<UserRecord> {
  const ts = nowIso();
  const id = params.id || crypto.randomUUID();
  const normalizedEmail = params.email.trim().toLowerCase();

  await dbRun(
    `INSERT INTO users (id, email, email_verified, password_hash, auth_provider, provider_account_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    normalizedEmail,
    dbBool(Boolean(params.emailVerified)),
    params.passwordHash,
    params.authProvider,
    params.providerAccountId ?? null,
    ts,
    ts,
  );

  await ensureUserDefaults(id, params.fullName, params.timezone || "UTC");
  return (await findUserById(id))!;
}

export async function findOrCreateGoogleUser(params: {
  email: string;
  fullName: string;
  googleId: string;
  avatarUrl?: string | null;
  emailVerified?: boolean;
}): Promise<UserRecord> {
  const byProviderRow = await dbGet<Record<string, unknown>>(
    "SELECT * FROM users WHERE provider_account_id = ?",
    params.googleId,
  );
  const existing = byProviderRow ? mapUser(byProviderRow) : await findUserByEmail(params.email);

  if (existing) {
    if (!existing.emailVerified && existing.authProvider !== "google") {
      // Prevent pre-hijacking: an unverified email/password signup must NEVER retain its password after Google OAuth verifies ownership
      await dbRun(
        `UPDATE users
         SET email_verified = TRUE,
             password_hash = NULL,
             auth_provider = 'google',
             provider_account_id = ?,
             updated_at = ?
         WHERE id = ?`,
        params.googleId,
        nowIso(),
        existing.id,
      );
      await dbRun("DELETE FROM sessions WHERE user_id = ?", existing.id);
      await dbRun("DELETE FROM auth_tokens WHERE user_id = ?", existing.id);
    } else {
      await dbRun(
        `UPDATE users SET email_verified = TRUE, provider_account_id = COALESCE(provider_account_id, ?), updated_at = ? WHERE id = ?`,
        params.googleId,
        nowIso(),
        existing.id,
      );
    }
    if (params.avatarUrl) {
      await dbRun(
        `UPDATE profiles SET avatar_url = ?, updated_at = ? WHERE user_id = ?`,
        params.avatarUrl,
        nowIso(),
        existing.id,
      );
    }
    await ensureUserDefaults(existing.id, params.fullName);
    return (await findUserById(existing.id))!;
  }

  const created = await createUserAccount({
    email: params.email,
    fullName: params.fullName,
    passwordHash: null,
    authProvider: "google",
    providerAccountId: params.googleId,
    emailVerified: params.emailVerified ?? true,
  });
  if (params.avatarUrl) {
    await dbRun(
      `UPDATE profiles SET avatar_url = ? WHERE user_id = ?`,
      params.avatarUrl,
      created.id,
    );
  }
  return created;
}

export const MAX_ACTIVE_DEVICES_PER_USER = 4;
export const MAX_ACTIVE_DEVICES_MESSAGE =
  "You have reached the maximum limit of 4 active devices. Please log out from another device before continuing.";
export const SESSION_ABSOLUTE_MAX_MS = 15 * 86_400_000;
export const SESSION_INACTIVITY_MAX_MS = 7 * 86_400_000;

export class MaxActiveDevicesError extends Error {
  readonly statusCode = 403;
  readonly activeDevices: number;

  constructor(activeDevices = MAX_ACTIVE_DEVICES_PER_USER) {
    super(MAX_ACTIVE_DEVICES_MESSAGE);
    this.name = "MaxActiveDevicesError";
    this.activeDevices = activeDevices;
  }
}

export interface ActiveDeviceSessionSummary {
  id: string;
  deviceLabel: string;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export type SessionExpiryReason = "absolute" | "inactivity";

function computeSessionExpiryReason(
  row: { created_at: string; expires_at: string; last_activity_at?: string | null },
  nowMs = Date.now(),
): SessionExpiryReason | null {
  const createdMs = Date.parse(row.created_at);
  const expiresMs = Date.parse(row.expires_at);
  const lastActivityMs = Date.parse(row.last_activity_at || row.created_at);

  if (!Number.isFinite(createdMs) || !Number.isFinite(expiresMs) || !Number.isFinite(lastActivityMs)) {
    return "absolute";
  }
  if (nowMs >= expiresMs || nowMs >= createdMs + SESSION_ABSOLUTE_MAX_MS) {
    return "absolute";
  }
  if (nowMs >= lastActivityMs + SESSION_INACTIVITY_MAX_MS) {
    return "inactivity";
  }
  return null;
}

function summarizeUserAgent(ua: string): string {
  const clean = (ua || "").trim();
  if (!clean) return "Web Browser";
  const browser = clean.includes("Edg/")
    ? "Edge"
    : clean.includes("Chrome/") && !clean.includes("Edg/")
      ? "Chrome"
      : clean.includes("Firefox/")
        ? "Firefox"
        : clean.includes("Safari/") && !clean.includes("Chrome/")
          ? "Safari"
          : "Browser";
  const os = clean.includes("Android")
    ? "Android"
    : clean.includes("iPhone") || clean.includes("iPad")
      ? "iOS"
      : clean.includes("Windows")
        ? "Windows"
        : clean.includes("Mac OS X")
          ? "macOS"
          : clean.includes("Linux")
            ? "Linux"
            : "Device";
  return `${browser} on ${os}`;
}

export async function createSessionRecord(
  userId: string,
  rememberMe: boolean,
  userAgent = "",
  options?: { now?: Date },
): Promise<{
  id: string;
  rawToken: string;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
}> {
  const nowMs = options?.now ? options.now.getTime() : Date.now();
  const createdAt = new Date(nowMs).toISOString();
  const lastActivityAt = createdAt;
  const ttlMs = rememberMe ? SESSION_ABSOLUTE_MAX_MS : Math.min(2 * 86_400_000, SESSION_ABSOLUTE_MAX_MS);
  const expiresAt = new Date(nowMs + ttlMs).toISOString();
  const sessionId = crypto.randomUUID();
  const rawToken = generateOpaqueToken(32);
  const tokenHash = hashToken(rawToken);
  const sanitizedUa = userAgent.slice(0, 300);

  await withDbTransaction(async (tx) => {
    if (isPostgresMode()) {
      await tx.get("SELECT id FROM users WHERE id = ? FOR UPDATE", userId);
    }

    const existingSessions = await tx.all<{
      id: string;
      created_at: string;
      expires_at: string;
      last_activity_at: string | null;
    }>(
      "SELECT id, created_at, expires_at, last_activity_at FROM sessions WHERE user_id = ?",
      userId,
    );

    const expiredIds: string[] = [];
    let activeCount = 0;
    for (const row of existingSessions) {
      if (computeSessionExpiryReason(row, nowMs) !== null) {
        expiredIds.push(row.id);
      } else {
        activeCount += 1;
      }
    }

    if (expiredIds.length > 0) {
      const placeholders = expiredIds.map(() => "?").join(", ");
      await tx.run(
        `DELETE FROM sessions WHERE user_id = ? AND id IN (${placeholders})`,
        userId,
        ...expiredIds,
      );
    }

    if (activeCount >= MAX_ACTIVE_DEVICES_PER_USER) {
      throw new MaxActiveDevicesError(activeCount);
    }

    await tx.run(
      `INSERT INTO sessions (id, user_id, token_hash, remember_me, expires_at, last_activity_at, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      sessionId,
      userId,
      tokenHash,
      dbBool(rememberMe),
      expiresAt,
      lastActivityAt,
      sanitizedUa,
      createdAt,
    );
  });

  return { id: sessionId, rawToken, createdAt, lastActivityAt, expiresAt };
}

export async function inspectSessionByToken(
  rawToken: string,
  options?: { touchActivity?: boolean; now?: Date },
): Promise<{
  user: AuthenticatedSessionUser | null;
  expired: boolean;
  expiredReason: SessionExpiryReason | null;
  sessionId?: string;
}> {
  const nowMs = options?.now ? options.now.getTime() : Date.now();
  const tokenHash = hashToken(rawToken);
  const sessionRow = await dbGet<{
    id: string;
    user_id: string;
    created_at: string;
    expires_at: string;
    last_activity_at: string | null;
  }>(
    "SELECT id, user_id, created_at, expires_at, last_activity_at FROM sessions WHERE token_hash = ?",
    tokenHash,
  );
  if (!sessionRow) {
    return { user: null, expired: false, expiredReason: null };
  }

  const expiredReason = computeSessionExpiryReason(sessionRow, nowMs);
  if (expiredReason) {
    await dbRun("DELETE FROM sessions WHERE id = ?", sessionRow.id);
    return { user: null, expired: true, expiredReason };
  }

  const lastActivityMs = sessionRow.last_activity_at
    ? Date.parse(sessionRow.last_activity_at)
    : Number.NaN;
  const shouldTouchActivity =
    Boolean(options?.touchActivity) &&
    (!Number.isFinite(lastActivityMs) || Math.abs(nowMs - lastActivityMs) >= 5 * 60_000);

  const [, user] = await Promise.all([
    shouldTouchActivity
      ? dbRun(
          "UPDATE sessions SET last_activity_at = ? WHERE id = ?",
          new Date(nowMs).toISOString(),
          sessionRow.id,
        )
      : Promise.resolve(undefined),
    getAuthenticatedUserById(sessionRow.user_id),
  ]);
  return { user, expired: false, expiredReason: null, sessionId: sessionRow.id };
}

export async function getSessionUserByToken(
  rawToken: string,
  options?: { touchActivity?: boolean; now?: Date },
): Promise<AuthenticatedSessionUser | null> {
  const result = await inspectSessionByToken(rawToken, options);
  return result.user;
}

export async function listUserActiveSessions(
  userId: string,
  currentRawToken?: string,
  nowMs = Date.now(),
): Promise<ActiveDeviceSessionSummary[]> {
  const rows = await dbAll<{
    id: string;
    token_hash: string;
    created_at: string;
    expires_at: string;
    last_activity_at: string | null;
    user_agent: string | null;
  }>(
    `SELECT id, token_hash, created_at, expires_at, last_activity_at, user_agent
     FROM sessions
     WHERE user_id = ?
     ORDER BY COALESCE(last_activity_at, created_at) DESC, created_at DESC`,
    userId,
  );

  const currentHash = currentRawToken ? hashToken(currentRawToken) : null;
  const expiredIds: string[] = [];
  const active: ActiveDeviceSessionSummary[] = [];

  for (const row of rows) {
    if (computeSessionExpiryReason(row, nowMs) !== null) {
      expiredIds.push(row.id);
      continue;
    }
    active.push({
      id: row.id,
      deviceLabel: summarizeUserAgent(row.user_agent || ""),
      createdAt: String(row.created_at),
      lastActivityAt: String(row.last_activity_at || row.created_at),
      expiresAt: String(row.expires_at),
      isCurrent: Boolean(currentHash && row.token_hash === currentHash),
    });
  }

  if (expiredIds.length > 0) {
    const placeholders = expiredIds.map(() => "?").join(", ");
    await dbRun(
      `DELETE FROM sessions WHERE user_id = ? AND id IN (${placeholders})`,
      userId,
      ...expiredIds,
    );
  }

  return active;
}

export async function revokeUserSessionById(userId: string, sessionId: string): Promise<boolean> {
  const res = await dbRun(
    "DELETE FROM sessions WHERE id = ? AND user_id = ?",
    sessionId,
    userId,
  );
  return res.changes > 0;
}

async function queryJoinedAuthenticatedUser(
  userId: string,
): Promise<AuthenticatedSessionUser | null> {
  const row = await dbGet<Record<string, unknown>>(
    `SELECT
       u.id AS u_id,
       u.email AS u_email,
       u.email_verified AS u_email_verified,
       u.auth_provider AS u_auth_provider,
       p.id AS p_id,
       p.user_id AS p_user_id,
       p.full_name AS p_full_name,
       p.avatar_url AS p_avatar_url,
       p.bio AS p_bio,
       p.timezone AS p_timezone,
       p.location_label AS p_location_label,
       p.referral_code AS p_referral_code,
       p.created_at AS p_created_at,
       p.updated_at AS p_updated_at,
       up.id AS up_id,
       up.user_id AS up_user_id,
       up.theme_mode AS up_theme_mode,
       up.manual_season AS up_manual_season,
       up.season_calendar AS up_season_calendar,
       up.easy_mode AS up_easy_mode,
       up.font_scale AS up_font_scale,
       up.high_contrast AS up_high_contrast,
       up.reduced_motion AS up_reduced_motion,
       up.sound_enabled AS up_sound_enabled,
       up.sound_volume AS up_sound_volume,
       up.sound_choice AS up_sound_choice,
       up.default_reminder_minutes AS up_default_reminder_minutes,
       up.desktop_notifications AS up_desktop_notifications,
       up.morning_summary_enabled AS up_morning_summary_enabled,
       up.morning_summary_time AS up_morning_summary_time,
       up.evening_summary_enabled AS up_evening_summary_enabled,
       up.evening_summary_time AS up_evening_summary_time,
       up.week_starts_on AS up_week_starts_on,
       up.show_weather AS up_show_weather,
       up.weather_lat AS up_weather_lat,
       up.weather_lon AS up_weather_lon,
       up.weekly_report_enabled AS up_weekly_report_enabled,
       up.weekly_report_day AS up_weekly_report_day,
       up.language AS up_language,
       up.created_at AS up_created_at,
       up.updated_at AS up_updated_at
     FROM users u
     INNER JOIN profiles p ON p.user_id = u.id
     INNER JOIN user_preferences up ON up.user_id = u.id
     WHERE u.id = ?`,
    userId,
  );
  if (!row) return null;

  return {
    id: String(row.u_id),
    email: String(row.u_email),
    emailVerified: Boolean(row.u_email_verified),
    authProvider: row.u_auth_provider as UserRecord["authProvider"],
    profile: mapProfile({
      id: row.p_id,
      user_id: row.p_user_id,
      full_name: row.p_full_name,
      avatar_url: row.p_avatar_url,
      bio: row.p_bio,
      timezone: row.p_timezone,
      location_label: row.p_location_label,
      referral_code: row.p_referral_code,
      created_at: row.p_created_at,
      updated_at: row.p_updated_at,
    }),
    preferences: mapPreferences({
      id: row.up_id,
      user_id: row.up_user_id,
      theme_mode: row.up_theme_mode,
      manual_season: row.up_manual_season,
      season_calendar: row.up_season_calendar,
      easy_mode: row.up_easy_mode,
      font_scale: row.up_font_scale,
      high_contrast: row.up_high_contrast,
      reduced_motion: row.up_reduced_motion,
      sound_enabled: row.up_sound_enabled,
      sound_volume: row.up_sound_volume,
      sound_choice: row.up_sound_choice,
      default_reminder_minutes: row.up_default_reminder_minutes,
      desktop_notifications: row.up_desktop_notifications,
      morning_summary_enabled: row.up_morning_summary_enabled,
      morning_summary_time: row.up_morning_summary_time,
      evening_summary_enabled: row.up_evening_summary_enabled,
      evening_summary_time: row.up_evening_summary_time,
      week_starts_on: row.up_week_starts_on,
      show_weather: row.up_show_weather,
      weather_lat: row.up_weather_lat,
      weather_lon: row.up_weather_lon,
      weekly_report_enabled: row.up_weekly_report_enabled,
      weekly_report_day: row.up_weekly_report_day,
      language: row.up_language,
      created_at: row.up_created_at,
      updated_at: row.up_updated_at,
    }),
  };
}

export async function getAuthenticatedUserById(
  userId: string,
): Promise<AuthenticatedSessionUser | null> {
  const joined = await queryJoinedAuthenticatedUser(userId);
  if (joined) return joined;

  const user = await findUserById(userId);
  if (!user) return null;

  await ensureUserDefaults(user.id, user.email.split("@")[0] || "User");
  return queryJoinedAuthenticatedUser(userId);
}

export async function deleteSessionByToken(rawToken: string): Promise<void> {
  await dbRun("DELETE FROM sessions WHERE token_hash = ?", hashToken(rawToken));
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  await dbRun("DELETE FROM sessions WHERE user_id = ?", userId);
}

export async function revokeOtherUserSessions(
  userId: string,
  keepRawToken?: string,
): Promise<void> {
  if (!keepRawToken) {
    await revokeAllUserSessions(userId);
    return;
  }
  await dbRun(
    "DELETE FROM sessions WHERE user_id = ? AND token_hash != ?",
    userId,
    hashToken(keepRawToken),
  );
}

export async function createAuthToken(
  userId: string,
  email: string,
  purpose: "verify_email" | "reset_password",
  ttlMinutes = 30,
): Promise<string> {
  const ts = nowIso();
  await dbRun(
    `UPDATE auth_tokens SET used_at = ?
     WHERE user_id = ? AND purpose = ? AND used_at IS NULL`,
    ts,
    userId,
    purpose,
  );
  const rawToken = generateOpaqueToken(32);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();
  await dbRun(
    `INSERT INTO auth_tokens (id, user_id, email, token_hash, purpose, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    crypto.randomUUID(),
    userId,
    email.toLowerCase(),
    hashToken(rawToken),
    purpose,
    expiresAt,
    ts,
  );
  return rawToken;
}

export async function validateAuthToken(
  rawToken: string,
  purpose: "verify_email" | "reset_password",
): Promise<{ userId: string; email: string } | null> {
  const row = await dbGet<{
    user_id: string;
    email: string;
    expires_at: string;
    used_at: string | null;
  }>(
    `SELECT user_id, email, expires_at, used_at FROM auth_tokens
     WHERE token_hash = ? AND purpose = ?`,
    hashToken(rawToken),
    purpose,
  );

  if (!row || row.used_at || Date.parse(row.expires_at) <= Date.now()) {
    return null;
  }
  return { userId: row.user_id, email: row.email };
}

export async function consumeAuthToken(
  rawToken: string,
  purpose: "verify_email" | "reset_password",
): Promise<{ userId: string; email: string } | null> {
  const ts = nowIso();
  const row = await dbGet<{
    id: string;
    user_id: string;
    email: string;
    expires_at: string;
    used_at: string | null;
  }>(
    `SELECT id, user_id, email, expires_at, used_at FROM auth_tokens
     WHERE token_hash = ? AND purpose = ?`,
    hashToken(rawToken),
    purpose,
  );

  if (!row || row.used_at || Date.parse(row.expires_at) <= Date.now()) {
    return null;
  }

  const res = await dbRun(
    "UPDATE auth_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL",
    ts,
    row.id,
  );
  if (res.changes !== 1) {
    return null;
  }
  return { userId: row.user_id, email: row.email };
}

export async function markEmailVerified(userId: string): Promise<void> {
  await dbRun(
    "UPDATE users SET email_verified = TRUE, updated_at = ? WHERE id = ?",
    nowIso(),
    userId,
  );
}

export async function updateUserPasswordHash(
  userId: string,
  passwordHash: string,
): Promise<void> {
  await dbRun(
    "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
    passwordHash,
    nowIso(),
    userId,
  );
}

export async function updateProfile(
  userId: string,
  patch: Partial<Pick<ProfileRecord, "fullName" | "bio" | "timezone" | "locationLabel" | "avatarUrl">>,
): Promise<ProfileRecord> {
  const current = (await dbGet<Record<string, unknown>>(
    "SELECT * FROM profiles WHERE user_id = ?",
    userId,
  ))!;
  const updated = {
    fullName: patch.fullName !== undefined ? sanitizeText(patch.fullName, 100) : String(current.full_name),
    bio: patch.bio !== undefined ? sanitizeText(patch.bio, 500) : String(current.bio ?? ""),
    timezone: patch.timezone !== undefined ? patch.timezone : String(current.timezone),
    locationLabel:
      patch.locationLabel !== undefined
        ? sanitizeText(patch.locationLabel, 120)
        : String(current.location_label ?? ""),
    avatarUrl: patch.avatarUrl !== undefined ? patch.avatarUrl : (current.avatar_url ? String(current.avatar_url) : null),
  };
  await dbRun(
    `UPDATE profiles SET full_name = ?, bio = ?, timezone = ?, location_label = ?, avatar_url = ?, updated_at = ?
     WHERE user_id = ?`,
    updated.fullName,
    updated.bio,
    updated.timezone,
    updated.locationLabel,
    updated.avatarUrl,
    nowIso(),
    userId,
  );
  return mapProfile(
    (await dbGet<Record<string, unknown>>(
      "SELECT * FROM profiles WHERE user_id = ?",
      userId,
    ))!,
  );
}

export async function updatePreferences(
  userId: string,
  patch: Partial<UserPreferencesRecord>,
): Promise<UserPreferencesRecord> {
  const current = mapPreferences(
    (await dbGet<Record<string, unknown>>(
      "SELECT * FROM user_preferences WHERE user_id = ?",
      userId,
    ))!,
  );
  const next: UserPreferencesRecord = { ...current, ...patch };
  await dbRun(
    `UPDATE user_preferences SET
      theme_mode = ?, manual_season = ?, season_calendar = ?, easy_mode = ?, font_scale = ?,
      high_contrast = ?, reduced_motion = ?, sound_enabled = ?, sound_volume = ?, sound_choice = ?,
      default_reminder_minutes = ?, desktop_notifications = ?, morning_summary_enabled = ?,
      morning_summary_time = ?, evening_summary_enabled = ?, evening_summary_time = ?,
      week_starts_on = ?, show_weather = ?, weather_lat = ?, weather_lon = ?,
      weekly_report_enabled = ?, weekly_report_day = ?, language = ?, updated_at = ?
     WHERE user_id = ?`,
    next.themeMode,
    next.manualSeason,
    next.seasonCalendar,
    dbBool(Boolean(next.easyMode)),
    next.fontScale,
    dbBool(Boolean(next.highContrast)),
    dbBool(Boolean(next.reducedMotion)),
    dbBool(Boolean(next.soundEnabled)),
    next.soundVolume,
    next.soundChoice,
    next.defaultReminderMinutes,
    dbBool(Boolean(next.desktopNotifications)),
    dbBool(Boolean(next.morningSummaryEnabled)),
    next.morningSummaryTime,
    dbBool(Boolean(next.eveningSummaryEnabled)),
    next.eveningSummaryTime,
    next.weekStartsOn,
    dbBool(Boolean(next.showWeather)),
    next.weatherLat,
    next.weatherLon,
    dbBool(next.weeklyReportEnabled !== false),
    next.weeklyReportDay ?? 0,
    normalizeLanguage(next.language),
    nowIso(),
    userId,
  );
  return mapPreferences(
    (await dbGet<Record<string, unknown>>(
      "SELECT * FROM user_preferences WHERE user_id = ?",
      userId,
    ))!,
  );
}

export async function listCategories(userId: string): Promise<CategoryRecord[]> {
  const rows = await dbAll<Record<string, unknown>>(
    "SELECT * FROM categories WHERE user_id = ? ORDER BY is_default DESC, name ASC",
    userId,
  );
  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    name: String(r.name),
    slug: String(r.slug),
    color: String(r.color),
    icon: String(r.icon),
    isDefault: Boolean(r.is_default),
  }));
}

export async function syncTaskReminder(
  userId: string,
  task: TaskRecord,
  offsetMinutes: number | null | undefined,
): Promise<ReminderRecord | null> {
  // Cancel any scheduled reminders for this task so editing/rescheduling never duplicates
  await dbRun(
    `UPDATE reminders SET status = 'cancelled', updated_at = ?
     WHERE user_id = ? AND task_id = ? AND status IN ('scheduled', 'snoozed')`,
    nowIso(),
    userId,
    task.id,
  );

  if (task.status !== "pending" || offsetMinutes === null || offsetMinutes === undefined) {
    return null;
  }

  const effectiveTime = task.startTime || "09:00";
  const eventUtc = zonedWallClockToUtc(task.scheduledDate, effectiveTime, task.timezone || "UTC");
  const triggerUtc = new Date(eventUtc.getTime() - offsetMinutes * 60_000);
  const triggerIso = triggerUtc.toISOString();
  const dedupeKey = `${task.id}:${triggerIso}`;
  const ts = nowIso();
  const reminderId = crypto.randomUUID();

  await dbRun(
    `INSERT INTO reminders (id, user_id, task_id, trigger_at, offset_minutes, channel, status, snooze_count, dedupe_key, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'all', 'scheduled', 0, ?, ?, ?)
     ON CONFLICT(dedupe_key) DO UPDATE SET
       status = 'scheduled',
       offset_minutes = excluded.offset_minutes,
       updated_at = excluded.updated_at`,
    reminderId,
    userId,
    task.id,
    triggerIso,
    offsetMinutes,
    dedupeKey,
    ts,
    ts,
  );

  const row = (await dbGet<Record<string, unknown>>(
    "SELECT * FROM reminders WHERE dedupe_key = ?",
    dedupeKey,
  ))!;
  return mapReminder(row);
}

export async function listTasks(
  userId: string,
  options?: {
    filter?: "all" | "today" | "tomorrow" | "week" | "completed" | "pending" | "overdue";
    category?: string;
    priority?: string;
    search?: string;
    fromDate?: string;
    toDate?: string;
    timezone?: string;
  },
): Promise<TaskRecord[]> {
  const tz = options?.timezone || "UTC";
  const today = getTodayDateString(tz);
  const tomorrow = addDaysToDateString(today, 1);
  const weekEnd = addDaysToDateString(today, 7);

  const [rows, rulesRows] = await Promise.all([
    dbAll<Record<string, unknown>>(
      `SELECT t.*,
              (SELECT r.offset_minutes FROM reminders r WHERE r.task_id = t.id AND r.status IN ('scheduled', 'snoozed') ORDER BY r.trigger_at ASC LIMIT 1) as reminder_offset
       FROM tasks t
       WHERE t.user_id = ?
       ORDER BY t.scheduled_date ASC, COALESCE(t.start_time, '23:59') ASC, t.created_at DESC`,
      userId,
    ),
    dbAll<Record<string, unknown>>(
      "SELECT * FROM recurring_rules WHERE user_id = ?",
      userId,
    ),
  ]);
  const ruleMap = new Map(rulesRows.map((r) => [String(r.id), mapRecurringRule(r)]));

  return rows
    .map((r) => {
      const task = mapTask(r);
      task.reminderOffsetMinutes =
        r.reminder_offset !== null && r.reminder_offset !== undefined
          ? Number(r.reminder_offset)
          : null;
      if (task.recurringRuleId) {
        task.recurringRule = ruleMap.get(task.recurringRuleId) ?? null;
      }
      return task;
    })
    .filter((task) => {
      if (options?.category && options.category !== "all" && task.categoryName !== options.category) {
        return false;
      }
      if (options?.priority && options.priority !== "all") {
        if (options.priority === "medium" || options.priority === "normal") {
          if (task.priority !== "medium" && task.priority !== "normal") return false;
        } else if (task.priority !== options.priority) {
          return false;
        }
      }
      if (options?.fromDate && task.scheduledDate < options.fromDate) return false;
      if (options?.toDate && task.scheduledDate > options.toDate) return false;
      if (options?.search) {
        const q = options.search.toLowerCase();
        const hay = `${task.title} ${task.description} ${task.categoryName} ${task.scheduledDate}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      switch (options?.filter) {
        case "today":
          return task.scheduledDate === today;
        case "tomorrow":
          return task.scheduledDate === tomorrow;
        case "week":
          return task.scheduledDate >= today && task.scheduledDate <= weekEnd;
        case "completed":
          return task.status === "completed";
        case "pending":
          return task.status === "pending";
        case "overdue":
          return isTaskOverdue(task.scheduledDate, task.startTime, task.status, tz);
        default:
          return true;
      }
    });
}

export async function getTaskById(userId: string, taskId: string): Promise<TaskRecord | null> {
  const row = await dbGet<Record<string, unknown>>(
    `SELECT t.*,
            (SELECT r.offset_minutes FROM reminders r WHERE r.task_id = t.id AND r.status IN ('scheduled', 'snoozed') ORDER BY r.trigger_at ASC LIMIT 1) as reminder_offset
     FROM tasks t WHERE t.id = ? AND t.user_id = ?`,
    taskId,
    userId,
  );
  if (!row) return null;
  const task = mapTask(row);
  task.reminderOffsetMinutes =
    row.reminder_offset !== null && row.reminder_offset !== undefined
      ? Number(row.reminder_offset)
      : null;
  if (task.recurringRuleId) {
    const ruleRow = await dbGet<Record<string, unknown>>(
      "SELECT * FROM recurring_rules WHERE id = ? AND user_id = ?",
      task.recurringRuleId,
      userId,
    );
    if (ruleRow) task.recurringRule = mapRecurringRule(ruleRow);
  }
  return task;
}

export async function recordTaskHistory(
  userId: string,
  taskId: string,
  entry: {
    action: TaskHistoryRecord["action"];
    previousDate?: string | null;
    previousStartTime?: string | null;
    newDate?: string | null;
    newStartTime?: string | null;
    details?: string;
  },
): Promise<void> {
  await dbRun(
    `INSERT INTO task_history (id, user_id, task_id, action, previous_date, previous_start_time, new_date, new_start_time, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    crypto.randomUUID(),
    userId,
    taskId,
    entry.action,
    entry.previousDate ?? null,
    entry.previousStartTime ?? null,
    entry.newDate ?? null,
    entry.newStartTime ?? null,
    entry.details || "",
    nowIso(),
  );
}

export async function listTaskHistory(
  userId: string,
  taskId: string,
): Promise<TaskHistoryRecord[]> {
  const rows = await dbAll<Record<string, unknown>>(
    `SELECT * FROM task_history WHERE user_id = ? AND task_id = ? ORDER BY created_at DESC LIMIT 50`,
    userId,
    taskId,
  );
  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    taskId: String(r.task_id),
    action: r.action as TaskHistoryRecord["action"],
    previousDate: r.previous_date ? String(r.previous_date) : null,
    previousStartTime: r.previous_start_time ? String(r.previous_start_time) : null,
    newDate: r.new_date ? String(r.new_date) : null,
    newStartTime: r.new_start_time ? String(r.new_start_time) : null,
    details: String(r.details ?? ""),
    createdAt: String(r.created_at),
  }));
}

export class TaskVerificationError extends Error {
  verificationMethod: TaskVerificationMethod;
  constructor(message: string, verificationMethod: TaskVerificationMethod) {
    super(message);
    this.name = "TaskVerificationError";
    this.verificationMethod = verificationMethod;
  }
}

export async function createTaskWithRecurrence(
  userId: string,
  input: {
    title: string;
    description?: string;
    notes?: string;
    scheduledDate: string;
    startTime?: string | null;
    endTime?: string | null;
    timezone?: string;
    priority: TaskPriority;
    categoryName: string;
    reminderOffsetMinutes?: number | null;
    isBreak?: boolean;
    difficulty?: TaskDifficulty;
    verificationMethod?: TaskVerificationMethod;
    verificationNote?: string;
    activityType?: DigitalActivityType | null;
    targetDurationMinutes?: number | null;
    attachmentName?: string | null;
    attachmentUrl?: string | null;
    attachmentSize?: number | null;
    attachmentType?: string | null;
    recurrence?: RecurrenceSpec | null;
  },
): Promise<TaskRecord[]> {
  const ts = nowIso();
  const tz = input.timezone || "UTC";

  const catRow = await dbGet<{ id: string }>(
    "SELECT id FROM categories WHERE user_id = ? AND lower(name) = lower(?)",
    userId,
    input.categoryName,
  );

  let ruleId: string | null = null;
  let dates = [input.scheduledDate];

  if (input.recurrence) {
    ruleId = crypto.randomUUID();
    await dbRun(
      `INSERT INTO recurring_rules (id, user_id, frequency, interval_value, days_of_week, day_of_month, month_of_year, end_date, count_limit, exceptions_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`,
      ruleId,
      userId,
      input.recurrence.frequency,
      input.recurrence.intervalValue || 1,
      JSON.stringify(input.recurrence.daysOfWeek || []),
      input.recurrence.dayOfMonth ?? null,
      input.recurrence.monthOfYear ?? null,
      input.recurrence.endDate ?? null,
      input.recurrence.countLimit ?? null,
      ts,
      ts,
    );
    dates = Array.from(new Set(generateOccurrenceDates(input.scheduledDate, input.recurrence, 60, 30)));
    if (dates.length === 0) dates = [input.scheduledDate];
  }

  const created: TaskRecord[] = [];
  let rootTaskId: string | null = null;

  for (let i = 0; i < dates.length; i += 1) {
    // Prevent duplicate recurring occurrence on the same date & rule
    if (ruleId) {
      const dup = await dbGet(
        "SELECT id FROM tasks WHERE user_id = ? AND recurring_rule_id = ? AND scheduled_date = ?",
        userId,
        ruleId,
        dates[i],
      );
      if (dup) continue;
    }

    const id = crypto.randomUUID();
    if (i === 0) rootTaskId = id;
    await dbRun(
      `INSERT INTO tasks (
        id, user_id, category_id, category_name, recurring_rule_id, parent_task_id,
        title, description, notes, scheduled_date, start_time, end_time, timezone,
        priority, status, attachment_name, attachment_url, attachment_size, attachment_type,
        is_break, difficulty, verification_method, verification_note, activity_type, target_duration_minutes,
        sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      id,
      userId,
      catRow?.id ?? null,
      sanitizeText(input.categoryName, 50),
      ruleId,
      i === 0 ? null : rootTaskId,
      sanitizeText(input.title, 180),
      sanitizeText(input.description || "", 2000),
      sanitizeText(input.notes || "", 4000),
      dates[i],
      input.startTime ?? null,
      input.endTime ?? null,
      tz,
      input.priority,
      input.attachmentName ?? null,
      input.attachmentUrl ?? null,
      input.attachmentSize ?? null,
      input.attachmentType ?? null,
      dbBool(Boolean(input.isBreak)),
      input.difficulty || "easy",
      input.verificationMethod || "manual",
      sanitizeText(input.verificationNote || "", 1000),
      input.activityType ?? null,
      input.targetDurationMinutes ?? null,
      ts,
      ts,
    );
    const task = (await getTaskById(userId, id))!;
    await recordTaskHistory(userId, id, {
      action: "created",
      newDate: task.scheduledDate,
      newStartTime: task.startTime,
      details: ruleId ? "Created recurring task occurrence" : "Created task",
    });
    // Schedule reminders for upcoming/first occurrences
    if (input.reminderOffsetMinutes !== null && input.reminderOffsetMinutes !== undefined) {
      await syncTaskReminder(userId, task, input.reminderOffsetMinutes);
    }
    created.push((await getTaskById(userId, id))!);
  }

  await recordProductivitySnapshot(userId, input.scheduledDate, tz);
  return created;
}

export async function updateTaskById(
  userId: string,
  taskId: string,
  patch: {
    title?: string;
    description?: string;
    notes?: string;
    scheduledDate?: string;
    startTime?: string | null;
    endTime?: string | null;
    timezone?: string;
    priority?: TaskPriority;
    categoryName?: string;
    status?: TaskStatus;
    isBreak?: boolean;
    difficulty?: TaskDifficulty;
    verificationMethod?: TaskVerificationMethod;
    verificationStatus?: TaskVerificationStatus;
    verificationNote?: string;
    confirmCompletion?: boolean;
    activityType?: DigitalActivityType | null;
    targetDurationMinutes?: number | null;
    reminderOffsetMinutes?: number | null;
    attachmentName?: string | null;
    attachmentUrl?: string | null;
    attachmentSize?: number | null;
    attachmentType?: string | null;
    editScope?: RecurrenceEditScope;
  },
): Promise<TaskRecord | null> {
  const existing = await getTaskById(userId, taskId);
  if (!existing) return null;

  const ts = nowIso();
  const scope: RecurrenceEditScope = patch.editScope || "this_only";

  const applyUpdate = async (target: TaskRecord, overrideDate?: string): Promise<TaskRecord> => {
    const nextStatus = patch.status ?? target.status;

    // Prevent duplicate completion if already completed and no other field is being changed
    let verificationStatus: TaskVerificationStatus =
      patch.verificationStatus ?? target.verificationStatus;
    let verificationNote =
      patch.verificationNote !== undefined
        ? sanitizeText(patch.verificationNote, 1000)
        : target.verificationNote;
    let verifiedAt = target.verifiedAt;
    let verificationReason = "";

    if (nextStatus === "completed" && target.status !== "completed") {
      const verdict = evaluateTaskCompletionVerification(target, {
        confirmCompletion: patch.confirmCompletion,
        verificationNote: patch.verificationNote ?? patch.notes,
        attachmentUrl:
          patch.attachmentUrl !== undefined ? patch.attachmentUrl : target.attachmentUrl,
      });
      if (!verdict.eligible) {
        throw new TaskVerificationError(
          verdict.error || "Task verification required before completing.",
          target.verificationMethod,
        );
      }
      verificationStatus = "verified";
      verifiedAt = target.verifiedAt || ts;
      verificationReason = verdict.reason;
      if (!verificationNote && verdict.reason) {
        verificationNote = verdict.reason;
      }
    }

    const completedAt =
      nextStatus === "completed"
        ? target.completedAt || ts
        : nextStatus === "pending"
          ? null
          : target.completedAt;
    const skippedAt =
      nextStatus === "skipped"
        ? target.skippedAt || ts
        : nextStatus === "pending"
          ? null
          : target.skippedAt;

    let catId = target.categoryId;
    const nextCatName = patch.categoryName ? sanitizeText(patch.categoryName, 50) : target.categoryName;
    if (patch.categoryName) {
      const catRow = await dbGet<{ id: string }>(
        "SELECT id FROM categories WHERE user_id = ? AND lower(name) = lower(?)",
        userId,
        nextCatName,
      );
      catId = catRow?.id ?? null;
    }

    const nextDate = overrideDate ?? patch.scheduledDate ?? target.scheduledDate;
    const nextStartTime = patch.startTime !== undefined ? patch.startTime : target.startTime;
    const nextEndTime = patch.endTime !== undefined ? patch.endTime : target.endTime;

    const nextDifficulty = patch.difficulty ?? target.difficulty;
    const nextVerificationMethod = patch.verificationMethod ?? target.verificationMethod;

    await dbRun(
      `UPDATE tasks SET
        category_id = ?, category_name = ?, title = ?, description = ?, notes = ?,
        scheduled_date = ?, start_time = ?, end_time = ?, timezone = ?, priority = ?,
        status = ?, completed_at = ?, skipped_at = ?, is_break = ?,
        difficulty = ?, verification_method = ?, verification_status = ?, verification_note = ?, verified_at = ?,
        activity_type = ?, target_duration_minutes = ?,
        attachment_name = ?, attachment_url = ?, attachment_size = ?, attachment_type = ?,
        recurring_rule_id = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      catId,
      nextCatName,
      patch.title !== undefined ? sanitizeText(patch.title, 180) : target.title,
      patch.description !== undefined ? sanitizeText(patch.description, 2000) : target.description,
      patch.notes !== undefined ? sanitizeText(patch.notes, 4000) : target.notes,
      nextDate,
      nextStartTime,
      nextEndTime,
      patch.timezone ?? target.timezone,
      patch.priority ?? target.priority,
      nextStatus,
      completedAt,
      skippedAt,
      dbBool(patch.isBreak !== undefined ? Boolean(patch.isBreak) : Boolean(target.isBreak)),
      nextDifficulty,
      nextVerificationMethod,
      verificationStatus,
      verificationNote,
      verifiedAt,
      patch.activityType !== undefined ? patch.activityType : target.activityType,
      patch.targetDurationMinutes !== undefined
        ? patch.targetDurationMinutes
        : target.targetDurationMinutes,
      patch.attachmentName !== undefined ? patch.attachmentName : target.attachmentName,
      patch.attachmentUrl !== undefined ? patch.attachmentUrl : target.attachmentUrl,
      patch.attachmentSize !== undefined ? patch.attachmentSize : target.attachmentSize,
      patch.attachmentType !== undefined ? patch.attachmentType : target.attachmentType,
      scope === "this_only" && existing.recurringRuleId && patch.scheduledDate
        ? null
        : target.recurringRuleId,
      ts,
      target.id,
      userId,
    );

    if (nextStatus === "completed" && target.status !== "completed" && !target.rewardClaimed) {
      const rewardGems = getGemsForDifficulty(nextDifficulty);
      const awardRes = await awardGemsIdempotent(userId, {
        delta: rewardGems,
        txType: "task_reward",
        sourceId: target.id,
        dedupeKey: `task_reward:${target.id}`,
        description: `Completed ${nextDifficulty} task "${patch.title !== undefined ? sanitizeText(patch.title, 120) : target.title}" (+${rewardGems} Gem${rewardGems === 1 ? "" : "s"})`,
      });
      if (awardRes.awarded) {
        await dbRun(
          "UPDATE tasks SET reward_claimed = TRUE WHERE id = ? AND user_id = ?",
          target.id,
          userId,
        );
      }
    }

    const refreshed = (await getTaskById(userId, target.id))!;
    let nextOffset =
      patch.reminderOffsetMinutes !== undefined
        ? patch.reminderOffsetMinutes
        : target.reminderOffsetMinutes;

    // When undoing completion/skip, restore the task's most recent reminder offset if present
    if (
      nextStatus === "pending" &&
      target.status !== "pending" &&
      (nextOffset === null || nextOffset === undefined)
    ) {
      const prevRem = await dbGet<{ offset_minutes: number }>(
        "SELECT offset_minutes FROM reminders WHERE user_id = ? AND task_id = ? ORDER BY updated_at DESC LIMIT 1",
        userId,
        target.id,
      );
      if (prevRem) nextOffset = Number(prevRem.offset_minutes);
    }

    if (nextStatus !== "pending") {
      await syncTaskReminder(userId, refreshed, null);
    } else if (
      patch.scheduledDate !== undefined ||
      patch.startTime !== undefined ||
      patch.reminderOffsetMinutes !== undefined ||
      patch.status !== undefined
    ) {
      await syncTaskReminder(userId, refreshed, nextOffset ?? null);
    }

    await recordProductivitySnapshot(userId, refreshed.scheduledDate, refreshed.timezone);
    const scheduleChanged =
      nextDate !== target.scheduledDate || nextStartTime !== target.startTime;
    const statusChanged = nextStatus !== target.status;

    if (statusChanged) {
      await recordTaskHistory(userId, target.id, {
        action:
          nextStatus === "completed"
            ? "completed"
            : nextStatus === "skipped"
              ? "skipped"
              : "reopened",
        previousDate: target.scheduledDate,
        previousStartTime: target.startTime,
        newDate: nextDate,
        newStartTime: nextStartTime,
        details:
          nextStatus === "completed" && verificationReason
            ? `Completed (${verificationReason})`
            : `Status changed from ${target.status} to ${nextStatus}`,
      });
    } else if (scheduleChanged) {
      await recordTaskHistory(userId, target.id, {
        action: "rescheduled",
        previousDate: target.scheduledDate,
        previousStartTime: target.startTime,
        newDate: nextDate,
        newStartTime: nextStartTime,
        details: `Rescheduled from ${target.scheduledDate} ${target.startTime || ""} to ${nextDate} ${nextStartTime || ""}`.trim(),
      });
    } else {
      await recordTaskHistory(userId, target.id, {
        action: "edited",
        previousDate: target.scheduledDate,
        previousStartTime: target.startTime,
        newDate: nextDate,
        newStartTime: nextStartTime,
        details: "Updated task details",
      });
    }

    return (await getTaskById(userId, target.id))!;
  };

  if (existing.recurringRuleId && scope !== "this_only") {
    const query =
      scope === "entire_series"
        ? "SELECT * FROM tasks WHERE user_id = ? AND recurring_rule_id = ?"
        : "SELECT * FROM tasks WHERE user_id = ? AND recurring_rule_id = ? AND scheduled_date >= ?";
    const siblingRows =
      scope === "entire_series"
        ? await dbAll<Record<string, unknown>>(query, userId, existing.recurringRuleId)
        : await dbAll<Record<string, unknown>>(
            query,
            userId,
            existing.recurringRuleId,
            existing.scheduledDate,
          );

    for (const row of siblingRows) {
      const sibling = mapTask(row);
      // Preserve individual dates when editing series metadata/times
      await applyUpdate(
        sibling,
        sibling.id === existing.id ? patch.scheduledDate : sibling.scheduledDate,
      );
    }
    return getTaskById(userId, taskId);
  }

  return applyUpdate(existing);
}

export async function deleteTaskById(
  userId: string,
  taskId: string,
  scope: RecurrenceEditScope = "this_only",
): Promise<boolean> {
  const existing = await getTaskById(userId, taskId);
  if (!existing) return false;

  if (existing.recurringRuleId && scope === "entire_series") {
    await dbRun(
      "DELETE FROM tasks WHERE user_id = ? AND recurring_rule_id = ?",
      userId,
      existing.recurringRuleId,
    );
    await dbRun(
      "DELETE FROM recurring_rules WHERE id = ? AND user_id = ?",
      existing.recurringRuleId,
      userId,
    );
  } else if (existing.recurringRuleId && scope === "this_and_future") {
    await dbRun(
      "DELETE FROM tasks WHERE user_id = ? AND recurring_rule_id = ? AND scheduled_date >= ?",
      userId,
      existing.recurringRuleId,
      existing.scheduledDate,
    );
  } else {
    await dbRun("DELETE FROM tasks WHERE id = ? AND user_id = ?", taskId, userId);
  }

  await recordProductivitySnapshot(userId, existing.scheduledDate, existing.timezone);
  return true;
}

export async function recordProductivitySnapshot(
  userId: string,
  dateStr: string,
  timezone = "UTC",
): Promise<void> {
  const rows = await dbAll<{ status: string; start_time: string | null }>(
    "SELECT status, start_time FROM tasks WHERE user_id = ? AND scheduled_date = ?",
    userId,
    dateStr,
  );

  const total = rows.length;
  const completed = rows.filter((r) => r.status === "completed").length;
  const overdue = rows.filter((r) =>
    isTaskOverdue(dateStr, r.start_time, r.status, timezone),
  ).length;

  await dbRun(
    `INSERT INTO productivity_records (id, user_id, record_date, tasks_total, tasks_completed, tasks_overdue, focus_minutes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)
     ON CONFLICT(user_id, record_date) DO UPDATE SET
       tasks_total = excluded.tasks_total,
       tasks_completed = excluded.tasks_completed,
       tasks_overdue = excluded.tasks_overdue,
       updated_at = excluded.updated_at`,
    crypto.randomUUID(),
    userId,
    dateStr,
    total,
    completed,
    overdue,
    nowIso(),
  );
}

export async function listDueReminders(
  now = new Date(),
  userId?: string,
): Promise<Array<{ reminder: ReminderRecord; task: TaskRecord }>> {
  const cutoff = now.toISOString();
  const rows = userId
    ? await dbAll<Record<string, unknown>>(
        `SELECT r.*, t.title as t_title, t.scheduled_date as t_date, t.start_time as t_start,
                t.end_time as t_end, t.timezone as t_tz, t.priority as t_priority,
                t.status as t_status, t.category_name as t_cat, t.description as t_desc
         FROM reminders r
         JOIN tasks t ON t.id = r.task_id
         WHERE r.user_id = ? AND r.status IN ('scheduled', 'snoozed') AND r.trigger_at <= ? AND t.status = 'pending'
         ORDER BY r.trigger_at ASC`,
        userId,
        cutoff,
      )
    : await dbAll<Record<string, unknown>>(
        `SELECT r.*, t.title as t_title, t.scheduled_date as t_date, t.start_time as t_start,
                t.end_time as t_end, t.timezone as t_tz, t.priority as t_priority,
                t.status as t_status, t.category_name as t_cat, t.description as t_desc
         FROM reminders r
         JOIN tasks t ON t.id = r.task_id
         WHERE r.status IN ('scheduled', 'snoozed') AND r.trigger_at <= ? AND t.status = 'pending'
         ORDER BY r.trigger_at ASC`,
        cutoff,
      );

  return rows.map((row) => ({
    reminder: mapReminder(row),
    task: {
      id: String(row.task_id),
      userId: String(row.user_id),
      categoryId: null,
      categoryName: String(row.t_cat || "Personal"),
      recurringRuleId: null,
      parentTaskId: null,
      title: String(row.t_title),
      description: String(row.t_desc ?? ""),
      notes: "",
      scheduledDate: String(row.t_date),
      startTime: row.t_start ? String(row.t_start) : null,
      endTime: row.t_end ? String(row.t_end) : null,
      timezone: String(row.t_tz || "UTC"),
      priority: row.t_priority as TaskPriority,
      status: row.t_status as TaskStatus,
      completedAt: null,
      skippedAt: null,
      attachmentName: null,
      attachmentUrl: null,
      attachmentSize: null,
      attachmentType: null,
      googleEventId: null,
      isBreak: false,
      difficulty: "easy",
      verificationMethod: "manual",
      verificationStatus: "unverified",
      verificationNote: "",
      verifiedAt: null,
      rewardClaimed: false,
      activityType: null,
      targetDurationMinutes: null,
      trackedSeconds: 0,
      sortOrder: 0,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    },
  }));
}

export async function markReminderDelivered(
  reminderId: string,
  userId: string,
  task: TaskRecord,
): Promise<NotificationRecord | null> {
  return withDbTransaction(async (tx) => {
    const ts = nowIso();
    const result = await tx.run(
      `UPDATE reminders SET status = 'sent', sent_at = ?, updated_at = ?
       WHERE id = ? AND user_id = ? AND status IN ('scheduled', 'snoozed')`,
      ts,
      ts,
      reminderId,
      userId,
    );

    if (result.changes === 0) return null; // atomic deduplication guard

    const existing = await tx.get<Record<string, unknown>>(
      "SELECT * FROM notifications WHERE reminder_id = ?",
      reminderId,
    );
    if (existing) return mapNotification(existing);

    const notifId = crypto.randomUUID();
    const timeLabel = task.startTime ? ` at ${task.startTime}` : "";
    const title = `Reminder: ${task.title}`;
    const body = `Scheduled for ${task.scheduledDate}${timeLabel} (${task.categoryName})`;

    await tx.run(
      `INSERT INTO notifications (id, user_id, reminder_id, task_id, title, body, kind, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'reminder', FALSE, ?)`,
      notifId,
      userId,
      reminderId,
      task.id,
      title,
      body,
      ts,
    );

    return mapNotification(
      (await tx.get<Record<string, unknown>>(
        "SELECT * FROM notifications WHERE id = ?",
        notifId,
      ))!,
    );
  });
}

export async function listNotifications(
  userId: string,
  limit = 60,
): Promise<NotificationRecord[]> {
  const rows = await dbAll<Record<string, unknown>>(
    `SELECT n.*, t.title as t_title, t.scheduled_date as t_date, t.start_time as t_start,
            t.status as t_status, t.priority as t_priority, t.category_name as t_cat
     FROM notifications n
     LEFT JOIN tasks t ON t.id = n.task_id
     WHERE n.user_id = ?
     ORDER BY n.created_at DESC
     LIMIT ?`,
    userId,
    limit,
  );

  return rows.map((r) => {
    const n = mapNotification(r);
    if (r.t_title) {
      n.task = {
        id: String(r.task_id),
        title: String(r.t_title),
        scheduledDate: String(r.t_date),
        startTime: r.t_start ? String(r.t_start) : null,
        status: r.t_status as TaskStatus,
        priority: r.t_priority as TaskPriority,
        categoryName: String(r.t_cat),
      };
    }
    return n;
  });
}

export async function markNotificationRead(
  userId: string,
  notificationId: string,
): Promise<boolean> {
  const res = await dbRun(
    "UPDATE notifications SET is_read = TRUE, read_at = ? WHERE id = ? AND user_id = ?",
    nowIso(),
    notificationId,
    userId,
  );
  return res.changes > 0;
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  await dbRun(
    "UPDATE notifications SET is_read = TRUE, read_at = ? WHERE user_id = ? AND is_read = FALSE",
    nowIso(),
    userId,
  );
}

export async function applyReminderAction(
  userId: string,
  taskId: string,
  action:
    | "complete"
    | "snooze_5"
    | "snooze_15"
    | "snooze_30"
    | "tomorrow"
    | "reschedule"
    | "skip",
  options?: {
    notificationId?: string;
    scheduledDate?: string;
    startTime?: string | null;
    endTime?: string | null;
  },
): Promise<{ task: TaskRecord | null; nextTriggerAt: string | null }> {
  const task = await getTaskById(userId, taskId);
  if (!task) return { task: null, nextTriggerAt: null };

  const ts = nowIso();
  if (options?.notificationId) {
    await dbRun(
      "UPDATE notifications SET is_read = TRUE, read_at = ?, action_taken = ? WHERE id = ? AND user_id = ?",
      ts,
      action,
      options.notificationId,
      userId,
    );
  }

  if (action === "complete") {
    const updated = await updateTaskById(userId, taskId, { status: "completed" });
    return { task: updated, nextTriggerAt: null };
  }

  if (action === "skip") {
    const updated = await updateTaskById(userId, taskId, { status: "skipped" });
    return { task: updated, nextTriggerAt: null };
  }

  if (action === "tomorrow") {
    const nextDate = addDaysToDateString(getTodayDateString(task.timezone), 1);
    const updated = await updateTaskById(userId, taskId, {
      scheduledDate: nextDate,
      status: "pending",
      reminderOffsetMinutes: task.reminderOffsetMinutes ?? 10,
    });
    return { task: updated, nextTriggerAt: null };
  }

  if (action === "reschedule" && options?.scheduledDate) {
    const updated = await updateTaskById(userId, taskId, {
      scheduledDate: options.scheduledDate,
      startTime: options.startTime !== undefined ? options.startTime : task.startTime,
      endTime: options.endTime !== undefined ? options.endTime : task.endTime,
      status: "pending",
      reminderOffsetMinutes: task.reminderOffsetMinutes ?? 10,
    });
    return { task: updated, nextTriggerAt: null };
  }

  const snoozeMinutes =
    action === "snooze_5" ? 5 : action === "snooze_15" ? 15 : 30;
  const triggerAt = new Date(Date.now() + snoozeMinutes * 60_000).toISOString();

  // Cancel previous pending/snoozed reminders for this task to prevent duplicates
  await dbRun(
    `UPDATE reminders SET status = 'cancelled', updated_at = ?
     WHERE user_id = ? AND task_id = ? AND status IN ('scheduled', 'snoozed')`,
    ts,
    userId,
    taskId,
  );

  const dedupeKey = `${taskId}:snooze:${triggerAt}`;
  await dbRun(
    `INSERT INTO reminders (id, user_id, task_id, trigger_at, offset_minutes, channel, status, snooze_count, dedupe_key, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, 'all', 'snoozed', 1, ?, ?, ?)`,
    crypto.randomUUID(),
    userId,
    taskId,
    triggerAt,
    dedupeKey,
    ts,
    ts,
  );

  await recordTaskHistory(userId, taskId, {
    action: "snoozed",
    previousDate: task.scheduledDate,
    previousStartTime: task.startTime,
    newDate: task.scheduledDate,
    newStartTime: task.startTime,
    details: `Snoozed reminder by ${snoozeMinutes} minutes`,
  });

  return { task: await getTaskById(userId, taskId), nextTriggerAt: triggerAt };
}

export async function listRoutines(userId: string): Promise<DailyRoutineRecord[]> {
  const rows = await dbAll<Record<string, unknown>>(
    "SELECT * FROM daily_routines WHERE user_id = ? ORDER BY period ASC, time_slot ASC, sort_order ASC",
    userId,
  );
  return rows.map(mapRoutine);
}

export async function createRoutine(
  userId: string,
  input: {
    period: "morning" | "afternoon" | "evening";
    title: string;
    timeSlot: string;
    durationMinutes: number;
    isActive?: boolean;
    sortOrder?: number;
  },
): Promise<DailyRoutineRecord> {
  const id = crypto.randomUUID();
  const ts = nowIso();
  await dbRun(
    `INSERT INTO daily_routines (id, user_id, period, title, time_slot, duration_minutes, is_active, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    userId,
    input.period,
    sanitizeText(input.title, 140),
    input.timeSlot,
    input.durationMinutes,
    dbBool(input.isActive !== false),
    input.sortOrder ?? 0,
    ts,
    ts,
  );
  return mapRoutine(
    (await dbGet<Record<string, unknown>>(
      "SELECT * FROM daily_routines WHERE id = ?",
      id,
    ))!,
  );
}

export async function toggleRoutineCompletedToday(
  userId: string,
  routineId: string,
  todayDate: string,
): Promise<DailyRoutineRecord | null> {
  const row = await dbGet<Record<string, unknown>>(
    "SELECT * FROM daily_routines WHERE id = ? AND user_id = ?",
    routineId,
    userId,
  );
  if (!row) return null;
  const current = mapRoutine(row);
  const nextDate = current.lastCompletedDate === todayDate ? null : todayDate;
  await dbRun(
    "UPDATE daily_routines SET last_completed_date = ?, updated_at = ? WHERE id = ? AND user_id = ?",
    nextDate,
    nowIso(),
    routineId,
    userId,
  );
  return mapRoutine(
    (await dbGet<Record<string, unknown>>(
      "SELECT * FROM daily_routines WHERE id = ?",
      routineId,
    ))!,
  );
}

export async function deleteRoutine(userId: string, routineId: string): Promise<boolean> {
  const res = await dbRun(
    "DELETE FROM daily_routines WHERE id = ? AND user_id = ?",
    routineId,
    userId,
  );
  return res.changes > 0;
}

export async function listNotes(userId: string, search?: string): Promise<DailyNoteRecord[]> {
  const q = search?.trim().toLowerCase();
  if (!q) {
    const rows = await dbAll<Record<string, unknown>>(
      "SELECT * FROM daily_notes WHERE user_id = ? ORDER BY is_pinned DESC, note_date DESC, updated_at DESC LIMIT 250",
      userId,
    );
    return rows.map(mapNote);
  }
  const escaped = q.replace(/[\\%_]/g, "\\$&");
  const pattern = `%${escaped}%`;
  const rows = await dbAll<Record<string, unknown>>(
    `SELECT * FROM daily_notes
     WHERE user_id = ?
       AND (LOWER(title) LIKE ? ESCAPE '\\' OR LOWER(content) LIKE ? ESCAPE '\\' OR note_date LIKE ? ESCAPE '\\')
     ORDER BY is_pinned DESC, note_date DESC, updated_at DESC
     LIMIT 250`,
    userId,
    pattern,
    pattern,
    pattern,
  );
  return rows.map(mapNote);
}

export async function createNote(
  userId: string,
  input: { noteDate: string; title: string; content: string; mood?: string; isPinned?: boolean },
): Promise<DailyNoteRecord> {
  const id = crypto.randomUUID();
  const ts = nowIso();
  await dbRun(
    `INSERT INTO daily_notes (id, user_id, note_date, title, content, mood, is_pinned, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    userId,
    input.noteDate,
    sanitizeText(input.title, 140),
    sanitizeText(input.content, 8000),
    input.mood || "calm",
    dbBool(Boolean(input.isPinned)),
    ts,
    ts,
  );
  return mapNote(
    (await dbGet<Record<string, unknown>>(
      "SELECT * FROM daily_notes WHERE id = ?",
      id,
    ))!,
  );
}

export async function updateNote(
  userId: string,
  noteId: string,
  patch: Partial<{ title: string; content: string; mood: string; isPinned: boolean; noteDate: string }>,
): Promise<DailyNoteRecord | null> {
  const row = await dbGet<Record<string, unknown>>(
    "SELECT * FROM daily_notes WHERE id = ? AND user_id = ?",
    noteId,
    userId,
  );
  if (!row) return null;
  const current = mapNote(row);
  await dbRun(
    `UPDATE daily_notes SET title = ?, content = ?, mood = ?, is_pinned = ?, note_date = ?, updated_at = ?
     WHERE id = ? AND user_id = ?`,
    patch.title !== undefined ? sanitizeText(patch.title, 140) : current.title,
    patch.content !== undefined ? sanitizeText(patch.content, 8000) : current.content,
    patch.mood !== undefined ? patch.mood : current.mood,
    dbBool(patch.isPinned !== undefined ? Boolean(patch.isPinned) : Boolean(current.isPinned)),
    patch.noteDate ?? current.noteDate,
    nowIso(),
    noteId,
    userId,
  );
  return mapNote(
    (await dbGet<Record<string, unknown>>(
      "SELECT * FROM daily_notes WHERE id = ?",
      noteId,
    ))!,
  );
}

export async function deleteNote(userId: string, noteId: string): Promise<boolean> {
  const res = await dbRun(
    "DELETE FROM daily_notes WHERE id = ? AND user_id = ?",
    noteId,
    userId,
  );
  return res.changes > 0;
}

export async function getProductivityInsights(userId: string, timezone = "UTC") {
  const [tasks, records] = await Promise.all([
    listTasks(userId, { timezone }),
    listProductivityRecords(userId),
  ]);
  const today = getTodayDateString(timezone);
  const weekStart = addDaysToDateString(today, -6);

  let completedToday = 0;
  let pendingTotal = 0;
  let overdueTotal = 0;
  let weekTotal = 0;
  let weekCompleted = 0;
  const byCategory: Record<string, { total: number; completed: number }> = {};
  const byDate = new Map<string, { total: number; completed: number }>();

  for (const t of tasks) {
    if (t.scheduledDate === today && t.status === "completed") completedToday += 1;
    if (t.status === "pending") pendingTotal += 1;
    if (isTaskOverdue(t.scheduledDate, t.startTime, t.status, timezone)) overdueTotal += 1;
    if (t.scheduledDate >= weekStart && t.scheduledDate <= today) {
      weekTotal += 1;
      if (t.status === "completed") weekCompleted += 1;
    }

    const catBucket = byCategory[t.categoryName] ?? (byCategory[t.categoryName] = { total: 0, completed: 0 });
    catBucket.total += 1;
    if (t.status === "completed") catBucket.completed += 1;

    const dateBucket = byDate.get(t.scheduledDate);
    if (dateBucket) {
      dateBucket.total += 1;
      if (t.status === "completed") dateBucket.completed += 1;
    } else {
      byDate.set(t.scheduledDate, {
        total: 1,
        completed: t.status === "completed" ? 1 : 0,
      });
    }
  }

  const todayStats = byDate.get(today) ?? { total: 0, completed: 0 };
  const last7Days: Array<{
    date: string;
    label: string;
    total: number;
    completed: number;
    rate: number;
  }> = [];

  for (let i = 6; i >= 0; i -= 1) {
    const d = addDaysToDateString(today, -i);
    const dayBucket = byDate.get(d);
    const total = dayBucket?.total ?? 0;
    const done = dayBucket?.completed ?? 0;
    const label = new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      timeZone: "UTC",
    }).format(new Date(d + "T12:00:00Z"));
    last7Days.push({
      date: d,
      label,
      total,
      completed: done,
      rate: total > 0 ? Math.round((done / total) * 100) : 0,
    });
  }

  const weeklyCompletionRate =
    weekTotal > 0 ? Math.round((weekCompleted / weekTotal) * 100) : 0;

  const mostProductiveDay = [...last7Days].sort((a, b) => b.completed - a.completed)[0] || null;

  return {
    todayTotal: todayStats.total,
    completedToday,
    pendingTotal,
    overdueTotal,
    weeklyCompletionRate,
    mostProductiveDay,
    last7Days,
    byCategory,
    records,
  };
}

async function listProductivityRecords(userId: string): Promise<ProductivityRecord[]> {
  const rows = await dbAll<Record<string, unknown>>(
    "SELECT * FROM productivity_records WHERE user_id = ? ORDER BY record_date DESC LIMIT 30",
    userId,
  );
  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    recordDate: String(r.record_date),
    tasksTotal: Number(r.tasks_total),
    tasksCompleted: Number(r.tasks_completed),
    tasksOverdue: Number(r.tasks_overdue),
    focusMinutes: Number(r.focus_minutes),
    updatedAt: String(r.updated_at),
  }));
}

export async function getCalendarIntegrations(
  userId: string,
): Promise<CalendarIntegrationRecord[]> {
  const rows = await dbAll<Record<string, unknown>>(
    "SELECT * FROM calendar_integrations WHERE user_id = ?",
    userId,
  );
  return rows.map(mapIntegration);
}

export async function getUserByIcsFeedToken(
  token: string,
): Promise<{ userId: string; timezone: string } | null> {
  const row = await dbGet<{ user_id: string; timezone: string }>(
    `SELECT ci.user_id, p.timezone
     FROM calendar_integrations ci
     JOIN profiles p ON p.user_id = ci.user_id
     WHERE ci.ics_feed_token = ? AND ci.provider = 'apple_ics' AND ci.status = 'connected'`,
    token,
  );
  return row ? { userId: row.user_id, timezone: row.timezone } : null;
}

export async function upsertGoogleCalendarIntegration(
  userId: string,
  params: {
    accessToken: string;
    refreshToken?: string | null;
    expiresAt?: string | null;
    externalCalendarId?: string;
  },
): Promise<CalendarIntegrationRecord> {
  const ts = nowIso();
  const existing = await dbGet<{ id: string; refresh_token_enc: string | null }>(
    "SELECT id, refresh_token_enc FROM calendar_integrations WHERE user_id = ? AND provider = 'google'",
    userId,
  );

  const accessEnc = encryptSecret(params.accessToken);
  const refreshEnc = params.refreshToken
    ? encryptSecret(params.refreshToken)
    : existing?.refresh_token_enc ?? null;

  if (existing) {
    await dbRun(
      `UPDATE calendar_integrations SET
        status = 'connected', external_calendar_id = ?, access_token_enc = ?, refresh_token_enc = ?,
        token_expires_at = ?, last_synced_at = ?, sync_error = NULL, updated_at = ?
       WHERE id = ?`,
      params.externalCalendarId || "primary",
      accessEnc,
      refreshEnc,
      params.expiresAt ?? null,
      ts,
      ts,
      existing.id,
    );
  } else {
    await dbRun(
      `INSERT INTO calendar_integrations (id, user_id, provider, status, external_calendar_id, access_token_enc, refresh_token_enc, token_expires_at, last_synced_at, created_at, updated_at)
       VALUES (?, ?, 'google', 'connected', ?, ?, ?, ?, ?, ?, ?)`,
      crypto.randomUUID(),
      userId,
      params.externalCalendarId || "primary",
      accessEnc,
      refreshEnc,
      params.expiresAt ?? null,
      ts,
      ts,
      ts,
    );
  }

  return mapIntegration(
    (await dbGet<Record<string, unknown>>(
      "SELECT * FROM calendar_integrations WHERE user_id = ? AND provider = 'google'",
      userId,
    ))!,
  );
}

export async function getGoogleCalendarTokens(userId: string): Promise<{
  accessToken: string | null;
  refreshToken: string | null;
  calendarId: string;
} | null> {
  const row = await dbGet<{
    access_token_enc: string | null;
    refresh_token_enc: string | null;
    external_calendar_id: string | null;
    status: string;
  }>(
    "SELECT access_token_enc, refresh_token_enc, external_calendar_id, status FROM calendar_integrations WHERE user_id = ? AND provider = 'google'",
    userId,
  );
  if (!row || row.status !== "connected") return null;
  return {
    accessToken: row.access_token_enc ? decryptSecret(row.access_token_enc) : null,
    refreshToken: row.refresh_token_enc ? decryptSecret(row.refresh_token_enc) : null,
    calendarId: row.external_calendar_id || "primary",
  };
}

export async function markGoogleSyncResult(
  userId: string,
  error?: string | null,
): Promise<void> {
  await dbRun(
    "UPDATE calendar_integrations SET last_synced_at = ?, sync_error = ?, updated_at = ? WHERE user_id = ? AND provider = 'google'",
    nowIso(),
    error ?? null,
    nowIso(),
    userId,
  );
}

export async function disconnectCalendarIntegration(
  userId: string,
  provider: "google" | "apple_ics",
): Promise<void> {
  await dbRun(
    `UPDATE calendar_integrations SET status = 'disconnected', access_token_enc = NULL, refresh_token_enc = NULL, updated_at = ?
     WHERE user_id = ? AND provider = ?`,
    nowIso(),
    userId,
    provider,
  );
}

export async function upsertPushSubscription(
  userId: string,
  sub: { endpoint: string; p256dh: string; auth: string; userAgent?: string },
): Promise<PushSubscriptionRecord> {
  const ts = nowIso();
  await dbRun(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       user_id = excluded.user_id,
       p256dh = excluded.p256dh,
       auth = excluded.auth,
       user_agent = excluded.user_agent,
       updated_at = excluded.updated_at`,
    crypto.randomUUID(),
    userId,
    sub.endpoint,
    sub.p256dh,
    sub.auth,
    (sub.userAgent || "").slice(0, 300),
    ts,
    ts,
  );
  const row = (await dbGet<Record<string, unknown>>(
    "SELECT * FROM push_subscriptions WHERE endpoint = ?",
    sub.endpoint,
  ))!;
  return {
    id: String(row.id),
    userId: String(row.user_id),
    endpoint: String(row.endpoint),
    p256dh: String(row.p256dh),
    auth: String(row.auth),
    userAgent: String(row.user_agent ?? ""),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function listUserPushSubscriptions(
  userId: string,
): Promise<PushSubscriptionRecord[]> {
  const rows = await dbAll<Record<string, unknown>>(
    "SELECT * FROM push_subscriptions WHERE user_id = ?",
    userId,
  );
  return rows.map((row) => ({
    id: String(row.id),
    userId: String(row.user_id),
    endpoint: String(row.endpoint),
    p256dh: String(row.p256dh),
    auth: String(row.auth),
    userAgent: String(row.user_agent ?? ""),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }));
}

export async function removePushSubscription(
  endpoint: string,
  userId?: string,
): Promise<void> {
  if (userId) {
    await dbRun(
      "DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?",
      endpoint,
      userId,
    );
  } else {
    await dbRun("DELETE FROM push_subscriptions WHERE endpoint = ?", endpoint);
  }
}

export async function exportUserData(userId: string) {
  const user = await getAuthenticatedUserById(userId);
  const tasks = await listTasks(userId);
  const routines = await listRoutines(userId);
  const notes = await listNotes(userId);
  const notifications = await listNotifications(userId, 200);
  return { user, tasks, routines, notes, notifications };
}

export async function deleteUserAccount(userId: string): Promise<boolean> {
  await deleteAllUserAttachments(userId).catch(() => undefined);
  const res = await dbRun("DELETE FROM users WHERE id = ?", userId);
  return res.changes > 0;
}

export const STREAK_FINE_INR = 5;

export async function evaluateUserStreak(
  userId: string,
  timezone = "UTC",
  now = new Date(),
): Promise<UserStreakRecord> {
  const ts = nowIso();
  const today = getTodayDateString(timezone, now);
  const yesterday = addDaysToDateString(today, -1);

  let row = await dbGet<Record<string, unknown>>(
    "SELECT * FROM user_streaks WHERE user_id = ?",
    userId,
  );

  if (!row) {
    await dbRun(
      `INSERT INTO user_streaks (id, user_id, current_streak, longest_streak, is_frozen, recovered_dates_json, total_fines_paid_inr, unfreeze_count, updated_at)
       VALUES (?, ?, 0, 0, FALSE, '[]', 0, 0, ?)`,
      crypto.randomUUID(),
      userId,
      ts,
    );
    row = (await dbGet<Record<string, unknown>>(
      "SELECT * FROM user_streaks WHERE user_id = ?",
      userId,
    ))!;
  }

  const floorDate = row.floor_date ? String(row.floor_date) : null;
  const recoveredDates = JSON.parse(
    String(row.recovered_dates_json || "[]"),
  ) as string[];
  const recoveredSet = new Set(recoveredDates);
  const protectedDates = JSON.parse(
    String(row.protected_dates_json || "[]"),
  ) as string[];
  const protectedSet = new Set(protectedDates);
  let streakFreezesOwned = Number(row.streak_freezes_owned ?? 0);

  const completedRows = await dbAll<{ scheduled_date: string }>(
    `SELECT scheduled_date FROM tasks
     WHERE user_id = ? AND status = 'completed' AND scheduled_date <= ?`,
    userId,
    today,
  );

  const activeSet = new Set<string>();
  let completedTodayCount = 0;
  for (const r of completedRows) {
    const d = String(r.scheduled_date);
    if (floorDate && d < floorDate) continue;
    activeSet.add(d);
    if (d === today) completedTodayCount += 1;
  }

  const sortedActive = Array.from(activeSet).sort();
  const latestActive = sortedActive.length > 0 ? sortedActive[sortedActive.length - 1] : null;

  let currentStreak = 0;
  let isFrozen = false;
  let frozenDate: string | null = null;

  if (latestActive) {
    // Check if there is any unrecovered/unprotected missed day between latestActive and yesterday
    let missedDay: string | null = null;
    if (latestActive < yesterday) {
      let probe = addDaysToDateString(latestActive, 1);
      while (probe <= yesterday) {
        if (!activeSet.has(probe) && !recoveredSet.has(probe) && !protectedSet.has(probe)) {
          if (streakFreezesOwned > 0) {
            streakFreezesOwned -= 1;
            protectedSet.add(probe);
          } else {
            missedDay = probe;
            break;
          }
        }
        probe = addDaysToDateString(probe, 1);
      }
    }

    if (missedDay) {
      isFrozen = true;
      frozenDate = missedDay;
    }

    // Count consecutive active days ending at latestActive (bridging over recovered or freeze-protected days)
    let cursor = latestActive;
    while (true) {
      if (activeSet.has(cursor)) {
        currentStreak += 1;
      } else if (!recoveredSet.has(cursor) && !protectedSet.has(cursor)) {
        break;
      }
      cursor = addDaysToDateString(cursor, -1);
      if (floorDate && cursor < floorDate) break;
    }
  }

  const prevLongest = Number(row.longest_streak ?? 0);
  const longestStreak = Math.max(prevLongest, currentStreak);
  const nextProtectedDates = Array.from(protectedSet).sort();
  const nextProtectedJson = JSON.stringify(nextProtectedDates);
  const prevCurrent = Number(row.current_streak ?? 0);
  const prevLastActive = row.last_active_date ? String(row.last_active_date) : null;
  const prevIsFrozen = Boolean(row.is_frozen);
  const prevFrozenDate = row.frozen_date ? String(row.frozen_date) : null;
  const prevFreezesOwned = Number(row.streak_freezes_owned ?? 0);
  const prevProtectedJson = JSON.stringify([...protectedDates].sort());

  const changed =
    prevCurrent !== currentStreak ||
    prevLongest !== longestStreak ||
    prevLastActive !== latestActive ||
    prevIsFrozen !== isFrozen ||
    prevFrozenDate !== frozenDate ||
    prevFreezesOwned !== streakFreezesOwned ||
    prevProtectedJson !== nextProtectedJson;

  let effectiveUpdatedAt = String(row.updated_at || ts);
  if (changed) {
    effectiveUpdatedAt = ts;
    await dbRun(
      `UPDATE user_streaks SET
        current_streak = ?, longest_streak = ?, last_active_date = ?,
        is_frozen = ?, frozen_date = ?, streak_freezes_owned = ?, protected_dates_json = ?, updated_at = ?
       WHERE user_id = ?`,
      currentStreak,
      longestStreak,
      latestActive,
      dbBool(isFrozen),
      frozenDate,
      streakFreezesOwned,
      nextProtectedJson,
      ts,
      userId,
    );
  }

  return {
    id: String(row.id),
    userId: String(row.user_id),
    currentStreak,
    longestStreak,
    lastActiveDate: latestActive,
    isFrozen,
    frozenDate,
    recoveredDates,
    protectedDates: nextProtectedDates,
    streakFreezesOwned,
    totalFinesPaidInr: Number(row.total_fines_paid_inr ?? 0),
    unfreezeCount: Number(row.unfreeze_count ?? 0),
    completedTodayCount,
    todayDate: today,
    fineAmountInr: STREAK_FINE_INR,
    updatedAt: effectiveUpdatedAt,
  };
}

export async function listStreakFines(userId: string): Promise<StreakFineRecord[]> {
  const rows = await dbAll<Record<string, unknown>>(
    "SELECT * FROM streak_fines WHERE user_id = ? ORDER BY created_at DESC LIMIT 20",
    userId,
  );
  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    amountInr: Number(r.amount_inr),
    status: r.status as StreakFineRecord["status"],
    paymentReference: r.payment_reference ? String(r.payment_reference) : null,
    frozenDate: r.frozen_date ? String(r.frozen_date) : null,
    createdAt: String(r.created_at),
  }));
}

export async function unfreezeUserStreakWithFine(
  userId: string,
  timezone = "UTC",
  options?: {
    now?: Date;
    paymentStatus?: "recorded_local" | "paid_razorpay";
    paymentReference?: string | null;
  },
): Promise<{ streak: UserStreakRecord; fine: StreakFineRecord | null }> {
  const now = options?.now ?? new Date();
  const current = await evaluateUserStreak(userId, timezone, now);
  if (!current.isFrozen || !current.lastActiveDate) {
    return { streak: current, fine: null };
  }

  const today = getTodayDateString(timezone, now);
  const yesterday = addDaysToDateString(today, -1);
  const recoveredSet = new Set(current.recoveredDates);

  let probe = addDaysToDateString(current.lastActiveDate, 1);
  while (probe <= yesterday) {
    recoveredSet.add(probe);
    probe = addDaysToDateString(probe, 1);
  }

  const ts = nowIso();
  const fineId = crypto.randomUUID();
  const status = options?.paymentStatus ?? "recorded_local";

  await dbRun(
    `INSERT INTO streak_fines (id, user_id, amount_inr, status, payment_reference, frozen_date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    fineId,
    userId,
    STREAK_FINE_INR,
    status,
    options?.paymentReference ?? null,
    current.frozenDate,
    ts,
  );

  await dbRun(
    `UPDATE user_streaks SET
      is_frozen = FALSE,
      frozen_date = NULL,
      recovered_dates_json = ?,
      total_fines_paid_inr = total_fines_paid_inr + ?,
      unfreeze_count = unfreeze_count + 1,
      updated_at = ?
     WHERE user_id = ?`,
    JSON.stringify(Array.from(recoveredSet)),
    STREAK_FINE_INR,
    ts,
    userId,
  );

  const fineRow = (await dbGet<Record<string, unknown>>(
    "SELECT * FROM streak_fines WHERE id = ?",
    fineId,
  ))!;

  return {
    streak: await evaluateUserStreak(userId, timezone, now),
    fine: {
      id: String(fineRow.id),
      userId: String(fineRow.user_id),
      amountInr: Number(fineRow.amount_inr),
      status: fineRow.status as StreakFineRecord["status"],
      paymentReference: fineRow.payment_reference ? String(fineRow.payment_reference) : null,
      frozenDate: fineRow.frozen_date ? String(fineRow.frozen_date) : null,
      createdAt: String(fineRow.created_at),
    },
  };
}

export async function resetUserStreak(
  userId: string,
  timezone = "UTC",
  now = new Date(),
): Promise<UserStreakRecord> {
  const today = getTodayDateString(timezone, now);
  const tomorrow = addDaysToDateString(today, 1);
  const ts = nowIso();
  await evaluateUserStreak(userId, timezone, now);

  await dbRun(
    `UPDATE user_streaks SET
      current_streak = 0,
      is_frozen = FALSE,
      frozen_date = NULL,
      floor_date = ?,
      recovered_dates_json = '[]',
      updated_at = ?
     WHERE user_id = ?`,
    tomorrow,
    ts,
    userId,
  );

  return evaluateUserStreak(userId, timezone, now);
}

export async function createOAuthStateRecord(params: {
  state: string;
  fromPage: "login" | "signup";
  origin: string;
  ttlMinutes?: number;
}): Promise<void> {
  const ts = nowIso();
  const expiresAt = new Date(
    Date.now() + (params.ttlMinutes ?? 15) * 60_000,
  ).toISOString();

  // Prune expired or previously used OAuth states cleanly
  await dbRun(
    "DELETE FROM oauth_states WHERE expires_at <= ? OR used_at IS NOT NULL",
    ts,
  );

  await dbRun(
    `INSERT INTO oauth_states (state_hash, from_page, origin, expires_at, used_at, created_at)
     VALUES (?, ?, ?, ?, NULL, ?)
     ON CONFLICT(state_hash) DO UPDATE SET
       from_page = excluded.from_page,
       origin = excluded.origin,
       expires_at = excluded.expires_at,
       used_at = NULL,
       created_at = excluded.created_at`,
    hashToken(params.state),
    params.fromPage,
    params.origin,
    expiresAt,
    ts,
  );
}

export async function consumeOAuthStateRecord(
  state: string,
): Promise<{ fromPage: "login" | "signup"; origin: string } | null> {
  const stateHash = hashToken(state);
  const ts = nowIso();

  const row = await dbGet<{
    from_page: string;
    origin: string;
    expires_at: string;
    used_at: string | null;
  }>(
    `SELECT from_page, origin, expires_at, used_at
     FROM oauth_states
     WHERE state_hash = ?`,
    stateHash,
  );

  if (!row || row.used_at || row.expires_at <= ts) {
    return null;
  }

  const updateRes = await dbRun(
    `UPDATE oauth_states SET used_at = ? WHERE state_hash = ? AND used_at IS NULL`,
    ts,
    stateHash,
  );

  if (updateRes.changes !== 1) {
    return null;
  }

  return {
    fromPage: row.from_page === "signup" ? "signup" : "login",
    origin: row.origin,
  };
}
