# TASKER — Project Architecture & Data Flow Guide

This guide explains how **TASKER** works end-to-end in clear, plain language—from clicking a button in the browser to saving data securely in the database and sending real emails or reminders.

---

## 1. High-Level Architecture (How Everything Connects)

TASKER is built as a **full-stack Next.js application**. That means one project contains both:

1. **The Frontend (What you see in the browser)**: React components and pages (`src/app/*/page.tsx`, `src/components/*`) styled with Tailwind CSS and dynamic seasonal themes.
2. **The Backend (API routes on the server)**: Server endpoints (`src/app/api/**/route.ts`) that run in Node.js, check who is logged in, validate inputs, talk to the database, call Google OAuth/Gmail SMTP, and store attachments.

Why keep them together? Because secret keys (`GOOGLE_CLIENT_SECRET`, `SMTP_PASS`, `DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`) stay strictly on the server inside API routes and never load in the user's browser.

---

## 2. Dual Database Design (Local SQLite + Production Supabase PostgreSQL)

TASKER uses a unified async database helper (`src/lib/db/client.ts`) with two engines behind the exact same API (`dbGet`, `dbAll`, `dbRun`):

- **When `DATABASE_URL` is NOT set (Local Development)**:
  - Uses Node.js built-in SQLite (`src/lib/db/sqlite.ts` -> `data/seasona.db`).
  - Zero external setup needed—works offline right after `npm run dev`.
- **When `DATABASE_URL` IS set (Production / Vercel)**:
  - Uses PostgreSQL connection pooling (`src/lib/db/postgres.ts` -> `pg.Pool`, max 10 connections, SSL enabled).
  - Automatically converts `?` query parameters into PostgreSQL `$1, $2, ...` placeholders and keeps `DATE` columns (`YYYY-MM-DD`) free from timezone shifts.
  - Initializes schema automatically (`ensurePgSchema()`) and matches the SQL migrations in `supabase/migrations/`.

**Why we migrated off SQLite on Vercel**: Serverless functions on Vercel do not keep a permanent local hard disk between deployments or instances. Moving production storage to **Supabase PostgreSQL** ensures user accounts, tasks, Gems, streaks, and habits are permanently saved across redeploys and devices.

---

## 3. Data Flow: Step-by-Step Examples

### A. User Signs Up or Logs In (Email & Password)

1. User submits the form on `/signup` or `/login`.
2. Browser sends `POST /api/auth/signup` or `POST /api/auth/login`.
3. Server checks CSRF same-origin headers and rate limits (`src/lib/rate-limit.ts`).
4. Zod (`src/lib/validation.ts`) validates email & password format.
5. Password is hashed/verified with per-user salted `scrypt` (`src/lib/security.ts`).
6. Server creates a random 32-byte session token, stores ONLY its SHA-256 hash in the `sessions` table, and sets the `seasona_session` HTTP-only cookie on the response.
7. Browser redirects to `/dashboard`, and every future API call automatically carries that secure cookie.

### B. User Clicks "Continue with Google" (OAuth 2.0)

1. Clicking the button navigates to `GET /api/auth/google`.
2. Server generates an HMAC-signed `state` token, stores its hash in `oauth_states` (15-minute expiry, single-use), and redirects to `accounts.google.com`.
3. User chooses their Google account; Google redirects back to `/api/auth/google/callback?code=...&state=...`.
4. Server verifies the HMAC signature AND consumes the one-time record in `oauth_states` (preventing replay attacks).
5. Server exchanges `code` for an access token directly with Google (`GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`) and reads the user's verified email/name/avatar.
6. `findOrCreateGoogleUser()` either links to an existing account with that verified email or creates a new account with default categories/preferences/Gems.
7. Server sets the `seasona_session` HTTP-only cookie and redirects to `/dashboard`.

### C. User Resets Forgotten Password (Gmail SMTP)

1. User enters email on `/forgot-password` -> `POST /api/auth/forgot-password`.
2. Regardless of whether the email exists, server waits/responds with a generic message so attackers cannot guess registered emails.
3. If the user exists:
   - Previous unused reset tokens for that user are marked used.
   - Server generates a 32-byte random token (`30-minute` expiry), stores its SHA-256 hash in `auth_tokens`, and constructs `${origin}/reset-password?token=...`.
   - `sendTransactionalEmail()` (`src/lib/email.ts`) connects via **Nodemailer** to `smtp.gmail.com:587` (`STARTTLS`) and sends the TASKER-branded HTML + plain-text email.
