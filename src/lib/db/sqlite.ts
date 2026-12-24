import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const globalForDb = globalThis as unknown as {
  __seasonaDb?: DatabaseSync;
  __seasonaDbPath?: string;
};

export function getDb(): DatabaseSync {
  const defaultLocalPath = process.env.VERCEL
    ? path.join(os.tmpdir(), "tasker-ephemeral.db")
    : path.join(process.cwd(), "data", "seasona.db");
  const targetPath = process.env.SEASONA_DB_PATH || defaultLocalPath;

  if (globalForDb.__seasonaDb && globalForDb.__seasonaDbPath === targetPath) {
    return globalForDb.__seasonaDb;
  }

  if (targetPath !== ":memory:") {
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(targetPath);
  if (targetPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA synchronous = NORMAL;");
  }
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");
  initSchema(db);

  globalForDb.__seasonaDb = db;
  globalForDb.__seasonaDbPath = targetPath;
  return db;
}

export function resetDbForTests(): void {
  if (globalForDb.__seasonaDb) {
    try {
      globalForDb.__seasonaDb.close();
    } catch {
      // ignore
    }
  }
  globalForDb.__seasonaDb = undefined;
  globalForDb.__seasonaDbPath = undefined;
}

function ensureColumn(
  db: DatabaseSync,
  table: string,
  column: string,
  definition: string,
): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      email_verified INTEGER NOT NULL DEFAULT 0,
      password_hash TEXT,
      auth_provider TEXT NOT NULL DEFAULT 'email',
      provider_account_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      avatar_url TEXT,
      bio TEXT NOT NULL DEFAULT '',
      timezone TEXT NOT NULL DEFAULT 'UTC',
      location_label TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#2563eb',
      icon TEXT NOT NULL DEFAULT 'tag',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, slug)
    );

    CREATE TABLE IF NOT EXISTS recurring_rules (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      frequency TEXT NOT NULL,
      interval_value INTEGER NOT NULL DEFAULT 1,
      days_of_week TEXT NOT NULL DEFAULT '[]',
      day_of_month INTEGER,
      month_of_year INTEGER,
      end_date TEXT,
      count_limit INTEGER,
      exceptions_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
      category_name TEXT NOT NULL DEFAULT 'Personal',
      recurring_rule_id TEXT REFERENCES recurring_rules(id) ON DELETE SET NULL,
      parent_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      scheduled_date TEXT NOT NULL,
      start_time TEXT,
      end_time TEXT,
      timezone TEXT NOT NULL DEFAULT 'UTC',
      priority TEXT NOT NULL DEFAULT 'normal',
      status TEXT NOT NULL DEFAULT 'pending',
      completed_at TEXT,
      skipped_at TEXT,
      attachment_name TEXT,
      attachment_url TEXT,
      attachment_size INTEGER,
      attachment_type TEXT,
      google_event_id TEXT,
      is_break INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reminders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      trigger_at TEXT NOT NULL,
      offset_minutes INTEGER NOT NULL DEFAULT 0,
      channel TEXT NOT NULL DEFAULT 'all',
      status TEXT NOT NULL DEFAULT 'scheduled',
      snooze_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      sent_at TEXT,
      acknowledged_at TEXT,
      dedupe_key TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reminder_id TEXT REFERENCES reminders(id) ON DELETE SET NULL,
      task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'reminder',
      is_read INTEGER NOT NULL DEFAULT 0,
      read_at TEXT,
      action_taken TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calendar_integrations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'disconnected',
      external_calendar_id TEXT,
      access_token_enc TEXT,
      refresh_token_enc TEXT,
      token_expires_at TEXT,
      ics_feed_token TEXT UNIQUE,
      last_synced_at TEXT,
      sync_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, provider)
    );

    CREATE TABLE IF NOT EXISTS user_preferences (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      theme_mode TEXT NOT NULL DEFAULT 'auto',
      manual_season TEXT NOT NULL DEFAULT 'winter',
      season_calendar TEXT NOT NULL DEFAULT 'auto',
      easy_mode INTEGER NOT NULL DEFAULT 0,
      font_scale TEXT NOT NULL DEFAULT 'medium',
      high_contrast INTEGER NOT NULL DEFAULT 0,
      reduced_motion INTEGER NOT NULL DEFAULT 0,
      sound_enabled INTEGER NOT NULL DEFAULT 1,
      sound_volume INTEGER NOT NULL DEFAULT 70,
      sound_choice TEXT NOT NULL DEFAULT 'bell-song',
      default_reminder_minutes INTEGER NOT NULL DEFAULT 10,
      desktop_notifications INTEGER NOT NULL DEFAULT 1,
      morning_summary_enabled INTEGER NOT NULL DEFAULT 1,
      morning_summary_time TEXT NOT NULL DEFAULT '08:00',
      evening_summary_enabled INTEGER NOT NULL DEFAULT 1,
      evening_summary_time TEXT NOT NULL DEFAULT '20:00',
      week_starts_on INTEGER NOT NULL DEFAULT 1,
      show_weather INTEGER NOT NULL DEFAULT 0,
      weather_lat REAL,
      weather_lon REAL,
      language TEXT NOT NULL DEFAULT 'en',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_notes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      note_date TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT 'Quick Note',
      content TEXT NOT NULL,
      mood TEXT NOT NULL DEFAULT 'calm',
      is_pinned INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS productivity_records (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      record_date TEXT NOT NULL,
      tasks_total INTEGER NOT NULL DEFAULT 0,
      tasks_completed INTEGER NOT NULL DEFAULT 0,
      tasks_overdue INTEGER NOT NULL DEFAULT 0,
      focus_minutes INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, record_date)
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_routines (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      period TEXT NOT NULL,
      title TEXT NOT NULL,
      time_slot TEXT NOT NULL DEFAULT '08:00',
      duration_minutes INTEGER NOT NULL DEFAULT 15,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      last_completed_date TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      remember_me INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      last_activity_at TEXT,
      user_agent TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      purpose TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      previous_date TEXT,
      previous_start_time TEXT,
      new_date TEXT,
      new_start_time TEXT,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_streaks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      current_streak INTEGER NOT NULL DEFAULT 0,
      longest_streak INTEGER NOT NULL DEFAULT 0,
      last_active_date TEXT,
      is_frozen INTEGER NOT NULL DEFAULT 0,
      frozen_date TEXT,
      floor_date TEXT,
      recovered_dates_json TEXT NOT NULL DEFAULT '[]',
      total_fines_paid_inr INTEGER NOT NULL DEFAULT 0,
      unfreeze_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS streak_fines (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount_inr INTEGER NOT NULL DEFAULT 5,
      status TEXT NOT NULL DEFAULT 'recorded_local',
      payment_reference TEXT,
      frozen_date TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_user_date ON tasks(user_id, scheduled_date);
    CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON tasks(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_task_history_task ON task_history(user_id, task_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(status, trigger_at);
    CREATE INDEX IF NOT EXISTS idx_reminders_user ON reminders(user_id, task_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, is_read, created_at);
    CREATE INDEX IF NOT EXISTS idx_notes_user_date ON daily_notes(user_id, note_date);
    CREATE INDEX IF NOT EXISTS idx_routines_user_period ON daily_routines(user_id, period);
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS oauth_states (
      state_hash TEXT PRIMARY KEY,
      from_page TEXT NOT NULL DEFAULT 'login',
      origin TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_oauth_states_expires ON oauth_states(expires_at);

    CREATE TABLE IF NOT EXISTS user_gems (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      balance INTEGER NOT NULL DEFAULT 0,
      total_earned INTEGER NOT NULL DEFAULT 0,
      total_spent INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS gem_transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      delta INTEGER NOT NULL,
      tx_type TEXT NOT NULL,
      source_id TEXT,
      dedupe_key TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS digital_activity_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
      activity_type TEXT NOT NULL,
      title TEXT NOT NULL,
      source_app_label TEXT NOT NULL DEFAULT '',
      target_minutes INTEGER NOT NULL DEFAULT 15,
      elapsed_seconds INTEGER NOT NULL DEFAULT 0,
      active_heartbeat_at TEXT,
      status TEXT NOT NULL DEFAULT 'running',
      verification_mode TEXT NOT NULL DEFAULT 'timer',
      gems_awarded INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      completed_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS friend_groups (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      invite_code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS friend_group_members (
      id TEXT PRIMARY KEY,
      group_id TEXT NOT NULL REFERENCES friend_groups(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      joined_via TEXT NOT NULL DEFAULT 'invite_code',
      share_stats INTEGER NOT NULL DEFAULT 1,
      joined_at TEXT NOT NULL,
      UNIQUE(group_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS habits (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'other',
      frequency TEXT NOT NULL DEFAULT 'daily',
      target_days_per_week INTEGER NOT NULL DEFAULT 7,
      reminder_time TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS habit_logs (
      id TEXT PRIMARY KEY,
      habit_id TEXT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      completed_date TEXT NOT NULL,
      completed_at TEXT NOT NULL,
      UNIQUE(habit_id, completed_date)
    );

    CREATE TABLE IF NOT EXISTS weekly_reports_log (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      week_key TEXT NOT NULL,
      range_start TEXT NOT NULL,
      range_end TEXT NOT NULL,
      delivery_status TEXT NOT NULL,
      delivery_channel TEXT NOT NULL DEFAULT 'smtp',
      error_message TEXT,
      summary_json TEXT NOT NULL,
      sent_at TEXT NOT NULL,
      UNIQUE(user_id, week_key)
    );

    CREATE TABLE IF NOT EXISTS rate_limits (
      bucket_key TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      reset_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key_id TEXT PRIMARY KEY,
      status_code INTEGER NOT NULL,
      response_json TEXT NOT NULL,
      expires_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_plans (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_date TEXT NOT NULL,
      available_start_time TEXT NOT NULL,
      available_end_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      used_external_ai INTEGER NOT NULL DEFAULT 0,
      plan_json TEXT NOT NULL,
      applied_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, plan_date)
    );

    CREATE TABLE IF NOT EXISTS alarms (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      alarm_time TEXT NOT NULL,
      alarm_date TEXT,
      timezone TEXT NOT NULL DEFAULT 'UTC',
      repeat_type TEXT NOT NULL DEFAULT 'once',
      repeat_days TEXT NOT NULL DEFAULT '[]',
      ringtone TEXT NOT NULL DEFAULT 'default',
      custom_ringtone_url TEXT,
      custom_ringtone_name TEXT,
      vibration_enabled INTEGER NOT NULL DEFAULT 1,
      is_enabled INTEGER NOT NULL DEFAULT 1,
      associated_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
      next_trigger_at TEXT,
      snoozed_until TEXT,
      last_fired_occurrence_key TEXT,
      last_dismissed_occurrence_key TEXT,
      active_state TEXT NOT NULL DEFAULT 'idle',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_user_status_date ON tasks(user_id, status, scheduled_date);
    CREATE INDEX IF NOT EXISTS idx_tasks_user_rule_date ON tasks(user_id, recurring_rule_id, scheduled_date);
    CREATE INDEX IF NOT EXISTS idx_reminders_task_status_trigger ON reminders(task_id, status, trigger_at);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_kind_created ON notifications(user_id, kind, created_at);
    CREATE INDEX IF NOT EXISTS idx_gem_tx_user ON gem_transactions(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_gem_tx_user_type_created ON gem_transactions(user_id, tx_type, created_at);
    CREATE INDEX IF NOT EXISTS idx_activity_user ON digital_activity_sessions(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_group_members_user ON friend_group_members(user_id, group_id);
    CREATE INDEX IF NOT EXISTS idx_habits_user ON habits(user_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_habits_user_active ON habits(user_id, is_active, created_at);
    CREATE INDEX IF NOT EXISTS idx_habit_logs_user_date ON habit_logs(user_id, completed_date);
    CREATE INDEX IF NOT EXISTS idx_habit_logs_habit_date ON habit_logs(habit_id, completed_date);
    CREATE INDEX IF NOT EXISTS idx_weekly_reports_user ON weekly_reports_log(user_id, week_key);
    CREATE INDEX IF NOT EXISTS idx_rate_limits_reset ON rate_limits(reset_at);
    CREATE INDEX IF NOT EXISTS idx_idempotency_expires ON idempotency_keys(expires_at);
    CREATE INDEX IF NOT EXISTS idx_daily_plans_user_date ON daily_plans(user_id, plan_date);
    CREATE INDEX IF NOT EXISTS idx_alarms_user_next ON alarms(user_id, is_enabled, next_trigger_at);
    CREATE INDEX IF NOT EXISTS idx_alarms_due ON alarms(is_enabled, next_trigger_at);
    CREATE INDEX IF NOT EXISTS idx_alarms_snooze ON alarms(is_enabled, snoozed_until);
  `);

  ensureColumn(db, "tasks", "difficulty", "TEXT NOT NULL DEFAULT 'easy'");
  ensureColumn(db, "tasks", "verification_method", "TEXT NOT NULL DEFAULT 'manual'");
  ensureColumn(db, "tasks", "verification_status", "TEXT NOT NULL DEFAULT 'unverified'");
  ensureColumn(db, "tasks", "verification_note", "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, "tasks", "verified_at", "TEXT");
  ensureColumn(db, "tasks", "reward_claimed", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "tasks", "activity_type", "TEXT");
  ensureColumn(db, "tasks", "target_duration_minutes", "INTEGER");
  ensureColumn(db, "tasks", "tracked_seconds", "INTEGER NOT NULL DEFAULT 0");

  ensureColumn(db, "user_streaks", "streak_freezes_owned", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "user_streaks", "protected_dates_json", "TEXT NOT NULL DEFAULT '[]'");

  ensureColumn(db, "profiles", "referral_code", "TEXT");
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_referral_code ON profiles(referral_code) WHERE referral_code IS NOT NULL;",
  );

  ensureColumn(db, "user_preferences", "weekly_report_enabled", "INTEGER NOT NULL DEFAULT 1");
  ensureColumn(db, "user_preferences", "weekly_report_day", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "user_preferences", "language", "TEXT NOT NULL DEFAULT 'en'");
  ensureColumn(db, "user_preferences", "notification_settings_json", "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn(db, "sessions", "last_activity_at", "TEXT");
}
