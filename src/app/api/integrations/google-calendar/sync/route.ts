import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { listTasks } from "@/lib/db/repository";
import { syncTasksToGoogleCalendar } from "@/lib/google-calendar";

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser(request);
  if ("response" in auth) return auth.response;

  const tasks = await listTasks(auth.user.id, {
    filter: "pending",
    timezone: auth.user.profile.timezone,
  });

  const result = await syncTasksToGoogleCalendar(auth.user.id, tasks);
  if (result.error) {
    return jsonError(result.error, 400, { syncedCount: result.syncedCount });
  }

  return NextResponse.json({
    message: `Synced ${result.syncedCount} upcoming tasks to Google Calendar.`,
    syncedCount: result.syncedCount,
  });
}