4. User clicks the link -> opens `/reset-password?token=...`.
5. Server validates the token (`GET /api/auth/reset-password`) and on submission (`POST /api/auth/reset-password`) atomically marks `used_at = NOW()`, hashes the new password with `scrypt`, and deletes all existing rows in `sessions` for that user so stolen sessions are logged out immediately.

### D. Creating, Verifying & Completing a Task (Gems + Streaks + Reminders)

1. User creates a task (`POST /api/tasks`):
   - If recurring, `generateOccurrenceDates()` expands upcoming dates and creates linked rows under `recurring_rules`.
   - If reminder offset is chosen (`e.g., 10 min before`), `syncTaskReminder()` calculates the exact UTC `trigger_at` time from the user's local timezone and stores a deduplicated record in `reminders`.
2. User completes a task (`PATCH /api/tasks/[id]`):
   - `evaluateTaskCompletionVerification()` checks verification rules (`attachment`, `note`, `activity_timer`, or `manual`).
   - `awardGemsIdempotent()` awards `1 / 2 / 3` Gems based on difficulty (`easy / medium / hard`) using a unique `dedupe_key` (`task_reward:<taskId>`) so un-completing and re-completing a task never awards duplicate Gems.
   - `evaluateUserStreak()` recalculates consecutive days with >= 1 completed task; if a past day was missed, it consumes 1 owned Streak Freeze (if available) or freezes the streak until cleared via `unfreezeUserStreakWithFine()` (₹5 ledger entry).

### E. Uploading & Downloading Private Attachments

1. Browser uploads a file (<= 5 MB; PNG, JPG, WEBP, PDF, TXT, MD) to `POST /api/upload`.
2. Server validates size & extension, generates a random UUID filename, and calls `saveUserAttachment()` (`src/lib/storage.ts`):
   - **Production**: Uploads to the **private Supabase Storage bucket `tasker-attachments`** at path `<userId>/<uuid>.<ext>` using `SUPABASE_SERVICE_ROLE_KEY`.
   - **Local Dev**: Writes to `data/uploads/<userId>/<uuid>.<ext>`.
3. Downloading `/api/attachments/<filename>` checks `requireAuthenticatedUser()`, strips directory traversal characters via `path.basename()`, and reads only `<auth.user.id>/<filename>`—users can never access another user's files.

### F. Automated Reminders & Weekly Reports

- On Vercel, [`vercel.json`](../vercel.json) invokes `/api/cron/reminders` with `Authorization: Bearer <CRON_SECRET>`.
- In addition, whenever a logged-in user checks notifications (`GET /api/notifications`), `processDueReminders()` catches up on any due reminders cleanly and deduplicates notifications via `reminder_id`.
- `processDueWeeklyReports()` checks users with `weekly_report_enabled = TRUE` on their chosen weekday, generates their 7-day productivity/Gem/habit summary, emails it via SMTP, and records `week_key` in `weekly_reports_log` to guarantee zero duplicate weekly emails.

---

## 4. Folder Map

- `src/app/` — Next.js pages (UI routes) and `api/` server route handlers
- `src/components/` — Reusable UI components, seasonal wrapper, modals, navigation
- `src/lib/` — Business logic, auth, security, email, storage, date/recurrence math, push, assistant
- `src/lib/db/` — `client.ts` (dual DB router), `postgres.ts` (PG schema & pool), `sqlite.ts` (local SQLite schema), `repository.ts` & `gamification-repo.ts`
- `supabase/migrations/` — PostgreSQL DDL + Row Level Security migrations
- `scripts/` — `migrate-sqlite-to-postgres.ts` (one-time DB migrator) and `reminder-worker.mjs`
- `tests/` — Vitest integration & unit test suite (`tests/seasona.test.ts`)
- `public/` — Static assets, seasonal backgrounds/icons, PWA manifest, and Service Worker (`sw.js`)
