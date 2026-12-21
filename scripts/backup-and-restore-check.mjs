import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Isolated non-destructive backup & restore verification script.
 * Usage: node scripts/backup-and-restore-check.mjs [optional-source-sqlite-path]
 * Never writes to any production database or overwrites existing source files.
 */
async function main() {
  const sourceArg = process.argv[2];
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "tasker-backup-verify-"));

  try {
    let sourcePath = sourceArg ? path.resolve(sourceArg) : "";
    if (!sourcePath || !fs.existsSync(sourcePath)) {
      // Seed a representative isolated source database when no path is supplied
      sourcePath = path.join(tempRoot, "source-seed.db");
      const seedDb = new DatabaseSync(sourcePath);
      seedDb.exec(`
        CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE);
        CREATE TABLE tasks (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL);
        CREATE TABLE alarms (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL);
        CREATE TABLE habits (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL);
        CREATE TABLE daily_notes (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, content TEXT NOT NULL);
      `);
      seedDb.prepare("INSERT INTO users (id, email) VALUES (?, ?)").run("u-1", "backup@tasker.test");
      seedDb.prepare("INSERT INTO tasks (id, user_id, title) VALUES (?, ?, ?)").run("t-1", "u-1", "Verify backup integrity");
      seedDb.prepare("INSERT INTO alarms (id, user_id, title) VALUES (?, ?, ?)").run("a-1", "u-1", "Morning Alarm");
      seedDb.prepare("INSERT INTO habits (id, user_id, title) VALUES (?, ?, ?)").run("h-1", "u-1", "Read 10 pages");
      seedDb.prepare("INSERT INTO daily_notes (id, user_id, content) VALUES (?, ?, ?)").run("n-1", "u-1", "Isolated backup test");
      seedDb.close();
    }

    // 1. Read-only consistent SQLite backup copy (VACUUM INTO) into isolated backup file
    const backupFile = path.join(tempRoot, `backup-${Date.now()}.sqlite`);
    const srcDb = new DatabaseSync(sourcePath, { readOnly: true });
    srcDb.exec(`VACUUM INTO '${backupFile.replace(/'/g, "''")}'`);
    const tables = srcDb
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((r) => String(r.name));
    const expectedCounts = {};
    for (const tbl of tables) {
      const row = srcDb.prepare(`SELECT COUNT(*) AS c FROM "${tbl.replace(/"/g, "")}"`).get();
      expectedCounts[tbl] = Number(row?.c ?? 0);
    }
    srcDb.close();

    // 2. Record SHA-256 backup checksum & copy into isolated restore target
    const backupBytes = fs.readFileSync(backupFile);
    const checksum = crypto.createHash("sha256").update(backupBytes).digest("hex");

    const restoredPath = path.join(tempRoot, "restored-isolated.db");
    fs.copyFileSync(backupFile, restoredPath);
    const restoredChecksum = crypto
      .createHash("sha256")
      .update(fs.readFileSync(restoredPath))
      .digest("hex");
    assert.equal(restoredChecksum, checksum, "Backup checksum mismatch after copy");

    // 3. Verify integrity_check & exact table counts in restored DB
    const restoredDb = new DatabaseSync(restoredPath, { readOnly: true });
    const integrity = restoredDb.prepare("PRAGMA integrity_check").get();
    assert.equal(integrity?.integrity_check, "ok", "SQLite PRAGMA integrity_check failed");

    const restoredCounts = {};
    for (const tbl of tables) {
      const row = restoredDb.prepare(`SELECT COUNT(*) AS c FROM "${tbl.replace(/"/g, "")}"`).get();
      restoredCounts[tbl] = Number(row?.c ?? 0);
    }
    restoredDb.close();

    assert.deepEqual(restoredCounts, expectedCounts, "Restored table counts do not match backup source");
    console.log(
      JSON.stringify({
        ok: true,
        integrity: "ok",
        checksumSha256: checksum,
        verifiedTables: tables.length,
        counts: restoredCounts,
      }),
    );
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

await main();
