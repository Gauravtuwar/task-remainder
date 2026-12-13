import { ensurePgSchema, getDatabaseUrl } from "./postgres";
import { getDb } from "./sqlite";

export function isPostgresMode(): boolean {
  return Boolean(getDatabaseUrl());
}

export function dbBool(val: boolean): boolean | number {
  return isPostgresMode() ? Boolean(val) : val ? 1 : 0;
}

/**
 * Converts SQLite-style '?' placeholders (outside single-quoted literals) into
 * PostgreSQL '$1, $2, ...' positional parameters.
 */
function toPgPlaceholders(sql: string): string {
  let out = "";
  let index = 1;
  let inSingleQuote = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (inSingleQuote && sql[i + 1] === "'") {
        out += "'";
        i += 1;
      } else {
        inSingleQuote = !inSingleQuote;
      }
      continue;
    }
    if (ch === "?" && !inSingleQuote) {
      out += `$${index}`;
      index += 1;
    } else {
      out += ch;
    }
  }
  return out;
}

function normalizeRow(row: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!row) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = v instanceof Date ? v.toISOString() : v;
  }
  return out;
}

export async function dbGet<T = Record<string, unknown>>(
  sql: string,
  ...params: unknown[]
): Promise<T | undefined> {
  if (isPostgresMode()) {
    const pool = await ensurePgSchema();
    const res = await pool.query(toPgPlaceholders(sql), params);
    return normalizeRow(res.rows[0] as Record<string, unknown> | undefined) as T | undefined;
  }
  const db = getDb();
  const row = db
    .prepare(sql)
    .get(...(params as Array<string | number | null | Uint8Array>)) as
    | Record<string, unknown>
    | undefined;
  return row as T | undefined;
}

export async function dbAll<T = Record<string, unknown>>(
  sql: string,
  ...params: unknown[]
): Promise<T[]> {
  if (isPostgresMode()) {
    const pool = await ensurePgSchema();
    const res = await pool.query(toPgPlaceholders(sql), params);
    return res.rows.map(
      (r) => normalizeRow(r as Record<string, unknown>) as T,
    );
  }
  const db = getDb();
  return db
    .prepare(sql)
    .all(...(params as Array<string | number | null | Uint8Array>)) as T[];
}

export async function dbRun(
  sql: string,
  ...params: unknown[]
): Promise<{ changes: number }> {
  if (isPostgresMode()) {
    const pool = await ensurePgSchema();
    const res = await pool.query(toPgPlaceholders(sql), params);
    return { changes: Number(res.rowCount ?? 0) };
  }
  const db = getDb();
  const res = db
    .prepare(sql)
    .run(...(params as Array<string | number | null | Uint8Array>));
  return { changes: Number(res.changes ?? 0) };
}
