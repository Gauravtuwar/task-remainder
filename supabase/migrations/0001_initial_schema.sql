-- SEASONA PostgreSQL / Supabase Initial Schema
-- Includes all core entities, foreign keys, indexes, updated_at triggers, and Row Level Security.

create extension if not exists "pgcrypto";

-- Helper trigger function for updated_at timestamps
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- 1. Users (mirrors auth.users or standalone credentials)
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  email_verified boolean not null default false,
  password_hash text,
  auth_provider text not null default 'email',
  provider_account_id text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 2. Profiles
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users(id) on delete cascade,
  full_name text not null,
  avatar_url text,
  bio text default '',
  timezone text not null default 'UTC',
  location_label text default '',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 3. Categories
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  name text not null,
  slug text not null,
  color text not null default '#2563eb',
  icon text not null default 'tag',
  is_default boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (user_id, slug)
);

-- 4. Recurring Rules
create table if not exists public.recurring_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  frequency text not null check (frequency in ('daily', 'weekdays', 'weekends', 'weekly', 'monthly', 'yearly', 'custom')),
  interval_value integer not null default 1 check (interval_value >= 1),
  days_of_week text default '[]',
  day_of_month integer,
  month_of_year integer,
  end_date date,
  count_limit integer,
  exceptions_json text not null default '[]',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 5. Tasks
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  category_name text not null default 'Personal',
  recurring_rule_id uuid references public.recurring_rules(id) on delete set null,
  parent_task_id uuid references public.tasks(id) on delete set null,
  title text not null,
  description text not null default '',
  notes text not null default '',
  scheduled_date date not null,
  start_time text,
  end_time text,
  timezone text not null default 'UTC',
  priority text not null default 'medium' check (priority in ('low', 'normal', 'medium', 'high', 'urgent')),
  status text not null default 'pending' check (status in ('pending', 'completed', 'skipped')),
  completed_at timestamptz,
  skipped_at timestamptz,
  attachment_name text,
  attachment_url text,
  attachment_size integer,
  attachment_type text,
  google_event_id text,
  is_break boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 6. Reminders
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  trigger_at timestamptz not null,
  offset_minutes integer not null default 0,
  channel text not null default 'all' check (channel in ('in_app', 'web_push', 'all')),
  status text not null default 'scheduled' check (status in ('scheduled', 'sent', 'snoozed', 'cancelled', 'acknowledged')),
  snooze_count integer not null default 0,
  last_error text,
  sent_at timestamptz,
  acknowledged_at timestamptz,
  dedupe_key text not null unique,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 7. Notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  reminder_id uuid references public.reminders(id) on delete set null,
  task_id uuid references public.tasks(id) on delete set null,
  title text not null,
  body text not null,
  kind text not null default 'reminder' check (kind in ('reminder', 'missed', 'summary', 'system')),
  is_read boolean not null default false,
  read_at timestamptz,
  action_taken text,
  created_at timestamptz not null default timezone('utc', now())
);

-- 8. Calendar Integrations
create table if not exists public.calendar_integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  provider text not null check (provider in ('google', 'apple_ics')),
  status text not null default 'disconnected' check (status in ('connected', 'disconnected', 'error')),
  external_calendar_id text,
  access_token_enc text,
  refresh_token_enc text,
  token_expires_at timestamptz,
  ics_feed_token text unique,
  last_synced_at timestamptz,
  sync_error text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (user_id, provider)
);

-- 9. User Preferences
create table if not exists public.user_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users(id) on delete cascade,
  theme_mode text not null default 'auto' check (theme_mode in ('auto', 'manual')),
  manual_season text not null default 'winter' check (manual_season in ('summer', 'monsoon', 'winter', 'spring')),
  season_calendar text not null default 'auto' check (season_calendar in ('auto', 'indian', 'northern', 'southern')),
  easy_mode boolean not null default false,
  font_scale text not null default 'medium' check (font_scale in ('small', 'medium', 'large', 'xlarge')),
  high_contrast boolean not null default false,
  reduced_motion boolean not null default false,
  sound_enabled boolean not null default true,
  sound_volume integer not null default 70 check (sound_volume between 0 and 100),
  sound_choice text not null default 'bell-song' check (sound_choice in ('bell-song', 'soft-bell', 'morning-dew', 'winter-crystal', 'warm-breeze')),
  default_reminder_minutes integer not null default 10,
  desktop_notifications boolean not null default true,
  morning_summary_enabled boolean not null default true,
  morning_summary_time text not null default '08:00',
  evening_summary_enabled boolean not null default true,
  evening_summary_time text not null default '20:00',
  week_starts_on integer not null default 1 check (week_starts_on between 0 and 6),
  show_weather boolean not null default false,
  weather_lat double precision,
  weather_lon double precision,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 10. Daily Notes
