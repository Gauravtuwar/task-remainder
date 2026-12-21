# TASKER Backup & Recovery Procedures

## 1. Automated Production Backups (Supabase PostgreSQL)
- Primary production data (`tasker-production`) runs on managed Supabase PostgreSQL.
- Daily automated database snapshots (and Point-in-Time Recovery when enabled on paid Supabase tiers) protect users, profiles, tasks, recurring rules, alarms, habits, streaks, Gems, notes, routines, plans, notifications, and active sessions.
- Never store unencrypted database dumps or `.env*` secrets inside the Git repository.

## 2. Logical Database Backup (`pg_dump`)
Run from a trusted admin workstation with `DATABASE_URL` exported in a secure shell (never committed):

```bash
pg_dump --format=custom --no-owner --no-acl "$DATABASE_URL" -f "tasker-backup-$(date +%Y%m%d-%H%M%S).dump"
```

Store backup files in encrypted, private storage (restricted ACL, never public buckets or Git).

## 3. Isolated Recovery Verification (Non-Destructive)
Before touching production during an incident:
1. Provision a **fresh, isolated staging PostgreSQL database or local SQLite sandbox**.
2. Restore the dump into the isolated target:
   ```bash
   pg_restore --clean --if-exists --no-owner --no-acl --dbname="$STAGING_DATABASE_URL" tasker-backup.dump
   ```
3. Run integrity verification (`scripts/backup-and-restore-check.mjs` for SQLite/export checks or row-count + foreign-key verification queries on staging):
   - Confirm row counts across `users`, `tasks`, `alarms`, `habits`, `daily_notes`, `gem_transactions`, `user_streaks`, and `sessions`.
   - Test `/api/health` and login authentication against the restored staging instance before promoting or re-pointing DNS/env vars.

## 4. Per-User Self-Service Export
Authenticated users can export their own tasks and data anytime from **Settings** (`/api/calendar/export?format=json`, `format=csv`, or `format=ics`).
