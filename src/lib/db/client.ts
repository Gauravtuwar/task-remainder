import { ensurePgSchema, getDatabaseUrl } from "./postgres";
import { getDb } from "./sqlite";

const globalForSqliteTx = globalThis as unknown as {
  __taskerSqliteTxQueue?: Promise<void>;
};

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

export interface DbExecutor {
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): Promise<T[]>;
  run(sql: string, ...params: unknown[]): Promise<{ changes: number }>;
}

export async function withDbTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
  if (isPostgresMode()) {
    const pool = await ensurePgSchema();
    const client = await pool.connect();
    const tx: DbExecutor = {
      async get<R = Record<string, unknown>>(sql: string, ...params: unknown[]) {
        const res = await client.query(toPgPlaceholders(sql), params);
        return normalizeRow(res.rows[0] as Record<string, unknown> | undefined) as R | undefined;
      },
      async all<R = Record<string, unknown>>(sql: string, ...params: unknown[]) {
        const res = await client.query(toPgPlaceholders(sql), params);
        return res.rows.map((r) => normalizeRow(r as Record<string, unknown>) as R);
      },
      async run(sql: string, ...params: unknown[]) {
        const res = await client.query(toPgPlaceholders(sql), params);
        return { changes: Number(res.rowCount ?? 0) };
      },
    };
    try {
      await client.query("BEGIN");
      const result = await fn(tx);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  const runSqliteTx = async (): Promise<T> => {
    const db = getDb();
    const tx: DbExecutor = {
      async get<R = Record<string, unknown>>(sql: string, ...params: unknown[]) {
        const row = db
          .prepare(sql)
          .get(...(params as Array<string | number | null | Uint8Array>)) as
          | Record<string, unknown>
          | undefined;
        return row as R | undefined;
      },
      async all<R = Record<string, unknown>>(sql: string, ...params: unknown[]) {
        return db
          .prepare(sql)
          .all(...(params as Array<string | number | null | Uint8Array>)) as R[];
      },
      async run(sql: string, ...params: unknown[]) {
        const res = db
          .prepare(sql)
          .run(...(params as Array<string | number | null | Uint8Array>));
        return { changes: Number(res.changes ?? 0) };
      },
    };

    db.exec("BEGIN IMMEDIATE;");
    try {
      const result = await fn(tx);
      db.exec("COMMIT;");
      return result;
    } catch (err) {
      try {
        db.exec("ROLLBACK;");
      } catch {
        // ignore if already rolled back
      }
      throw err;
    }
  };

  const prev = globalForSqliteTx.__taskerSqliteTxQueue ?? Promise.resolve();
  let release!: () => void;
  globalForSqliteTx.__taskerSqliteTxQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await runSqliteTx();
  } finally {
    release();
  }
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
