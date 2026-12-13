import type { TaskRecord } from "@/types/seasona";
import { zonedWallClockToUtc } from "./dates";
import { getGoogleCalendarTokens, markGoogleSyncResult } from "./db/repository";
import { getAppOrigin } from "./security";

export function isGoogleCalendarConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function buildGoogleCalendarAuthUrl(state: string, requestUrl?: string): string {
  const origin = getAppOrigin(requestUrl);
  const redirectUri = `${origin}/api/integrations/google-calendar/callback`;
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID || "",
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/calendar.events",
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export async function exchangeGoogleCalendarCode(code: string, requestUrl?: string) {
  const origin = getAppOrigin(requestUrl);
  const redirectUri = `${origin}/api/integrations/google-calendar/callback`;
  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID || "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Google token exchange failed: ${errText}`);
  }
  return resp.json() as Promise<{
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
  }>;
}

export async function syncTasksToGoogleCalendar(
  userId: string,
  tasks: TaskRecord[],
): Promise<{ syncedCount: number; error?: string }> {
  if (!isGoogleCalendarConfigured()) {
    return {
      syncedCount: 0,
      error: "Google Calendar OAuth credentials (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET) are not configured.",
    };
  }
  const tokens = await getGoogleCalendarTokens(userId);
  if (!tokens?.accessToken) {
    return {
      syncedCount: 0,
      error: "Google Calendar is not connected. Authorize Google Calendar first.",
    };
  }

  let syncedCount = 0;
  try {
    const pendingTasks = tasks.filter((t) => t.status === "pending").slice(0, 25);
    for (const task of pendingTasks) {
      const startUtc = zonedWallClockToUtc(
        task.scheduledDate,
        task.startTime || "09:00",
        task.timezone || "UTC",
      );
      const endUtc = task.endTime
        ? zonedWallClockToUtc(task.scheduledDate, task.endTime, task.timezone || "UTC")
        : new Date(startUtc.getTime() + 30 * 60_000);

      const eventPayload = {
        summary: task.title,
        description: `${task.description}\n\n[TASKER • ${task.categoryName} • Priority: ${task.priority}]`.trim(),
        start: task.startTime
          ? { dateTime: startUtc.toISOString(), timeZone: task.timezone || "UTC" }
          : { date: task.scheduledDate },
        end: task.startTime
          ? { dateTime: endUtc.toISOString(), timeZone: task.timezone || "UTC" }
          : { date: task.scheduledDate },
      };

      const url = task.googleEventId
        ? `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(tokens.calendarId)}/events/${encodeURIComponent(task.googleEventId)}`
        : `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(tokens.calendarId)}/events`;

      const res = await fetch(url, {
        method: task.googleEventId ? "PATCH" : "POST",
        headers: {
          Authorization: `Bearer ${tokens.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(eventPayload),
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`Google Calendar API returned ${res.status}: ${text}`);
      }
      syncedCount += 1;
    }

    await markGoogleSyncResult(userId, null);
    return { syncedCount };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Failed to sync with Google Calendar.";
    await markGoogleSyncResult(userId, msg);
    return { syncedCount, error: msg };
  }
}
