import { dbGet, dbRun } from "./db/client";

interface Bucket {
  count: number;
  resetAt: number;
}

const MAX_IN_MEMORY_BUCKETS = 5_000;
const buckets = new Map<string, Bucket>();
let fallbackWarned = false;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  backend: "database" | "memory";
}

function pruneInMemoryBuckets(now: number): void {
  for (const [k, b] of buckets.entries()) {
    if (b.resetAt <= now) buckets.delete(k);
  }
  while (buckets.size >= MAX_IN_MEMORY_BUCKETS) {
    const firstKey = buckets.keys().next().value;
    if (firstKey === undefined) break;
    buckets.delete(firstKey);
  }
}

export function checkRateLimit(
  key: string,
  limit = 30,
  windowMs = 60_000,
): RateLimitResult {
  const now = Date.now();
  const existing = buckets.get(key);

  if (!existing || existing.resetAt <= now) {
    if (!existing && buckets.size >= MAX_IN_MEMORY_BUCKETS) {
      pruneInMemoryBuckets(now);
    }
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return {
      allowed: true,
      remaining: Math.max(0, limit - 1),
      retryAfterSeconds: 0,
      backend: "memory",
    };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      backend: "memory",
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, limit - existing.count),
    retryAfterSeconds: 0,
    backend: "memory",
  };
}

export async function checkRateLimitPersistent(
  key: string,
  limit = 30,
  windowMs = 60_000,
): Promise<RateLimitResult> {
  const now = Date.now();
  const nextResetAt = now + windowMs;
  const safeKey = key.slice(0, 220);

  try {
    const row = await dbGet<{ count: number | string; reset_at: number | string }>(
      `INSERT INTO rate_limits (bucket_key, count, reset_at)
       VALUES (?, 1, ?)
       ON CONFLICT(bucket_key) DO UPDATE SET
         count = CASE WHEN rate_limits.reset_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
         reset_at = CASE WHEN rate_limits.reset_at <= ? THEN ? ELSE rate_limits.reset_at END
       RETURNING count, reset_at`,
      safeKey,
      nextResetAt,
      now,
      now,
      nextResetAt,
    );

    if (Math.random() < 0.02) {
      await dbRun("DELETE FROM rate_limits WHERE reset_at <= ?", now).catch(() => undefined);
    }

    const count = Number(row?.count ?? 1);
    const resetAt = Number(row?.reset_at ?? nextResetAt);
    if (count > limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
        backend: "database",
      };
    }

    return {
      allowed: true,
      remaining: Math.max(0, limit - count),
      retryAfterSeconds: 0,
      backend: "database",
    };
  } catch (err) {
    if (!fallbackWarned) {
      fallbackWarned = true;
      const msg = err instanceof Error ? err.message : "DB error";
      console.warn(
        `[TASKER RateLimit Warning] Persistent rate-limit store unavailable (${msg}); using bounded per-instance memory fallback.`,
      );
    }
    return checkRateLimit(safeKey, limit, windowMs);
  }
}

export function getClientIp(request: Request): string {
  const vercelIp = request.headers.get("x-vercel-forwarded-for");
  if (vercelIp) return vercelIp.split(",")[0].trim().slice(0, 64);
  const cfIp = request.headers.get("cf-connecting-ip");
  if (cfIp) return cfIp.trim().slice(0, 64);
  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp.trim().slice(0, 64);
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim().slice(0, 64);
  return "127.0.0.1";
}
