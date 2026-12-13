/* TASKER Service Worker: Web Push delivery + offline shell & task cache */

const CACHE_NAME = "seasona-shell-v1";
const APP_SHELL_URLS = [
  "/",
  "/dashboard",
  "/today",
  "/tasks",
  "/calendar",
  "/routines",
  "/notes",
  "/notifications",
  "/settings",
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return Promise.allSettled(
        APP_SHELL_URLS.map((url) =>
          fetch(url, { credentials: "same-origin" })
            .then((res) => (res.ok ? cache.put(url, res) : undefined))
            .catch(() => undefined),
        ),
      );
    }),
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

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache auth or mutating endpoints; allow offline read fallback for /api/tasks
  if (url.pathname.startsWith("/api/tasks") || url.pathname.startsWith("/api/notifications")) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          if (cached) return cached;
          return new Response(
            JSON.stringify({ error: "Offline", tasks: [], notifications: [] }),
            { status: 503, headers: { "Content-Type": "application/json" } },
          );
        }),
    );
    return;
  }

  if (url.pathname.startsWith("/api/")) return;

  // Network-first for pages and assets with cache fallback when offline
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok && !url.pathname.startsWith("/api/")) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        return cached || caches.match("/dashboard") || caches.match("/");
      }),
  );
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

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: payload.notificationId || `seasona-${payload.taskId || Date.now()}`,
      renotify: true,
      data: { url: payload.url || "/notifications", taskId: payload.taskId },
      actions: [
        { action: "open", title: "Open" },
        { action: "snooze_15", title: "Snooze 15m" },
      ],
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/notifications";
  const taskId = event.notification.data?.taskId;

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
