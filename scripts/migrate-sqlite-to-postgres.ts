import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ensurePgSchema, getDatabaseUrl } from "../src/lib/db/postgres";

interface TableSpec {
  name: string;
  boolColumns: string[];
  conflictTarget: string;
}

// Foreign-key topological order matching 0001/0002/0003 & postgres.ts
const TABLES: TableSpec[] = [
  { name: "users", boolColumns: ["email_verified"], conflictTarget: "(id)" },
  { name: "profiles", boolColumns: [], conflictTarget: "(id)" },
  { name: "categories", boolColumns: ["is_default"], conflictTarget: "(id)" },
  { name: "recurring_rules", boolColumns: [], conflictTarget: "(id)" },
  { name: "tasks", boolColumns: ["is_break", "reward_claimed"], conflictTarget: "(id)" },
  { name: "reminders", boolColumns: [], conflictTarget: "(id)" },
  { name: "notifications", boolColumns: ["is_read"], conflictTarget: "(id)" },
  { name: "calendar_integrations", boolColumns: [], conflictTarget: "(id)" },
  {
    name: "user_preferences",
    boolColumns: [
      "easy_mode",
      "high_contrast",
      "reduced_motion",
      "sound_enabled",
      "desktop_notifications",
      "morning_summary_enabled",
      "evening_summary_enabled",
      "show_weather",
      "weekly_report_enabled",
    ],
    conflictTarget: "(id)",
  },
  { name: "daily_notes", boolColumns: ["is_pinned"], conflictTarget: "(id)" },
  { name: "productivity_records", boolColumns: [], conflictTarget: "(id)" },
  { name: "push_subscriptions", boolColumns: [], conflictTarget: "(id)" },
  { name: "daily_routines", boolColumns: ["is_active"], conflictTarget: "(id)" },
  { name: "sessions", boolColumns: ["remember_me"], conflictTarget: "(id)" },
  { name: "auth_tokens", boolColumns: [], conflictTarget: "(id)" },
  { name: "oauth_states", boolColumns: [], conflictTarget: "(state_hash)" },
  { name: "task_history", boolColumns: [], conflictTarget: "(id)" },
  { name: "user_streaks", boolColumns: ["is_frozen"], conflictTarget: "(id)" },
  { name: "streak_fines", boolColumns: [], conflictTarget: "(id)" },
  { name: "user_gems", boolColumns: [], conflictTarget: "(id)" },
  { name: "gem_transactions", boolColumns: [], conflictTarget: "(id)" },
  { name: "digital_activity_sessions", boolColumns: [], conflictTarget: "(id)" },
  { name: "friend_groups", boolColumns: [], conflictTarget: "(id)" },
  { name: "friend_group_members", boolColumns: ["share_stats"], conflictTarget: "(id)" },
  { name: "habits", boolColumns: ["is_active"], conflictTarget: "(id)" },
  { name: "habit_logs", boolColumns: [], conflictTarget: "(id)" },
  { name: "weekly_reports_log", boolColumns: [], conflictTarget: "(id)" },
];

function loadLocalEnv(): void {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

async function main() {
  loadLocalEnv();

  const databaseUrl = getDatabaseUrl();
  if (!databaseUrl) {
    console.error("ERROR: DATABASE_URL is not set. Add your Supabase PostgreSQL URL to .env.local or pass it in the environment.");
    process.exit(1);
  }

  const sqlitePath =
    process.env.SEASONA_DB_PATH || path.join(process.cwd(), "data", "seasona.db");
  if (!fs.existsSync(sqlitePath)) {
    console.error(`ERROR: Local SQLite database not found at ${sqlitePath}.`);
    process.exit(1);
  }

  console.log(`Opening SQLite source: ${sqlitePath}`);
  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });

  console.log("Ensuring PostgreSQL schema...");
  const pool = await ensurePgSchema();

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    for (const spec of TABLES) {
      const tableCheck = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(spec.name) as { name?: string } | undefined;
      if (!tableCheck) {
        console.log(`- Skipping missing SQLite table ${spec.name}`);
        continue;
      }

      const rows = sqlite.prepare(`SELECT * FROM ${spec.name}`).all() as Record<string, unknown>[];
      if (rows.length === 0) {
        console.log(`- ${spec.name}: 0 rows`);
        continue;
      }

      const boolSet = new Set(spec.boolColumns);
      let inserted = 0;

      for (const row of rows) {
        const cols = Object.keys(row);
        const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(", ");
        const values = cols.map((col) => {
          const val = row[col];
          if (boolSet.has(col) && val !== null && val !== undefined) {
            return Boolean(Number(val) === 1 || val === true || val === "true");
          }
          return val;
        });

        const res = await client.query(
          `INSERT INTO ${spec.name} (${cols.join(", ")})
           VALUES (${placeholders})
           ON CONFLICT DO NOTHING`,
          values,
        );
        inserted += res.rowCount ?? 0;
      }
      console.log(`- ${spec.name}: ${inserted}/${rows.length} rows migrated`);
    }

    await client.query("COMMIT");

    console.log("\nVerifying PostgreSQL row counts match or exceed SQLite:");
    for (const spec of TABLES) {
      const sqlExists = sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(spec.name) as { name?: string } | undefined;
      if (!sqlExists) continue;
      const srcCount = Number(
        (sqlite.prepare(`SELECT COUNT(*) as c FROM ${spec.name}`).get() as { c: number }).c,
      );
      const pgRes = await client.query(`SELECT COUNT(*)::int as c FROM ${spec.name}`);
      const dstCount = Number(pgRes.rows[0]?.c ?? 0);
      if (dstCount < srcCount) {
        throw new Error(
          `Integrity check failed on ${spec.name}: SQLite has ${srcCount} rows, PostgreSQL has ${dstCount}.`,
        );
      }
      if (srcCount > 0 || dstCount > 0) {
        console.log(`  OK ${spec.name}: SQLite=${srcCount}, Postgres=${dstCount}`);
      }
    }

    console.log("Migration and integrity verification completed cleanly.");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Migration rolled back due to error:", err);
    process.exit(1);
  } finally {
    client.release();
    sqlite.close();
    await pool.end();
  }
}

main();