create table if not exists public.daily_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  note_date date not null,
  title text not null default 'Quick Note',
  content text not null,
  mood text default 'calm',
  is_pinned boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 11. Productivity Records
create table if not exists public.productivity_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  record_date date not null,
  tasks_total integer not null default 0,
  tasks_completed integer not null default 0,
  tasks_overdue integer not null default 0,
  focus_minutes integer not null default 0,
  updated_at timestamptz not null default timezone('utc', now()),
  unique (user_id, record_date)
);

-- 12. Push Subscriptions
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text default '',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 13. Daily Routines
create table if not exists public.daily_routines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  period text not null check (period in ('morning', 'afternoon', 'evening')),
  title text not null,
  time_slot text not null default '08:00',
  duration_minutes integer not null default 15,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  last_completed_date date,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- 14. Task History
create table if not exists public.task_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  action text not null,
  previous_date date,
  previous_start_time text,
  new_date date,
  new_start_time text,
  details text not null default '',
  created_at timestamptz not null default timezone('utc', now())
);

-- 15. Daily Fire Streaks & Unfreeze Fine Ledger
create table if not exists public.user_streaks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users(id) on delete cascade,
  current_streak integer not null default 0,
  longest_streak integer not null default 0,
  last_active_date date,
  is_frozen boolean not null default false,
  frozen_date date,
  floor_date date,
  recovered_dates_json text not null default '[]',
  total_fines_paid_inr integer not null default 0,
  unfreeze_count integer not null default 0,
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.streak_fines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  amount_inr integer not null default 5,
  status text not null default 'recorded_local',
  payment_reference text,
  frozen_date date,
  created_at timestamptz not null default timezone('utc', now())
);

-- Indexes
create index if not exists idx_tasks_user_date on public.tasks(user_id, scheduled_date);
create index if not exists idx_task_history_task on public.task_history(user_id, task_id, created_at desc);
create index if not exists idx_tasks_user_status on public.tasks(user_id, status);
create index if not exists idx_reminders_due on public.reminders(status, trigger_at);
create index if not exists idx_reminders_user on public.reminders(user_id, task_id);
create index if not exists idx_notifications_user_unread on public.notifications(user_id, is_read, created_at desc);
create index if not exists idx_notes_user_date on public.daily_notes(user_id, note_date desc);
create index if not exists idx_routines_user_period on public.daily_routines(user_id, period);

-- Updated_at triggers
do $$
declare
  t text;
begin
  foreach t in array array['users', 'profiles', 'categories', 'recurring_rules', 'tasks', 'reminders', 'calendar_integrations', 'user_preferences', 'daily_notes', 'productivity_records', 'push_subscriptions', 'daily_routines']
  loop
    execute format('drop trigger if exists trg_%I_updated_at on public.%I', t, t);
    execute format('create trigger trg_%I_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

-- Row Level Security (RLS)
alter table public.users enable row level security;
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.recurring_rules enable row level security;
alter table public.tasks enable row level security;
alter table public.reminders enable row level security;
alter table public.notifications enable row level security;
alter table public.calendar_integrations enable row level security;
alter table public.user_preferences enable row level security;
alter table public.daily_notes enable row level security;
alter table public.productivity_records enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.daily_routines enable row level security;
alter table public.task_history enable row level security;
alter table public.user_streaks enable row level security;
alter table public.streak_fines enable row level security;

create policy "users_own_record" on public.users for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "profiles_own_record" on public.profiles for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "categories_own_record" on public.categories for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "recurring_rules_own_record" on public.recurring_rules for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "tasks_own_record" on public.tasks for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "reminders_own_record" on public.reminders for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "notifications_own_record" on public.notifications for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "calendar_integrations_own_record" on public.calendar_integrations for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "user_preferences_own_record" on public.user_preferences for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "daily_notes_own_record" on public.daily_notes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "productivity_records_own_record" on public.productivity_records for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "push_subscriptions_own_record" on public.push_subscriptions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "daily_routines_own_record" on public.daily_routines for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "task_history_own_record" on public.task_history for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "user_streaks_own_record" on public.user_streaks for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "streak_fines_own_record" on public.streak_fines for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
