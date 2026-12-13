/**
 * SEASONA Background Reminder Worker
 * Polls /api/cron/reminders on an interval for persistent backend delivery
 * even when no browser tab is open.
 */

const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
const cronSecret = process.env.CRON_SECRET || "";
const intervalMs = Number(process.env.REMINDER_POLL_MS || 30_000);

async function tick() {
  try {
    const headers = {};
    if (cronSecret) {
      headers.Authorization = `Bearer ${cronSecret}`;
    }
    const res = await fetch(`${baseUrl}/api/cron/reminders`, {
      method: "POST",
      headers,
    });
    const data = await res.json();
    if (data.deliveredNotifications > 0) {
      console.log(
        `[${new Date().toISOString()}] Delivered ${data.deliveredNotifications} reminder(s), ${data.pushSent} push notification(s).`,
      );
    }
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Reminder worker tick failed:`, err.message);
  }
}

console.log(`SEASONA Reminder Worker running every ${intervalMs / 1000}s -> ${baseUrl}/api/cron/reminders`);
tick();
setInterval(tick, intervalMs);
