"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import type {
  AlarmRecord,
  AppLanguage,
  AuthenticatedSessionUser,
  NotificationRecord,
  SeasonCalendar,
  SeasonId,
  ThemeMode,
  UserPreferencesRecord,
} from "@/types/seasona";

const FullScreenAlarmModal = dynamic(
  () => import("./FullScreenAlarmModal").then((m) => m.FullScreenAlarmModal),
  { ssr: false },
);
import type { PublicCapabilities } from "@/lib/capabilities";
import { detectSeasonForDate } from "@/lib/seasons";
import { fetchWithResilience, readResponseJson } from "@/lib/http";
import {
  getLocaleTag,
  LANGUAGE_STORAGE_KEY,
  normalizeAppLanguage,
  translate,
  type TranslationKey,
} from "@/lib/i18n";
import { matchesRoutePrefix, PRIVATE_APP_ROUTES } from "@/lib/seo";
import { playNotificationSound, unlockAudioContext } from "@/lib/sound";
import {
  clearAndroidUserData,
  sanitizeNativeDeepLinkPath,
  syncAlarmsToAndroid,
  syncNotificationSettingsToAndroid,
} from "@/lib/android-bridge";
import {
  buildPrivacyAwarePushText,
  normalizeNotificationSettings,
  shouldDeliverNotificationCategory,
} from "@/lib/notifications-config";
import { BackgroundVideo } from "./BackgroundVideo";
import { SeasonalBackdrop } from "./SeasonalBackdrop";

type Capabilities = Partial<PublicCapabilities> & {
  googleOAuthConfigured: boolean;
  supabaseConfigured: boolean;
  webPushConfigured: boolean;
  vapidPublicKey: string | null;
  smtpConfigured: boolean;
  databaseMode?: "postgresql" | "sqlite" | "ephemeral_sqlite";
  persistentDatabase?: boolean;
};

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface SeasonaContextValue {
  user: AuthenticatedSessionUser | null;
  setUser: React.Dispatch<React.SetStateAction<AuthenticatedSessionUser | null>>;
  refreshUser: () => Promise<void>;
  activeSeason: SeasonId;
  previewSeason: SeasonId | null;
  setPreviewSeason: (season: SeasonId | null) => void;
  updatePreferencesState: (patch: Partial<UserPreferencesRecord>) => Promise<void>;
  language: AppLanguage;
  locale: string;
  setLanguage: (language: AppLanguage) => Promise<void>;
  t: (key: TranslationKey | string, vars?: Record<string, string | number>) => string;
  notifications: NotificationRecord[];
  unreadCount: number;
  bellRinging: boolean;
  refreshNotifications: () => Promise<void>;
  markNotificationReadLocal: (id: string) => Promise<void>;
  markAllReadLocal: () => Promise<void>;
  capabilities: Capabilities;
  canInstallApp: boolean;
  isAppInstalled: boolean;
  promptInstallApp: () => Promise<boolean>;
  toastMessage: string | null;
  showToast: (msg: string) => void;
  triggerAlarmPreview: (alarm: AlarmRecord) => void;
  alarms: AlarmRecord[];
  nextAlarm: AlarmRecord | null;
  alarmsLoaded: boolean;
  refreshAlarms: (options?: { force?: boolean; ifStaleMs?: number }) => Promise<void>;
  isOnline: boolean;
  reconnecting: boolean;
}

const SeasonaContext = createContext<SeasonaContextValue | null>(null);

export function useSeasona() {
  const ctx = useContext(SeasonaContext);
  if (!ctx) throw new Error("useSeasona must be used inside SeasonaProvider");
  return ctx;
}

