import { Pool, types } from "pg";

// Keep SQL DATE columns as plain 'YYYY-MM-DD' strings instead of timezone-shifted JS Dates
types.setTypeParser(1082, (val: string) => val);

const globalForPg = globalThis as unknown as {
  __taskerPgPool?: Pool;
  __taskerPgUrl?: string;
  __taskerPgInitPromise?: Promise<void>;
};

export function getDatabaseUrl(): string {
  const raw =
    process.env.DATABASE_URL?.trim() ||
    process.env.POSTGRES_URL?.trim() ||
    process.env.POSTGRES_PRISMA_URL?.trim() ||
    process.env.SUPABASE_POSTGRES_URL?.trim() ||
    "";
  let cleaned = raw.replace(/[\uFEFF\u200B\r\n]/g, "").trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  cleaned = cleaned.replace(/^(DATABASE_URL|POSTGRES_URL)\s*=\s*/i, "").trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

export function sanitizePgConnectionString(connStr: string): string {
  try {
    const parsed = new URL(connStr);
    parsed.searchParams.delete("sslmode");
    parsed.searchParams.delete("pgbouncer");
    parsed.searchParams.delete("uselibpqcompat");
    return parsed.toString();
  } catch {
    return connStr
      .replace(/([?&])(sslmode|pgbouncer|uselibpqcompat)=[^&]*(&|$)/gi, "$1")
      .replace(/[?&]$/, "");
  }
}

export interface ParsedPgConfig {
  user: string;
  password: string;
  host: string;
  port: number;
  database: string;
}

function safeDecodePart(raw: string): string {
  if (!/%[0-9A-Fa-f]{2}/.test(raw)) return raw;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function parsePostgresConnectionConfig(connStr: string): ParsedPgConfig | null {
  const match = connStr.match(
    /^postgres(?:ql)?:\/\/([^:/?#]+):(.*)@([A-Za-z0-9.\-_]+)(?::(\d+))?\/([^?#]+)(?:\?.*)?$/i,
  );
  if (!match) return null;
  const [, rawUser, rawPass, host, rawPort, rawDb] = match;
  return {
    user: safeDecodePart(rawUser),
    password: safeDecodePart(rawPass),
    host,
    port: rawPort ? Number(rawPort) : 5432,
    database: safeDecodePart(rawDb),
  };
}

export function getPostgresDiagnosticMetadata(): {
  schemeValid: boolean;
  parsedStructurally: boolean;
  port: number | null;
  isPoolerHost: boolean;
  userHasProjectRef: boolean;
  passwordLooksPlaceholder: boolean;
  passwordPresent: boolean;
} {
  const connStr = getDatabaseUrl();
  const schemeValid = /^postgres(?:ql)?:\/\//i.test(connStr);
  const parsed = parsePostgresConnectionConfig(connStr);
  if (!parsed) {
    return {
      schemeValid,
      parsedStructurally: false,
      port: null,
      isPoolerHost: connStr.includes("pooler.supabase.com"),
      userHasProjectRef: false,
      passwordLooksPlaceholder: /\[YOUR[-_]PASSWORD\]|YOUR_PASSWORD/i.test(connStr),
      passwordPresent: false,
    };
  }
  return {
    schemeValid,
    parsedStructurally: true,
    port: parsed.port,
    isPoolerHost: parsed.host.includes("pooler.supabase.com"),
    userHasProjectRef: parsed.user.includes("."),
    passwordLooksPlaceholder: /^\[.*\]$|YOUR[-_]PASSWORD/i.test(parsed.password),
    passwordPresent: parsed.password.length > 0,
  };
}

export function getPgPool(): Pool {
  const connStr = getDatabaseUrl();
  if (!connStr) {
    throw new Error("DATABASE_URL is not configured.");
  }

  if (globalForPg.__taskerPgPool && globalForPg.__taskerPgUrl === connStr) {
    return globalForPg.__taskerPgPool;
  }

  const parsed = parsePostgresConnectionConfig(connStr);
  const isLocal = parsed
    ? parsed.host === "localhost" || parsed.host === "127.0.0.1"
    : connStr.includes("localhost") || connStr.includes("127.0.0.1");

  const poolConfig = {
    max: process.env.VERCEL ? 5 : 15,
    idleTimeoutMillis: 30_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 15_000,
    allowExitOnIdle: Boolean(process.env.VERCEL),
    ssl: isLocal ? false : { rejectUnauthorized: false },
  };

  const pool = parsed
    ? new Pool({
        host: parsed.host,
        port: parsed.port,
        user: parsed.user,
        password: parsed.password,
        database: parsed.database,
        ...poolConfig,
      })
    : new Pool({
        connectionString: sanitizePgConnectionString(connStr),
        ...poolConfig,
      });

  pool.on("error", (err) => {
    console.warn(`[TASKER PG Pool] Idle client error: ${err?.message || "unknown"}`);
  });

  globalForPg.__taskerPgPool = pool;
  globalForPg.__taskerPgUrl = connStr;
  globalForPg.__taskerPgInitPromise = undefined;
  return pool;
}

export async function ensurePgSchema(): Promise<Pool> {
  const pool = getPgPool();
  if (!globalForPg.__taskerPgInitPromise) {
    globalForPg.__taskerPgInitPromise = initPgSchema(pool).catch((err) => {
      globalForPg.__taskerPgInitPromise = undefined;
      throw err;
    });
  }
  await globalForPg.__taskerPgInitPromise;
  return pool;
}

async function initPgSchema(pool: Pool): Promise<void> {
  try {
    const preflight = await pool.query<{ ready: boolean }>(`
      SELECT (
        to_regclass('alarms') IS NOT NULL
        AND to_regclass('daily_plans') IS NOT NULL
        AND to_regclass('rate_limits') IS NOT NULL
        AND to_regclass('idempotency_keys') IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM pg_attribute
          WHERE attrelid = to_regclass('sessions')
            AND attname = 'last_activity_at'
            AND NOT attisdropped
        )
        AND EXISTS (
          SELECT 1 FROM pg_attribute
          WHERE attrelid = to_regclass('user_preferences')
            AND attname = 'notification_settings_json'
            AND NOT attisdropped
        )
      ) AS ready
    `);
    if (preflight.rows[0]?.ready) {
      return;
    }
  } catch {
    // Fall through to full schema initialization if preflight metadata query fails
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Transaction-scoped advisory lock avoids concurrent DDL races and is PgBouncer transaction-mode safe
    await client.query("SELECT pg_advisory_xact_lock(72839104)");
    await client.query(`

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      email_verified BOOLEAN NOT NULL DEFAULT false,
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
      referral_code TEXT,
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
      is_default BOOLEAN NOT NULL DEFAULT false,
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
      is_break BOOLEAN NOT NULL DEFAULT false,
      difficulty TEXT NOT NULL DEFAULT 'easy',
      verification_method TEXT NOT NULL DEFAULT 'manual',
      verification_status TEXT NOT NULL DEFAULT 'unverified',
      verification_note TEXT NOT NULL DEFAULT '',
      verified_at TEXT,
      reward_claimed BOOLEAN NOT NULL DEFAULT false,
      activity_type TEXT,
      target_duration_minutes INTEGER,
      tracked_seconds INTEGER NOT NULL DEFAULT 0,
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
      is_read BOOLEAN NOT NULL DEFAULT false,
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
      easy_mode BOOLEAN NOT NULL DEFAULT false,
      font_scale TEXT NOT NULL DEFAULT 'medium',
      high_contrast BOOLEAN NOT NULL DEFAULT false,
      reduced_motion BOOLEAN NOT NULL DEFAULT false,
      sound_enabled BOOLEAN NOT NULL DEFAULT true,
      sound_volume INTEGER NOT NULL DEFAULT 70,
      sound_choice TEXT NOT NULL DEFAULT 'bell-song',
      default_reminder_minutes INTEGER NOT NULL DEFAULT 10,
      desktop_notifications BOOLEAN NOT NULL DEFAULT true,
      morning_summary_enabled BOOLEAN NOT NULL DEFAULT true,
      morning_summary_time TEXT NOT NULL DEFAULT '08:00',
      evening_summary_enabled BOOLEAN NOT NULL DEFAULT true,
      evening_summary_time TEXT NOT NULL DEFAULT '20:00',
      week_starts_on INTEGER NOT NULL DEFAULT 1,
      show_weather BOOLEAN NOT NULL DEFAULT false,
      weather_lat DOUBLE PRECISION,
      weather_lon DOUBLE PRECISION,
      weekly_report_enabled BOOLEAN NOT NULL DEFAULT true,
      weekly_report_day INTEGER NOT NULL DEFAULT 0,
      language TEXT NOT NULL DEFAULT 'en',
      notification_settings_json TEXT NOT NULL DEFAULT '{}',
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
      is_pinned BOOLEAN NOT NULL DEFAULT false,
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
      is_active BOOLEAN NOT NULL DEFAULT true,
      sort_order INTEGER NOT NULL DEFAULT 0,
      last_completed_date TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      remember_me BOOLEAN NOT NULL DEFAULT false,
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

    CREATE TABLE IF NOT EXISTS oauth_states (
      state_hash TEXT PRIMARY KEY,
      from_page TEXT NOT NULL DEFAULT 'login',
      origin TEXT NOT NULL,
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
      is_frozen BOOLEAN NOT NULL DEFAULT false,
      frozen_date TEXT,
      floor_date TEXT,
      recovered_dates_json TEXT NOT NULL DEFAULT '[]',
      protected_dates_json TEXT NOT NULL DEFAULT '[]',
      streak_freezes_owned INTEGER NOT NULL DEFAULT 0,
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
      share_stats BOOLEAN NOT NULL DEFAULT true,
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
      is_active BOOLEAN NOT NULL DEFAULT true,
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
      used_external_ai BOOLEAN NOT NULL DEFAULT false,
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
      vibration_enabled BOOLEAN NOT NULL DEFAULT true,
      is_enabled BOOLEAN NOT NULL DEFAULT true,
      associated_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
      next_trigger_at TEXT,
      snoozed_until TEXT,
      last_fired_occurrence_key TEXT,
      last_dismissed_occurrence_key TEXT,
      active_state TEXT NOT NULL DEFAULT 'idle',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS difficulty TEXT NOT NULL DEFAULT 'easy';
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS verification_method TEXT NOT NULL DEFAULT 'manual';
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'unverified';
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS verification_note TEXT NOT NULL DEFAULT '';
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS verified_at TEXT;
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS reward_claimed BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS activity_type TEXT;
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS target_duration_minutes INTEGER;
    ALTER TABLE tasks ADD COLUMN IF NOT EXISTS tracked_seconds INTEGER NOT NULL DEFAULT 0;

    ALTER TABLE user_streaks ADD COLUMN IF NOT EXISTS streak_freezes_owned INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE user_streaks ADD COLUMN IF NOT EXISTS protected_dates_json TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE profiles ADD COLUMN IF NOT EXISTS referral_code TEXT;
    ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS weekly_report_enabled BOOLEAN NOT NULL DEFAULT true;
    ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS weekly_report_day INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'en';
    ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS notification_settings_json TEXT NOT NULL DEFAULT '{}';
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_activity_at TEXT;

    CREATE INDEX IF NOT EXISTS idx_tasks_user_date ON tasks(user_id, scheduled_date);
    CREATE INDEX IF NOT EXISTS idx_tasks_user_status ON tasks(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_tasks_user_status_date ON tasks(user_id, status, scheduled_date);
    CREATE INDEX IF NOT EXISTS idx_tasks_user_rule_date ON tasks(user_id, recurring_rule_id, scheduled_date);
    CREATE INDEX IF NOT EXISTS idx_task_history_task ON task_history(user_id, task_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(status, trigger_at);
    CREATE INDEX IF NOT EXISTS idx_reminders_user ON reminders(user_id, task_id);
    CREATE INDEX IF NOT EXISTS idx_reminders_task_status_trigger ON reminders(task_id, status, trigger_at);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, is_read, created_at);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_kind_created ON notifications(user_id, kind, created_at);
    CREATE INDEX IF NOT EXISTS idx_notes_user_date ON daily_notes(user_id, note_date);
    CREATE INDEX IF NOT EXISTS idx_routines_user_period ON daily_routines(user_id, period);
    CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_oauth_states_expires ON oauth_states(expires_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_referral_code ON profiles(referral_code) WHERE referral_code IS NOT NULL;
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

    ALTER TABLE alarms ENABLE ROW LEVEL SECURITY;
    DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = current_schema() AND tablename = 'alarms' AND policyname = 'alarms_owner_isolation'
      ) THEN
        CREATE POLICY alarms_owner_isolation ON alarms
          USING (
            user_id = NULLIF(current_setting('app.current_user_id', true), '')
            OR user_id = NULLIF(current_setting('request.jwt.claim.sub', true), '')
          )
          WITH CHECK (
            user_id = NULLIF(current_setting('app.current_user_id', true), '')
            OR user_id = NULLIF(current_setting('request.jwt.claim.sub', true), '')
          );
      END IF;
    END $$;
  `);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
