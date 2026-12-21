import { NextResponse } from "next/server";
import { dbGet, isPostgresMode } from "@/lib/db/client";
import { logOperationalEvent } from "@/lib/observability";

export async function GET() {
  const startedAt = performance.now();
  let databaseConnected = false;

  try {
    const ping = await dbGet<{ ok: number }>("SELECT 1 AS ok");
    databaseConnected = Number(ping?.ok) === 1;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Database ping failed";
    logOperationalEvent({
      category: "db_error",
      level: "error",
      event: "health_ping_failed",
      route: "/api/health",
      status: 503,
      detail: msg,
    });
  }

  const dbLatencyMs = Math.round(performance.now() - startedAt);
  if (databaseConnected && dbLatencyMs >= 800) {
    logOperationalEvent({
      category: "slow_endpoint",
      level: "warn",
      event: "slow_db_health",
      route: "/api/health",
      durationMs: dbLatencyMs,
    });
  }

  return NextResponse.json(
    {
      status: databaseConnected ? "ok" : "degraded",
      databaseConnected,
      databaseMode: isPostgresMode() ? "postgresql" : "sqlite",
      dbLatencyMs,
      timestamp: new Date().toISOString(),
    },
    {
      status: databaseConnected ? 200 : 503,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