export function SeasonaProvider({
  initialUser,
  initialSeason,
  initialCapabilities,
  initialSessionExpired = false,
  children,
}: {
  initialUser: AuthenticatedSessionUser | null;
  initialSeason: SeasonId;
  initialCapabilities?: Capabilities;
  initialSessionExpired?: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedSessionUser | null>(initialUser);
  const [guestLanguage, setGuestLanguage] = useState<AppLanguage>("en");
  const [previewSeason, setPreviewSeason] = useState<SeasonId | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [bellRinging, setBellRinging] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<Capabilities>(
    initialCapabilities || {
      googleOAuthConfigured: false,
      supabaseConfigured: false,
      webPushConfigured: false,
      vapidPublicKey: null,
      smtpConfigured: false,
    },
  );
  const [installPromptEvent, setInstallPromptEvent] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isAppInstalled, setIsAppInstalled] = useState(false);
  const [ringingAlarm, setRingingAlarm] = useState<{
    alarm: AlarmRecord;
    previewOnly: boolean;
    occurrenceKey: string;
  } | null>(null);

  const [alarms, setAlarms] = useState<AlarmRecord[]>([]);
  const [nextAlarm, setNextAlarm] = useState<AlarmRecord | null>(null);
  const [alarmsLoaded, setAlarmsLoaded] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [reconnecting, setReconnecting] = useState(false);

  const userRef = useRef<AuthenticatedSessionUser | null>(initialUser);
  const guestHydratedRef = useRef<boolean>(false);
  const languageRef = useRef<AppLanguage>("en");
  useEffect(() => {
    userRef.current = user;
  }, [user]);
  const lastUnreadRef = useRef<number>(0);
  const notifInitRef = useRef<boolean>(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alarmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightNotifRef = useRef<Promise<void> | null>(null);
  const lastNotifSyncAtRef = useRef<number>(0);
  const bellRingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightAlarmsRef = useRef<Promise<void> | null>(null);
  const lastAlarmsSyncAtRef = useRef<number>(0);
  const alarmsLoadedRef = useRef<boolean>(false);
  const ringingRef = useRef(ringingAlarm);
  const tabIdRef = useRef<string>("");
  const syncChannelRef = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    ringingRef.current = ringingAlarm;
  }, [ringingAlarm]);

  const broadcastSyncEvent = useCallback((payload: Record<string, unknown>) => {
    try {
      syncChannelRef.current?.postMessage(payload);
    } catch {
      // ignore unavailable BroadcastChannel
    }
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 4200);
  }, []);

  const activeSeason: SeasonId = useMemo(() => {
    if (previewSeason) return previewSeason;
    if (user?.preferences) {
      const mode: ThemeMode = user.preferences.themeMode;
      if (mode === "manual") return user.preferences.manualSeason;
      const cal: SeasonCalendar = user.preferences.seasonCalendar;
      return detectSeasonForDate(new Date(), cal, user.profile.timezone);
    }
    return initialSeason;
  }, [previewSeason, user, initialSeason]);

  const language: AppLanguage = user
    ? normalizeAppLanguage(user.preferences.language)
    : guestLanguage;
  const locale = getLocaleTag(language);
  useEffect(() => {
    languageRef.current = language;
  }, [language]);

  const t = useCallback(
    (key: TranslationKey | string, vars?: Record<string, string | number>) =>
      translate(language, key, vars),
    [language],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    guestHydratedRef.current = true;
    if (saved) {
      const normalized = normalizeAppLanguage(saved);
      const timer = setTimeout(() => setGuestLanguage(normalized), 0);
      return () => clearTimeout(timer);
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-season", activeSeason);
    root.setAttribute("data-easy-mode", user?.preferences.easyMode ? "true" : "false");
    root.setAttribute("data-contrast", user?.preferences.highContrast ? "high" : "normal");
    root.setAttribute("data-font-scale", user?.preferences.fontScale || "medium");
    root.setAttribute("data-reduced-motion", user?.preferences.reducedMotion ? "true" : "false");
    root.setAttribute("lang", language);
    if (user || guestHydratedRef.current) {
      try {
        window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
      } catch {
        // ignore storage quota errors
      }
    }
  }, [activeSeason, user, language]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    const mq = window.matchMedia("(display-mode: standalone)");
    const syncStandalone = () => {
      const nav = window.navigator as Navigator & { standalone?: boolean };
      setIsAppInstalled(mq.matches || Boolean(nav.standalone));
    };
    const initTimer = window.setTimeout(syncStandalone, 0);
    mq.addEventListener("change", syncStandalone);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(e as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setInstallPromptEvent(null);
      setIsAppInstalled(true);
      showToast(translate(languageRef.current, "common.installedToast"));
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    const unlock = () => {
      unlockAudioContext();
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
    return () => {
      window.clearTimeout(initTimer);
      mq.removeEventListener("change", syncStandalone);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [showToast]);

  const promptInstallApp = useCallback(async (): Promise<boolean> => {
    if (!installPromptEvent) return false;
    try {
      await installPromptEvent.prompt();
      const choice = await installPromptEvent.userChoice;
      if (choice.outcome === "accepted") {
        setInstallPromptEvent(null);
        return true;
      }
    } catch {
      // ignore dismissed or aborted prompt
    }
    return false;
  }, [installPromptEvent]);

  const redirectToExpiredLogin = useCallback(() => {
    setUser(null);
    if (typeof window === "undefined") return;
    const path = `${window.location.pathname}${window.location.search}`;
    if (matchesRoutePrefix(window.location.pathname, PRIVATE_APP_ROUTES)) {
      router.replace(
        `/login?reason=session_expired&next=${encodeURIComponent(path)}`,
      );
    }
  }, [router]);

  const refreshUser = useCallback(async () => {
    try {
      const res = await fetchWithResilience(
        "/api/auth/me",
        { cache: "no-store" },
        { timeoutMs: 10_000, retries: 1 },
      );
      if (!res.ok) return;
      const data = await readResponseJson<{
        user: AuthenticatedSessionUser | null;
        sessionExpired?: boolean;
        capabilities?: Capabilities;
      }>(res);
      if (!data) return;
      setUser(data.user);
      if (data.capabilities) setCapabilities(data.capabilities);
      if (data.sessionExpired && !data.user) {
        redirectToExpiredLogin();
      }
    } catch {
      // ignore offline
    }
  }, [redirectToExpiredLogin]);

  useEffect(() => {
    if (!initialSessionExpired) return;
    const t = setTimeout(() => {
      void refreshUser();
    }, 0);
    return () => clearTimeout(t);
  }, [initialSessionExpired, refreshUser]);

  const refreshNotifications = useCallback(async () => {
    const activeUser = userRef.current;
    if (!activeUser) return;
    if (inFlightNotifRef.current) {
      return inFlightNotifRef.current;
    }
    const run = (async () => {
      try {
        const res = await fetchWithResilience(
          "/api/notifications",
          { cache: "no-store" },
          { timeoutMs: 10_000, retries: 1 },
        );
        if (res.status === 401) {
          const d = await readResponseJson<{ sessionExpired?: boolean }>(res);
          if (d?.sessionExpired) {
            redirectToExpiredLogin();
          }
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as {
          notifications: NotificationRecord[];
          unreadCount: number;
          newlyDelivered?: number;
        };
        setNotifications(data.notifications || []);
        setUnreadCount(data.unreadCount || 0);
        lastNotifSyncAtRef.current = Date.now();

        const hasNewArrival =
          (data.newlyDelivered && data.newlyDelivered > 0) ||
          (notifInitRef.current && data.unreadCount > lastUnreadRef.current);

        if (hasNewArrival) {
          const notifSettings = normalizeNotificationSettings(
            activeUser.preferences.notificationSettings,
          );
          const allowTasksAlert = shouldDeliverNotificationCategory(
            notifSettings,
            "tasks",
            activeUser.profile.timezone || "UTC",
          );
          if (allowTasksAlert) {
            setBellRinging(true);
            if (bellRingTimerRef.current) clearTimeout(bellRingTimerRef.current);
            bellRingTimerRef.current = setTimeout(() => setBellRinging(false), 2800);
            if (activeUser.preferences.soundEnabled) {
              playNotificationSound(
                activeUser.preferences.soundChoice,
                activeUser.preferences.soundVolume,
              );
            }
            if (data.notifications?.[0]) {
              showToast(`🔔 ${data.notifications[0].title}`);
            }
            if (
              activeUser.preferences.desktopNotifications &&
              typeof Notification !== "undefined" &&
              Notification.permission === "granted" &&
              data.notifications?.[0]
            ) {
              const msg = buildPrivacyAwarePushText(
                "tasks",
                data.notifications[0].title,
                data.notifications[0].body,
                notifSettings,
              );
              try {
                new Notification(msg.title, {
                  body: msg.body,
                  icon: "/icons/icon-192.png",
                  tag: data.notifications[0].id,
                });
              } catch {
                // fallback handled by Service Worker when available
              }
            }
          }
        }
        notifInitRef.current = true;
        lastUnreadRef.current = data.unreadCount || 0;
      } catch {
        // offline
      } finally {
        inFlightNotifRef.current = null;
      }
    })();
    inFlightNotifRef.current = run;
    return run;
  }, [showToast, redirectToExpiredLogin]);

  const userId = user?.id ?? null;
  useEffect(() => {
    if (!userId) return;
    const initialTimer = setTimeout(() => {
      void refreshNotifications();
    }, 600);
    const timer = setInterval(() => {
      if (typeof document === "undefined" || !document.hidden) {
        void refreshNotifications();
      }
    }, 60_000);
    const handleVisibility = () => {
      if (!document.hidden && Date.now() - lastNotifSyncAtRef.current >= 12_000) {
        void refreshNotifications();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(timer);
      if (bellRingTimerRef.current) clearTimeout(bellRingTimerRef.current);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [userId, refreshNotifications]);

  const updatePreferencesState = useCallback(
    async (patch: Partial<UserPreferencesRecord>) => {
      if (!user) return;
      setUser((prev) =>
        prev ? { ...prev, preferences: { ...prev.preferences, ...patch } } : prev,
      );
      const res = await fetch("/api/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const data = (await res.json()) as { preferences: UserPreferencesRecord };
        setUser((prev) => (prev ? { ...prev, preferences: data.preferences } : prev));
        broadcastSyncEvent({ type: "PREFS_UPDATED", preferences: data.preferences });
        if (typeof window !== "undefined") {
          syncNotificationSettingsToAndroid({
            settings: data.preferences.notificationSettings,
            timezone: user.profile.timezone || "UTC",
            apiBaseUrl: window.location.origin,
            userId: user.id,
          });
        }
      }
    },
    [user, broadcastSyncEvent],
  );

  const setLanguage = useCallback(
    async (nextLang: AppLanguage) => {
      const normalized = normalizeAppLanguage(nextLang);
      setGuestLanguage(normalized);
      if (typeof document !== "undefined") {
        document.documentElement.setAttribute("lang", normalized);
      }
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(LANGUAGE_STORAGE_KEY, normalized);
        } catch {
          // ignore
        }
      }
      if (user) {
        await updatePreferencesState({ language: normalized });
      }
    },
    [user, updatePreferencesState],
  );

  const markNotificationReadLocal = useCallback(async (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
    );
    setUnreadCount((c) => Math.max(0, c - 1));
    await fetch(`/api/notifications/${encodeURIComponent(id)}`, { method: "PATCH" });
  }, []);

  const markAllReadLocal = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
    await fetch("/api/notifications", { method: "PATCH" });
  }, []);

  const triggerAlarmPreview = useCallback((alarm: AlarmRecord) => {
    setRingingAlarm({
      alarm,
      previewOnly: true,
      occurrenceKey: `preview-${alarm.id}`,
    });
  }, []);

  const releaseAlarmRingLease = useCallback((alarmId: string, occKey: string) => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(`tasker:alarm-lease:${alarmId}:${occKey}`);
    } catch {
      // ignore storage errors
    }
  }, []);

  const triggerRealAlarm = useCallback(async (alarm: AlarmRecord) => {
    const occKey = alarm.snoozedUntil || alarm.nextTriggerAt || new Date().toISOString();
    if (alarm.lastDismissedOccurrenceKey === occKey) return;
    if (
      ringingRef.current &&
      ringingRef.current.alarm.id === alarm.id &&
      ringingRef.current.occurrenceKey === occKey
    ) {
      return;
    }

    if (typeof window !== "undefined") {
      if (!tabIdRef.current) {
        tabIdRef.current =
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random()}`;
      }
      const leaseKey = `tasker:alarm-lease:${alarm.id}:${occKey}`;
      try {
        const existingRaw = window.localStorage.getItem(leaseKey);
        if (existingRaw) {
          const parsed = JSON.parse(existingRaw) as { tabId?: string; expiresAt?: number };
          if (
            parsed.tabId &&
            parsed.tabId !== tabIdRef.current &&
            typeof parsed.expiresAt === "number" &&
            parsed.expiresAt > Date.now()
          ) {
            return;
          }
        }
        window.localStorage.setItem(
          leaseKey,
          JSON.stringify({ tabId: tabIdRef.current, expiresAt: Date.now() + 20_000 }),
        );
      } catch {
        // continue gracefully when localStorage is blocked
      }
    }

    setRingingAlarm({ alarm, previewOnly: false, occurrenceKey: occKey });
    if (
      typeof window !== "undefined" &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted" &&
      typeof document !== "undefined" &&
      document.hidden
    ) {
      try {
        new Notification(`TASKER Alarm: ${alarm.title}`, {
          body: alarm.description || `Scheduled for ${alarm.alarmTime}`,
          tag: `tasker-alarm-${alarm.id}-${occKey}`,
          requireInteraction: true,
        });
      } catch {
        // Notification API may be restricted in some browsers/PWAs
      }
    }
    try {
      await fetch(`/api/alarms/${encodeURIComponent(alarm.id)}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "ring", occurrenceKey: occKey }),
      });
    } catch {
      // keep local modal active even if offline briefly
    }
  }, []);

  const syncAlarmsScheduler = useCallback(
    async (options?: { force?: boolean; ifStaleMs?: number }) => {
      if (!userRef.current) return;
      if (
        !options?.force &&
        options?.ifStaleMs &&
        alarmsLoadedRef.current &&
        Date.now() - lastAlarmsSyncAtRef.current < options.ifStaleMs
      ) {
        return;
      }
      if (inFlightAlarmsRef.current && !options?.force) {
        return inFlightAlarmsRef.current;
      }
      if (alarmTimerRef.current) {
        clearTimeout(alarmTimerRef.current);
        alarmTimerRef.current = null;
      }
      const run = (async () => {
        try {
          const res = await fetchWithResilience(
            "/api/alarms",
            { cache: "no-store" },
            { timeoutMs: 10_000, retries: 1 },
          );
          if (!res.ok) return;
          const data = await readResponseJson<{
            alarms?: AlarmRecord[];
            nextAlarm?: AlarmRecord | null;
            dueAlarms?: AlarmRecord[];
          }>(res);
          if (!data) return;

          setAlarms(data.alarms || []);
          setNextAlarm(data.nextAlarm || null);
          alarmsLoadedRef.current = true;
          setAlarmsLoaded(true);
          lastAlarmsSyncAtRef.current = Date.now();

          if (typeof window !== "undefined" && userRef.current) {
            syncAlarmsToAndroid(data.alarms || []);
            syncNotificationSettingsToAndroid({
              settings: userRef.current.preferences.notificationSettings,
              timezone: userRef.current.profile.timezone || "UTC",
              apiBaseUrl: window.location.origin,
              userId: userRef.current.id,
            });
          }

          // Cross-device sync: if currently ringing alarm was snoozed/dismissed on another device, stop it cleanly
          const activeRinging = ringingRef.current;
          if (activeRinging && !activeRinging.previewOnly && data.alarms) {
            const latest = data.alarms.find((a) => a.id === activeRinging.alarm.id);
            if (
              !latest ||
              !latest.isEnabled ||
              latest.lastDismissedOccurrenceKey === activeRinging.occurrenceKey ||
              (latest.activeState === "snoozed" && latest.snoozedUntil)
            ) {
              setRingingAlarm(null);
            }
          }

          const nowMs = Date.now();
          const recentMissedWindowMs = 3 * 3_600_000;
          const dueNow = (data.dueAlarms || []).find((a) => {
            if (!a.effectiveTriggerAt) return false;
            const tMs = Date.parse(a.effectiveTriggerAt);
            return nowMs - tMs <= recentMissedWindowMs;
          });
          if (dueNow) {
            void triggerRealAlarm(dueNow);
            return;
          }

          const next = data.nextAlarm;
          if (next?.effectiveTriggerAt) {
            const delayMs = Date.parse(next.effectiveTriggerAt) - Date.now();
            if (delayMs > 0 && delayMs <= 24 * 3_600_000) {
              alarmTimerRef.current = setTimeout(() => {
                void triggerRealAlarm(next);
              }, delayMs);
            }
          }
        } catch {
          // ignore offline
        } finally {
          inFlightAlarmsRef.current = null;
        }
      })();
      inFlightAlarmsRef.current = run;
      return run;
    },
    [triggerRealAlarm],
  );

  useEffect(() => {
    if (!userId) {
      alarmsLoadedRef.current = false;
      lastAlarmsSyncAtRef.current = 0;
      clearAndroidUserData();
      return;
    }
    if (typeof window !== "undefined") {
      window.__taskerHandleNativeDeepLink = (rawPath: string) => {
        const safePath = sanitizeNativeDeepLinkPath(rawPath);
        if (safePath) {
          router.push(safePath);
        }
      };
      window.__taskerHandleNativeAlarmSynced = () => {
        void syncAlarmsScheduler({ force: true });
        window.dispatchEvent(new CustomEvent("tasker:alarms-updated"));
      };
    }
    const initT = setTimeout(() => {
      void syncAlarmsScheduler({ ifStaleMs: 15_000 });
    }, 800);
    const pollT = setInterval(() => {
      if (typeof document === "undefined" || !document.hidden) {
        void syncAlarmsScheduler();
      }
    }, 60_000);
    const handleEvent = () => {
      broadcastSyncEvent({ type: "ALARMS_UPDATED" });
      void syncAlarmsScheduler();
    };
    const handleVis = () => {
      if (!document.hidden) void syncAlarmsScheduler({ ifStaleMs: 5_000 });
    };
    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        bc = new BroadcastChannel("tasker-sync");
        syncChannelRef.current = bc;
        bc.onmessage = (event: MessageEvent<{ type?: string; alarmId?: string; occurrenceKey?: string; preferences?: UserPreferencesRecord }>) => {
          const msg = event.data;
          if (!msg?.type) return;
          if (msg.type === "ALARM_HANDLED") {
            const current = ringingRef.current;
            if (current && !current.previewOnly && current.alarm.id === msg.alarmId) {
              setRingingAlarm(null);
            }
            void syncAlarmsScheduler({ force: true });
          } else if (msg.type === "ALARMS_UPDATED") {
            void syncAlarmsScheduler({ force: true });
          } else if (msg.type === "PREFS_UPDATED" && msg.preferences) {
            setUser((prev) => (prev ? { ...prev, preferences: msg.preferences! } : prev));
          }
        };
      } catch {
        bc = null;
      }
    }
    window.addEventListener("tasker:alarms-updated", handleEvent);
    document.addEventListener("visibilitychange", handleVis);
    return () => {
      clearTimeout(initT);
      clearInterval(pollT);
      if (alarmTimerRef.current) clearTimeout(alarmTimerRef.current);
      window.removeEventListener("tasker:alarms-updated", handleEvent);
      document.removeEventListener("visibilitychange", handleVis);
      if (bc) {
        bc.close();
        if (syncChannelRef.current === bc) syncChannelRef.current = null;
      }
    };
  }, [userId, router, syncAlarmsScheduler, broadcastSyncEvent]);

  useEffect(() => {
    const syncInitialOnline = setTimeout(() => {
      if (typeof navigator !== "undefined") {
        setIsOnline(navigator.onLine);
      }
    }, 0);
    const handleOffline = () => {
      setIsOnline(false);
      setReconnecting(false);
    };
    const handleOnline = async () => {
      setIsOnline(true);
      setReconnecting(true);
      try {
        await Promise.allSettled([
          refreshUser(),
          refreshNotifications(),
          syncAlarmsScheduler({ force: true }),
        ]);
        window.dispatchEvent(new CustomEvent("tasker:reconnected"));
      } finally {
        setReconnecting(false);
      }
    };
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      clearTimeout(syncInitialOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, [refreshUser, refreshNotifications, syncAlarmsScheduler]);

  const value = useMemo<SeasonaContextValue>(
    () => ({
      user,
      setUser,
      refreshUser,
      activeSeason,
      previewSeason,
      setPreviewSeason,
      updatePreferencesState,
      language,
      locale,
      setLanguage,
      t,
      notifications,
      unreadCount,
      bellRinging,
      refreshNotifications,
      markNotificationReadLocal,
      markAllReadLocal,
      capabilities,
      canInstallApp: Boolean(installPromptEvent) && !isAppInstalled,
      isAppInstalled,
      promptInstallApp,
      toastMessage,
      showToast,
      triggerAlarmPreview,
      alarms: userId ? alarms : [],
      nextAlarm: userId ? nextAlarm : null,
      alarmsLoaded: Boolean(userId && alarmsLoaded),
      refreshAlarms: syncAlarmsScheduler,
      isOnline,
      reconnecting,
    }),
    [
      user,
      userId,
      refreshUser,
      activeSeason,
      previewSeason,
      updatePreferencesState,
      language,
      locale,
      setLanguage,
      t,
      notifications,
      unreadCount,
      bellRinging,
      refreshNotifications,
      markNotificationReadLocal,
      markAllReadLocal,
      capabilities,
      installPromptEvent,
      isAppInstalled,
      promptInstallApp,
      toastMessage,
      showToast,
      triggerAlarmPreview,
      alarms,
      nextAlarm,
      alarmsLoaded,
      syncAlarmsScheduler,
      isOnline,
      reconnecting,
    ],
  );

  return (
    <SeasonaContext.Provider value={value}>
      <BackgroundVideo
        season={activeSeason}
        reducedMotion={Boolean(user?.preferences.reducedMotion)}
      />
      <SeasonalBackdrop
        season={activeSeason}
        reducedMotion={Boolean(user?.preferences.reducedMotion)}
      />
      {children}
      {ringingAlarm && (
        <FullScreenAlarmModal
          key={`${ringingAlarm.alarm.id}-${ringingAlarm.occurrenceKey}`}
          alarm={ringingAlarm.alarm}
          reducedMotion={Boolean(user?.preferences.reducedMotion)}
          onSnooze={async (minutes) => {
            releaseAlarmRingLease(ringingAlarm.alarm.id, ringingAlarm.occurrenceKey);
            if (!ringingAlarm.previewOnly) {
              const res = await fetch(
                `/api/alarms/${encodeURIComponent(ringingAlarm.alarm.id)}/action`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    action: minutes === 10 ? "snooze_10" : "snooze_5",
                    occurrenceKey: ringingAlarm.occurrenceKey,
                  }),
                },
              );
              if (res.ok) {
                broadcastSyncEvent({
                  type: "ALARM_HANDLED",
                  alarmId: ringingAlarm.alarm.id,
                  occurrenceKey: ringingAlarm.occurrenceKey,
                });
                window.dispatchEvent(new CustomEvent("tasker:alarms-updated"));
              }
            }
            showToast(t("alarms.snoozedToast", { minutes }));
          }}
          onDismiss={async () => {
            releaseAlarmRingLease(ringingAlarm.alarm.id, ringingAlarm.occurrenceKey);
            if (!ringingAlarm.previewOnly) {
              const res = await fetch(
                `/api/alarms/${encodeURIComponent(ringingAlarm.alarm.id)}/action`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    action: "dismiss",
                    occurrenceKey: ringingAlarm.occurrenceKey,
                  }),
                },
              );
              if (res.ok) {
                broadcastSyncEvent({
                  type: "ALARM_HANDLED",
                  alarmId: ringingAlarm.alarm.id,
                  occurrenceKey: ringingAlarm.occurrenceKey,
                });
                window.dispatchEvent(new CustomEvent("tasker:alarms-updated"));
              }
            }
            showToast(t("alarms.dismissedToast"));
          }}
          onCloseComplete={() => {
            releaseAlarmRingLease(ringingAlarm.alarm.id, ringingAlarm.occurrenceKey);
            setRingingAlarm(null);
            void syncAlarmsScheduler({ force: true });
          }}
        />
      )}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-4 bottom-20 z-50 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg sm:inset-x-auto sm:bottom-5 sm:right-5 sm:max-w-sm"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
            boxShadow: "var(--shadow-elevated)",
          }}
        >
          {toastMessage}
        </div>
      )}
    </SeasonaContext.Provider>
  );
}
