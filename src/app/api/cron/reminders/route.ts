import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-helpers";
import { processDueReminders } from "@/lib/reminders";
import { processDueWeeklyReports } from "@/lib/db/gamification-repo";

function isAuthorizedCron(request: Request): boolean {
  const configuredSecret = process.env.CRON_SECRET;
  if (!configuredSecret) {
    // Allow local worker on localhost when CRON_SECRET is unset
    const host = request.headers.get("host") || "";
    return host.startsWith("localhost") || host.startsWith("127.0.0.1");
  }
  const authHeader = request.headers.get("authorization") || "";
  return authHeader === `Bearer ${configuredSecret}`;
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
