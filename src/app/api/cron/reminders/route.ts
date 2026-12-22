import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-helpers";
import { logOperationalEvent } from "@/lib/observability";
import { processDueReminders } from "@/lib/reminders";
import { processDueWeeklyReports } from "@/lib/db/gamification-repo";

function isAuthorizedCron(request: Request): boolean {
  const configuredSecret = process.env.CRON_SECRET?.trim() || "";
  const isPlaceholder =
    !configuredSecret || /^(replace-with|your[-_]|paste[-_])/i.test(configuredSecret);

  if (isPlaceholder) {
    const isProduction =
      process.env.VERCEL === "1" ||
      process.env.VERCEL_ENV === "production" ||
      process.env.NODE_ENV === "production";
    if (isProduction) {
      return false;
    }
    const host = (request.headers.get("host") || "").toLowerCase();
    return host.startsWith("localhost") || host.startsWith("127.0.0.1");
  }

  const expected = `Bearer ${configuredSecret}`;
  const authHeader = request.headers.get("authorization") || "";
  if (authHeader.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(authHeader, "utf8"), Buffer.from(expected, "utf8"));
}

export async function POST(request: Request) {
  if (!isAuthorizedCron(request)) {
    logOperationalEvent({
      category: "auth_failure",
      level: "warn",
      event: "cron_unauthorized",
      route: "/api/cron/reminders",
      status: 401,
    });
    return jsonError("Unauthorized cron trigger.", 401);
  }

  const startedAt = performance.now();
  try {
    const [result, weeklyReportsProcessed] = await Promise.all([
      processDueReminders(),
      processDueWeeklyReports(),
    ]);
    logOperationalEvent({
      category: "cron_job",
      level: "info",
      event: "cron_reminders_completed",
      route: "/api/cron/reminders",
      durationMs: performance.now() - startedAt,
      status: 200,
    });
    return NextResponse.json({
      ok: true,
      timestamp: new Date().toISOString(),
      ...result,
      weeklyReportsProcessed,
    });
  } catch (err) {
    logOperationalEvent({
      category: "cron_job",
      level: "error",
      event: "cron_reminders_failed",
      route: "/api/cron/reminders",
      durationMs: performance.now() - startedAt,
      status: 500,
      detail: err instanceof Error ? err.message : "Cron error",
    });
    return jsonError("Background reminder job failed.", 500);
  }
}

export async function GET(request: Request) {
  return POST(request);
}
