# TASKER — Plan with purpose. Stay in sync. Make every day count.

TASKER (evolved from SEASONA) is a full-stack, responsive daily planner, calendar, habit tracker, and life-management Progressive Web App (PWA) designed to be intuitive and calm for children, students, working professionals, parents, and senior citizens alike.

---

## Table of Contents

1. [Features](#features)
2. [Technology Stack](#technology-stack)
3. [Architecture Overview](#architecture-overview)
4. [Frontend Explanation](#frontend-explanation)
5. [Backend Explanation](#backend-explanation)
6. [Database Architecture](#database-architecture)
7. [Authentication Workflow](#authentication-workflow)
8. [Google OAuth Workflow](#google-oauth-workflow)
9. [Gmail SMTP Workflow](#gmail-smtp-workflow)
10. [File Storage](#file-storage)
11. [GitHub Integration](#github-integration)
12. [Vercel Hosting](#vercel-hosting)
13. [Environment Variables](#environment-variables)
14. [Local Installation](#local-installation)
15. [Production Deployment Instructions](#production-deployment-instructions)
16. [API Structure](#api-structure)
17. [Security Measures](#security-measures)
18. [Troubleshooting Guide](#troubleshooting-guide)

---

## Features

- **Automatic Seasonal Design System (4 Themes)**:
  - **Summer**, **Monsoon**, **Winter**, and **Spring** themes with regional calendar support (`auto`, `indian`, `northern`, `southern`) and manual selection.
  - Adapts colors, surfaces, ambiance, seasonal greetings, and seasonal background videos across Landing, Login/Signup, Dashboard, Calendar, Notifications, and Settings.
- **Complete Task Management & Recurrence**:
  - Create, edit, delete, complete, and reopen tasks with priorities (`low`, `medium`, `high`, `urgent`), 8 categories, start/end times, conflict detection, notes, templates, Focus Mode timer, and file attachments.
  - Recurring schedules (`daily`, `weekdays`, `weekends`, `weekly`, `monthly`, `yearly`, `custom`) with edit/delete scopes (`this_only`, `this_and_future`, `entire_series`).
- **Smart Verification, Gems & Streak Protection**:
  - Difficulty-based Gems (`Easy = 1`, `Medium = 2`, `Hard = 3`) with idempotent reward ledger (`gem_transactions`) preventing duplicate claims.
  - Verification rules (`manual`, `attachment`, `activity_timer`, `note`).
  - Daily 1-task fire streak tracker with freeze detection, ₹5 unfreeze fine ledger (`streak_fines`), and Streak Freeze redemption (`10 Gems`).
- **Digital Activity Tracking**:
  - Focused session timer (`/api/activities`) with anti-idle heartbeat verification so passive open tabs do not farm Gems.
- **Smart Reminders, Sound & Web Push**:
  - Database-backed `reminders` table with deduplication (`dedupe_key`), Web Audio notification chimes, snooze (`5m`, `15m`, `30m`), reschedule, Tomorrow, Skip, Service Worker (`public/sw.js`), Web Push (`VAPID`), and scheduled `/api/cron/reminders`.
- **Interactive Calendar & External Sync**:
  - Monthly, Weekly, Daily, and Agenda views with pointer drag-and-drop rescheduling.
  - Standard `.ics` export/import, private `.ics` feed URL for Apple Calendar, and optional Google Calendar OAuth sync.
- **Habit Tracker, Friends Leaderboard, AI Voice Assistant & Weekly Reports**:
  - Dedicated Habit Tracker (`/habits`) with daily/weekly consistency stats and habit reminders.
  - Private Friend Groups (`/api/social/groups`) using invite/referral codes with verified activity leaderboards and privacy toggles.
  - Built-in AI Assistant (`/api/assistant`) for voice/text commands (`Add a coding task for tomorrow`, `How many Gems do I have?`, schedule generation).
  - Automated weekly productivity reports (`/api/reports/weekly`) delivered via SMTP with duplicate-week guards.
  - Minimal Home Screen Widget view (`/widget` & `/api/widget`).
- **Accessibility**:
  - Easy Mode (larger typography and hit targets), High Contrast mode, Font Scale selector, Reduced Motion toggle, and keyboard-accessible dialogs.

---

## Technology Stack

- **Framework**: Next.js 16.5 (App Router), React 19, TypeScript 5
- **Styling & UI**: Tailwind CSS v4, Lucide Icons, Motion, Three.js / React Three Fiber
- **Backend Runtime**: Next.js Route Handlers (Node.js runtime)
- **Database**:
  - **Local development**: SQLite (`node:sqlite` / `DatabaseSync`) at `data/seasona.db`
  - **Production**: Supabase PostgreSQL via `pg` connection pool (`DATABASE_URL`)
- **File Storage**:
  - **Production**: Private Supabase Storage bucket (`tasker-attachments`)
  - **Local fallback**: User-scoped local storage (`data/uploads/<userId>/`)
- **Email Delivery**: Nodemailer over Gmail SMTP (`STARTTLS` on port `587`)
- **Push Notifications**: `web-push` (VAPID) + Service Worker
- **Validation & Testing**: Zod, Vitest, ESLint
- **Hosting**: Vercel

---

## Architecture Overview

See [`docs/PROJECT_ARCHITECTURE.md`](docs/PROJECT_ARCHITECTURE.md) for a beginner-friendly walkthrough of the full request, authentication, database, storage, and reminder data flows.

```text
Browser / PWA Client
  ├── Next.js App Router Pages (/dashboard, /calendar, /tasks, /habits, /notes, /insights, /settings, /login, /signup, /forgot-password, /reset-password, /widget)
  └── Next.js API Route Handlers (/api/*)
        ├── Session & Auth Verification (src/lib/auth.ts, src/lib/security.ts)
        ├── Async DB Abstraction Layer (src/lib/db/client.ts)
        │     ├── When DATABASE_URL is set ──▶ PostgreSQL Pool (src/lib/db/postgres.ts ──▶ Supabase Postgres)
        │     └── When DATABASE_URL is unset ─▶ SQLite (src/lib/db/sqlite.ts ──▶ data/seasona.db)
        ├── File Storage Adapter (src/lib/storage.ts ──▶ Supabase Storage OR local disk)
        └── External Services (Google OAuth 2.0, Gmail SMTP via Nodemailer, Web Push VAPID, Google Calendar)
```

---

## Frontend Explanation

- Built under `src/app/` and `src/components/` using React 19 and Tailwind CSS v4.
- Uses **Providers** (`SeasonProvider` / shared app shell) to apply seasonal styling, fonts, Easy Mode, Reduced Motion, High Contrast, and notification sound controls globally without duplicating UI state.
- Communicates exclusively with `/api/*` HTTP endpoints over same-origin `fetch` calls with cookie-based sessions—no database credentials or secret keys ever reach browser bundles.

---

## Backend Explanation

- Implemented as Next.js App Router API routes under `src/app/api/**`.
- Every protected route verifies the signed HTTP-only session cookie via `requireAuthenticatedUser()` (`src/lib/api-helpers.ts`), validates request payloads using Zod schemas (`src/lib/validation.ts`), and scopes every query explicitly by `user_id = auth.user.id`.
- Repositories live in `src/lib/db/repository.ts` and `src/lib/db/gamification-repo.ts`, both built on top of `src/lib/db/client.ts` (`dbGet`, `dbAll`, `dbRun`, `dbBool`).

---

## Database Architecture

- **Schema Initialization**:
  - PostgreSQL migrations live in [`supabase/migrations/`](supabase/migrations/):
    - `0001_initial_schema.sql`: Core relational schema + Row Level Security (`auth.uid()`) policies
    - `0002_expansion_features.sql`: Gems, digital activities, friend groups, habits, weekly reports
    - `0003_production_auth_and_storage.sql`: Custom auth tables (`sessions`, `auth_tokens`, `oauth_states`), streak freeze columns, and private storage bucket policies
  - `src/lib/db/postgres.ts` also runs `ensurePgSchema()` idempotently on cold start when `DATABASE_URL` is configured.
- **27 Core Tables**: `users`, `profiles`, `categories`, `recurring_rules`, `tasks`, `reminders`, `notifications`, `calendar_integrations`, `user_preferences`, `daily_notes`, `productivity_records`, `push_subscriptions`, `daily_routines`, `sessions`, `auth_tokens`, `oauth_states`, `task_history`, `user_streaks`, `streak_fines`, `user_gems`, `gem_transactions`, `digital_activity_sessions`, `friend_groups`, `friend_group_members`, `habits`, `habit_logs`, `weekly_reports_log`.
- **SQLite to PostgreSQL Migration**: Run `npm run db:migrate` (`scripts/migrate-sqlite-to-postgres.ts`) to copy existing local users, passwords, tasks, habits, Gems, streaks, and preferences into Supabase Postgres while preserving UUIDs and relationships.

---

## Authentication Workflow

1. **Email/Password Signup (`/api/auth/signup`)**:
   - Validates input with Zod, enforces unique lowercase emails, hashes passwords with per-user random salt using Node `crypto.scryptSync`.
   - Creates default profile, preferences, 8 categories, Gems row, and Apple ICS feed token.
   - Generates a random email verification token (`auth_tokens` stores only SHA-256 `token_hash`), creates an HTTP-only `seasona_session` cookie (`secure` automatically enabled on HTTPS requests), and stores `hash(rawToken)` in `sessions`.
2. **Email/Password Login (`/api/auth/login`)**:
   - Rate-limited per IP, verifies `scrypt` hash with constant-time comparison (`crypto.timingSafeEqual`), creates session cookie (2 days default, 30 days with Remember Me).
3. **Logout (`/api/auth/logout`)**:
   - Deletes session row from `sessions` and clears cookie.

---

## Google OAuth Workflow

1. User clicks **Continue with Google** on `/login` or `/signup`, hitting `GET /api/auth/google`.
2. Server generates an HMAC-SHA256 signed state parameter (`createSignedOAuthState`), persists a hashed single-use entry in `oauth_states` (`15m` TTL), sets short-lived HTTP-only cookies, and redirects to Google's official OAuth 2.0 consent screen (`prompt=select_account`).
3. Google redirects back to `GET /api/auth/google/callback` with `code` and `state`.
4. Server verifies the HMAC signature and consumes the single-use record from `oauth_states`, exchanges `code` for tokens at `https://oauth2.googleapis.com/token`, fetches verified profile info from `https://www.googleapis.com/oauth2/v3/userinfo`, links or creates the user in `findOrCreateGoogleUser` (preserving existing tasks/Gems without duplicates), creates an authenticated session, and redirects to `/dashboard`.

---

## Gmail SMTP Workflow

1. Transactional emails (`src/lib/email.ts`) use **Nodemailer** configured for SMTP with **STARTTLS** (`port: 587`, `secure: false`, `requireTLS: true`).
2. **Forgot Password (`/api/auth/forgot-password`)**:
   - Rate-limited per IP and per email address.
   - Always returns a generic confirmation message to prevent email enumeration.
   - When an account matches, previous unused reset tokens for that user are invalidated, a new cryptographic token (`30-minute` expiry, SHA-256 hashed in `auth_tokens`) is generated, and a TASKER-branded reset link (`${origin}/reset-password?token=...`) is sent via Gmail SMTP.
3. **Reset Password (`/api/auth/reset-password`)**:
   - Atomically consumes the single-use token, updates the `scrypt` password hash, and revokes all active user sessions in `sessions`.

---

## File Storage

- Evidence & task attachments are uploaded via `POST /api/upload` and downloaded via `GET /api/attachments/[file]`, handled by `src/lib/storage.ts`.
- **Restrictions**: Maximum `5 MB`; extensions restricted to `.png`, `.jpg`, `.jpeg`, `.webp`, `.pdf`, `.txt`, `.md`; filenames stripped via `path.basename` and stored under randomized UUID filenames.
- **Isolation**: Every attachment is stored and retrieved under `${userId}/${storedName}`. Requests always scope reads to the currently authenticated `auth.user.id` and include `X-Content-Type-Options: nosniff`.
- **Backends**: Uses the private Supabase Storage bucket `tasker-attachments` when `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set, falling back to `data/uploads/<userId>/` for local development.

---

## Repository & Hosting

- **GitHub Repository**: [https://github.com/Gauravtuwar/task-remainder](https://github.com/Gauravtuwar/task-remainder)
- **Vercel Team / Scope**: `https://vercel.com/gauravtuwars-projects` (project: `task-remainder`)
- **Live Production URL**: [https://task-remainder-puce.vercel.app](https://task-remainder-puce.vercel.app)

---

## GitHub Integration & Antigravity Update Workflow

- Repository ignores `.env*` (except `.env.example`), `data/`, `node_modules/`, `.next/`, `.vercel/`, and `public/uploads/` via [`.gitignore`](.gitignore).
- Never commit `.env.local` or secrets.
- **Standard Antigravity → GitHub → Vercel workflow**:
  ```bash
  git status
  npm run lint
  npm test
  npm run build
  git add <files>
  git commit -m "Describe update"
  git push origin main
  ```
  Every push to `main` triggers an automatic Vercel production deployment when linked to GitHub.

---

## Vercel Hosting

- Deployed as a Next.js App Router project on Vercel.
- [`vercel.json`](vercel.json) schedules daily automated invocations of `/api/cron/reminders` (protected by `Authorization: Bearer <CRON_SECRET>`).
- Dynamic origin detection (`getRequestOrigin` / `getAppOrigin`) honors `x-forwarded-host`, `x-forwarded-proto`, and `NEXT_PUBLIC_APP_URL` so OAuth callbacks and email reset links automatically point to the live HTTPS domain.

---

## Environment Variables

Copy [`.env.example`](.env.example) to `.env.local` for local setup or configure these exact names in Vercel Project Settings (never commit real values):

| Variable | Purpose | Required in Production |
| --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | Canonical HTTPS base URL of the deployed site | Yes |
| `SESSION_SECRET` | Random 32+ char key for HMAC OAuth state & token encryption | Yes |
| `DATABASE_URL` | Supabase PostgreSQL connection string (`pg` driver) | Yes |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | Yes (for Storage) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase public anon key | Recommended |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key for private `tasker-attachments` Storage | Yes (for Storage) |
| `GOOGLE_CLIENT_ID` | Google Cloud OAuth 2.0 Web Client ID | Yes (for Google Login/Sync) |
| `GOOGLE_CLIENT_SECRET` | Google Cloud OAuth 2.0 Client Secret | Yes (for Google Login/Sync) |
| `SMTP_HOST` | SMTP host (`smtp.gmail.com`) | Yes (for real emails) |
| `SMTP_PORT` | SMTP port (`587`) | Yes (for real emails) |
| `SMTP_USER` | Gmail sender address | Yes (for real emails) |
| `SMTP_PASS` | 16-character Google App Password | Yes (for real emails) |
| `SMTP_FROM` | Sender header (`TASKER <email>`) | Yes (for real emails) |
| `CRON_SECRET` | Bearer secret securing `/api/cron/reminders` | Yes |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Public VAPID key for Web Push | Optional |
| `VAPID_PRIVATE_KEY` | Private VAPID key for Web Push | Optional |
| `VAPID_SUBJECT` | Contact URI (`mailto:...`) for Web Push | Optional |

---

## Local Installation

Requires **Node.js 22+** (uses built-in `node:sqlite` for zero-config local database mode).

```bash
npm install
cp .env.example .env.local
# Edit .env.local with your local credentials as needed
npm run dev
```

Visit `http://localhost:3000`.

### Quality Checks

```bash
npm run lint
npm test
npm run build
```

---

## Production Deployment Instructions

1. **Supabase Setup**:
   - Create a Supabase project.
   - Run [`supabase/migrations/0001_initial_schema.sql`](supabase/migrations/0001_initial_schema.sql), [`0002_expansion_features.sql`](supabase/migrations/0002_expansion_features.sql), and [`0003_production_auth_and_storage.sql`](supabase/migrations/0003_production_auth_and_storage.sql) (or allow `ensurePgSchema()` to initialize tables automatically via `DATABASE_URL`).
   - Copy your Postgres connection URI (`DATABASE_URL`) and Supabase API keys (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`).
   - Optional: run `npm run db:migrate` once locally with `DATABASE_URL` set in `.env.local` to transfer existing local SQLite accounts/tasks to Supabase PostgreSQL.
2. **Vercel Setup**:
   - Connect your GitHub repository to Vercel (`main` production branch).
   - Add all environment variables listed above in Vercel Project Settings (Production & Preview).
3. **Google Cloud OAuth Authorized URIs**:
   - In Google Cloud Console -> Credentials -> Web OAuth Client:
     - **Authorized JavaScript origins**: `https://your-vercel-domain.vercel.app` (and `http://localhost:3000` for dev)
     - **Authorized redirect URIs**:
       - `https://your-vercel-domain.vercel.app/api/auth/google/callback`
       - `https://your-vercel-domain.vercel.app/api/integrations/google-calendar/callback`

---

## API Structure

- **Auth & Account**: `/api/auth/signup`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/me`, `/api/auth/google`, `/api/auth/google/callback`, `/api/auth/forgot-password`, `/api/auth/reset-password`, `/api/auth/verify-email`, `/api/auth/change-password`, `/api/account`, `/api/preferences`
- **Tasks & Calendar**: `/api/tasks`, `/api/tasks/[id]`, `/api/tasks/[id]/action`, `/api/calendar/export`, `/api/calendar/import`, `/api/calendar/feed/[token]`, `/api/integrations/calendar`, `/api/integrations/google-calendar/*`
- **Gamification, Habits & Social**: `/api/streak`, `/api/streak/unfreeze`, `/api/gems`, `/api/activities`, `/api/activities/[id]`, `/api/habits`, `/api/habits/[id]`, `/api/social/groups`, `/api/social/groups/[id]`
- **Productivity, Reminders & Media**: `/api/routines`, `/api/routines/[id]`, `/api/notes`, `/api/notes/[id]`, `/api/notifications`, `/api/notifications/[id]`, `/api/push/subscribe`, `/api/cron/reminders`, `/api/insights`, `/api/reports/weekly`, `/api/assistant`, `/api/widget`, `/api/upload`, `/api/attachments/[file]`, `/api/weather`

---

## Security Measures

- Per-user salted `scrypt` password hashing (`N=16384`) + `timingSafeEqual` verification.
- SHA-256 hashed session tokens (`sessions`), auth reset/verify tokens (`auth_tokens`), and single-use OAuth states (`oauth_states`) stored in DB—raw tokens never persist in the DB.
- HTTP-only, `SameSite=Lax`, environment-aware `Secure` cookies.
- Same-origin CSRF validation (`verifySameOriginRequest`) on mutating auth endpoints.
- AES-256-GCM encryption at rest for stored Google Calendar OAuth tokens.
- Per-IP and per-email in-memory rate limiting on login, signup, forgot-password, and reset endpoints.
- Strict `user_id` scoping on every DB query and private attachment download; parameterized queries (`$1..$N` / `?`) prevent SQL injection.
- Server-only secrets never prefixed with `NEXT_PUBLIC_`.

---

## Troubleshooting Guide

- **`Google OAuth is not configured yet`**: Verify `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set without quotes or masked `****` characters, then restart the server or redeploy.
- **`redirect_uri_mismatch` on Google login**: Ensure `https://<your-domain>/api/auth/google/callback` is listed verbatim in Google Cloud Console Authorized Redirect URIs and `NEXT_PUBLIC_APP_URL` matches your domain.
- **Forgot Password email fails (`535` / SMTP error)**: Use Gmail **App Passwords** (`16` characters, 2-Step Verification enabled on Google Account) with `SMTP_HOST=smtp.gmail.com` and `SMTP_PORT=587`.
- **Vercel SQLite / data not persisting**: Confirm `DATABASE_URL` is configured in Vercel Environment Variables so TASKER connects to Supabase PostgreSQL instead of ephemeral local SQLite.
- **Attachment returns 404 after Vercel redeploy**: Ensure `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set on Vercel so uploads store in the private `tasker-attachments` bucket.
