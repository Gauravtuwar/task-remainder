import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-helpers";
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
    return jsonError("Unauthorized cron trigger.", 401);
  }

  const result = await processDueReminders();
  const weeklyReportsProcessed = await processDueWeeklyReports();
  return NextResponse.json({
    ok: true,
    timestamp: new Date().toISOString(),
    ...result,
    weeklyReportsProcessed,
  });
}

export async function GET(request: Request) {
  return POST(request);
}
