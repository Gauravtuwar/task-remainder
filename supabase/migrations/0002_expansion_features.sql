-- TASKER Expansion Migration: Verification, Gems, Streak Freeze, Digital Activities, Social Groups, Habits, Weekly Reports

ALTER TABLE tasks
  ADD COLUMN IF NOT EXISTS difficulty TEXT NOT NULL DEFAULT 'easy' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  ADD COLUMN IF NOT EXISTS verification_method TEXT NOT NULL DEFAULT 'manual' CHECK (verification_method IN ('manual', 'activity_timer', 'attachment', 'note')),
  ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified', 'verified')),
  ADD COLUMN IF NOT EXISTS verification_note TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reward_claimed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS activity_type TEXT,
  ADD COLUMN IF NOT EXISTS target_duration_minutes INTEGER,
  ADD COLUMN IF NOT EXISTS tracked_seconds INTEGER NOT NULL DEFAULT 0;

ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS referral_code TEXT UNIQUE;

ALTER TABLE user_preferences
  ADD COLUMN IF NOT EXISTS weekly_report_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS weekly_report_day SMALLINT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS user_streaks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  current_streak INTEGER NOT NULL DEFAULT 0,
  longest_streak INTEGER NOT NULL DEFAULT 0,
  last_active_date DATE,
  is_frozen BOOLEAN NOT NULL DEFAULT false,
  frozen_date DATE,
  floor_date DATE,
  recovered_dates_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  protected_dates_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  streak_freezes_owned INTEGER NOT NULL DEFAULT 0,
  total_fines_paid_inr INTEGER NOT NULL DEFAULT 0,
  unfreeze_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_gems (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  balance INTEGER NOT NULL DEFAULT 0,
  total_earned INTEGER NOT NULL DEFAULT 0,
  total_spent INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS gem_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  delta INTEGER NOT NULL,
  tx_type TEXT NOT NULL,
  source_id TEXT,
  dedupe_key TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS digital_activity_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  activity_type TEXT NOT NULL,
  title TEXT NOT NULL,
  source_app_label TEXT NOT NULL DEFAULT '',
  target_minutes INTEGER NOT NULL DEFAULT 15,
  elapsed_seconds INTEGER NOT NULL DEFAULT 0,
  active_heartbeat_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'running',
  verification_mode TEXT NOT NULL DEFAULT 'timer',
  gems_awarded INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS friend_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  invite_code TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS friend_group_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES friend_groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_via TEXT NOT NULL DEFAULT 'invite_code',
  share_stats BOOLEAN NOT NULL DEFAULT true,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(group_id, user_id)
);

CREATE TABLE IF NOT EXISTS habits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  frequency TEXT NOT NULL DEFAULT 'daily',
  target_days_per_week SMALLINT NOT NULL DEFAULT 7,
  reminder_time TIME,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS habit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  habit_id UUID NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  completed_date DATE NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(habit_id, completed_date)
);

CREATE TABLE IF NOT EXISTS weekly_reports_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_key TEXT NOT NULL,
  range_start DATE NOT NULL,
  range_end DATE NOT NULL,
  delivery_status TEXT NOT NULL,
  delivery_channel TEXT NOT NULL DEFAULT 'smtp',
  error_message TEXT,
  summary_json JSONB NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, week_key)
);

ALTER TABLE user_streaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_gems ENABLE ROW LEVEL SECURITY;
ALTER TABLE gem_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE digital_activity_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE friend_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE friend_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE habits ENABLE ROW LEVEL SECURITY;
ALTER TABLE habit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE weekly_reports_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY user_streaks_owner ON user_streaks USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY user_gems_owner ON user_gems USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY gem_tx_owner ON gem_transactions USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY digital_activities_owner ON digital_activity_sessions USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY habits_owner ON habits USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY habit_logs_owner ON habit_logs USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY weekly_reports_owner ON weekly_reports_log USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY friend_groups_member_select ON friend_groups FOR SELECT USING (
  auth.uid() = owner_user_id OR EXISTS (SELECT 1 FROM friend_group_members m WHERE m.group_id = id AND m.user_id = auth.uid())
);
CREATE POLICY friend_groups_owner_write ON friend_groups FOR ALL USING (auth.uid() = owner_user_id) WITH CHECK (auth.uid() = owner_user_id);
CREATE POLICY friend_group_members_access ON friend_group_members USING (
  auth.uid() = user_id OR EXISTS (SELECT 1 FROM friend_groups g WHERE g.id = group_id AND g.owner_user_id = auth.uid())
);
