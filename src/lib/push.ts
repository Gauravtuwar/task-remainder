import * as webpush from "web-push";
import { listUserPushSubscriptions, removePushSubscription } from "./db/repository";

function cleanVapidEnv(raw: string | undefined): string {
  if (!raw) return "";
  let cleaned = raw.replace(/[\uFEFF\u200B\r\n]/g, "").trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned;
}

function isPlaceholder(val: string): boolean {
  return !val || /^(PASTE_|YOUR_|replace-with|____)/i.test(val);
}

export function getWebPushPublicKey(): string | null {
  const key = cleanVapidEnv(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY);
  return !isPlaceholder(key) && key.length >= 32 ? key : null;
}

export function isWebPushConfigured(): boolean {
  const pub = getWebPushPublicKey();
  const priv = cleanVapidEnv(process.env.VAPID_PRIVATE_KEY);
  const subject = cleanVapidEnv(process.env.VAPID_SUBJECT);
  return Boolean(
    pub &&
      !isPlaceholder(priv) &&
      priv.length >= 32 &&
      (subject.startsWith("mailto:") || /^https:\/\//i.test(subject)),
  );
}

let configuredKeyHash = "";

function ensureVapid(): boolean {
  if (!isWebPushConfigured()) return false;
  const pub = getWebPushPublicKey()!;
  const priv = cleanVapidEnv(process.env.VAPID_PRIVATE_KEY);
  const subject = cleanVapidEnv(process.env.VAPID_SUBJECT);
  const sig = `${subject}|${pub}`;
  if (configuredKeyHash !== sig) {
    try {
      webpush.setVapidDetails(subject, pub, priv);
      configuredKeyHash = sig;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid VAPID configuration";
      console.error(`[TASKER WebPush Config Error] ${msg}`);
      return false;
    }
  }
  return true;
}

export async function sendWebPushToUser(
  userId: string,
  payload: {
    title: string;
    body: string;
    taskId: string;
    notificationId: string;
    url: string;
  },
): Promise<{ sent: number; failed: number }> {
  if (!ensureVapid()) {
    return { sent: 0, failed: 0 };
  }

  const subs = await listUserPushSubscriptions(userId);
  let sent = 0;
  let failed = 0;

  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        },
        JSON.stringify(payload),
      );
      sent += 1;
    } catch (err: unknown) {
      failed += 1;
      const statusCode =
        typeof err === "object" && err !== null && "statusCode" in err
          ? Number((err as { statusCode: number }).statusCode)
          : 0;
      if (statusCode === 404 || statusCode === 410) {
        await removePushSubscription(sub.endpoint, userId);
      }
    }
  }

  return { sent, failed };
}
