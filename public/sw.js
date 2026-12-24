/* TASKER Service Worker: Web Push delivery + static-only shell & offline fallback.
 * SECURITY RULE: NEVER cache private API responses (/api/*) or authenticated HTML routes.
 */

const CACHE_NAME = "tasker-static-v3";
const STATIC_PRECACHE_URLS = [
  "/offline",
  "/manifest.json",
  "/logo.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
  "/icons/icon-maskable-192.png",
  "/icons/icon-maskable-512.png",
  "/sounds/bell-tower.wav",
  "/sounds/rooster-morning.wav",
  "/sounds/crystal-chime.wav",
  "/sounds/gentle-breeze.wav",
];

function isPublicStaticAsset(pathname) {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/sounds/") ||
    pathname.startsWith("/screenshots/") ||
    pathname === "/logo.png" ||
    pathname === "/manifest.json" ||
    pathname === "/favicon.ico" ||
    pathname === "/offline"
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        STATIC_PRECACHE_URLS.map((url) =>
          fetch(url, { credentials: "same-origin" })
            .then((res) => (res.ok ? cache.put(url, res) : undefined))
            .catch(() => undefined),
        ),
      ),
    ),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

// Preserve CACHE_NAME (which stores only public static assets & /offline) while purging any dynamic/legacy caches on logout
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "CLEAR_USER_CACHE") {
    event.waitUntil(
      caches.keys().then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      ),
    );
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Strictly bypass service-worker caching for all API & private endpoints
  if (url.pathname.startsWith("/api/")) {
    return;
  }

  // Page navigations: always network-first, never cache authenticated HTML, fall back to /offline
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const offlinePage = await caches.match("/offline");
        return (
          offlinePage ||
          new Response(
            "<!doctype html><html lang='en'><body style='font-family:sans-serif;padding:2rem;text-align:center'><h1>Offline</h1><p>Please reconnect to continue using TASKER.</p></body></html>",
            { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
          )
        );
      }),
    );
    return;
  }

  // Static public assets only: stale-while-revalidate
  if (isPublicStaticAsset(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkFetch;
      }),
    );
  }
});

self.addEventListener("push", (event) => {
  let payload = {
    title: "TASKER Reminder",
    body: "You have a scheduled task coming up.",
    url: "/notifications",
    taskId: "",
    notificationId: "",
  };

  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() };
    } catch {
      payload.body = event.data.text();
    }
  }

  const isAlarm = Boolean(payload.url && String(payload.url).startsWith("/alarms?ring="));
  const alarmMatch = isAlarm ? String(payload.url).match(/ring=([^&]+)/) : null;
  const alarmId = alarmMatch ? decodeURIComponent(alarmMatch[1]) : "";

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: payload.notificationId || `tasker-${alarmId || payload.taskId || Date.now()}`,
      renotify: true,
      requireInteraction: isAlarm,
      vibrate: isAlarm ? [240, 140, 240, 140, 240] : undefined,
      data: { url: payload.url || "/notifications", taskId: payload.taskId, alarmId },
      actions: isAlarm
        ? [
            { action: "open", title: "Open Alarm" },
            { action: "alarm_snooze_5", title: "Snooze 5m" },
            { action: "alarm_dismiss", title: "Dismiss" },
          ]
        : [
            { action: "open", title: "Open" },
            { action: "snooze_15", title: "Snooze 15m" },
          ],
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = String(event.notification.data?.url || "/notifications");
  let targetUrl = "/notifications";
  try {
    const parsed = new URL(rawUrl, self.location.origin);
    if (parsed.origin === self.location.origin && parsed.pathname.startsWith("/")) {
      targetUrl = `${parsed.pathname}${parsed.search}`;
    }
  } catch {
    targetUrl = "/notifications";
  }
  const taskId = event.notification.data?.taskId;
  const alarmId = event.notification.data?.alarmId;

  if (alarmId && (event.action === "alarm_snooze_5" || event.action === "alarm_dismiss")) {
    const actionName = event.action === "alarm_snooze_5" ? "snooze_5" : "dismiss";
    event.waitUntil(
      fetch(`/api/alarms/${encodeURIComponent(alarmId)}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: actionName }),
      }).catch(() => undefined),
    );
    return;
  }

  if (event.action === "snooze_15" && taskId) {
    event.waitUntil(
      fetch(`/api/tasks/${encodeURIComponent(taskId)}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "snooze_15" }),
      }).catch(() => undefined),
    );
    return;
  }

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    }),
  );
});
