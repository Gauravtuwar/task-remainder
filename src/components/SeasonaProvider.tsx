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
import type {
  AuthenticatedSessionUser,
  NotificationRecord,
  SeasonCalendar,
  SeasonId,
  ThemeMode,
  UserPreferencesRecord,
} from "@/types/seasona";
import { detectSeasonForDate } from "@/lib/seasons";
import { readResponseJson } from "@/lib/http";
import { playNotificationSound, unlockAudioContext } from "@/lib/sound";
import { BackgroundVideo } from "./BackgroundVideo";
import { SeasonalBackdrop } from "./SeasonalBackdrop";

interface Capabilities {
  googleOAuthConfigured: boolean;
  supabaseConfigured: boolean;
  webPushConfigured: boolean;
  vapidPublicKey: string | null;
  smtpConfigured: boolean;
  databaseMode?: "postgresql" | "sqlite" | "ephemeral_sqlite";
  persistentDatabase?: boolean;
}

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
  children,
}: {
  initialUser: AuthenticatedSessionUser | null;
  initialSeason: SeasonId;
  children: React.ReactNode;
}) {
  const [user, setUser] = useState<AuthenticatedSessionUser | null>(initialUser);
  const [previewSeason, setPreviewSeason] = useState<SeasonId | null>(null);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [bellRinging, setBellRinging] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<Capabilities>({
    googleOAuthConfigured: false,
    supabaseConfigured: false,
    webPushConfigured: false,
    vapidPublicKey: null,
    smtpConfigured: false,
  });
  const [installPromptEvent, setInstallPromptEvent] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isAppInstalled, setIsAppInstalled] = useState(false);

  const lastUnreadRef = useRef<number>(0);
  const notifInitRef = useRef<boolean>(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-season", activeSeason);
    root.setAttribute("data-easy-mode", user?.preferences.easyMode ? "true" : "false");
    root.setAttribute("data-contrast", user?.preferences.highContrast ? "high" : "normal");
    root.setAttribute("data-font-scale", user?.preferences.fontScale || "medium");
    root.setAttribute("data-reduced-motion", user?.preferences.reducedMotion ? "true" : "false");
  }, [activeSeason, user]);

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
      showToast("TASKER installed! You can launch it directly from your device.");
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

  const refreshUser = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) return;
      const data = await readResponseJson<{
        user: AuthenticatedSessionUser | null;
        capabilities?: Capabilities;
      }>(res);
      if (!data) return;
      setUser(data.user);
      if (data.capabilities) setCapabilities(data.capabilities);
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) =>
        res.ok
          ? readResponseJson<{
              user: AuthenticatedSessionUser | null;
              capabilities?: Capabilities;
            }>(res)
          : null,
      )
      .then((data) => {
        if (!active || !data) return;
        setUser(data.user);
        if (data.capabilities) setCapabilities(data.capabilities);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const refreshNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        notifications: NotificationRecord[];
        unreadCount: number;
        newlyDelivered?: number;
      };
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);

      const hasNewArrival =
        (data.newlyDelivered && data.newlyDelivered > 0) ||
        (notifInitRef.current && data.unreadCount > lastUnreadRef.current);

      if (hasNewArrival) {
        setBellRinging(true);
        setTimeout(() => setBellRinging(false), 2800);
        if (user.preferences.soundEnabled) {
          playNotificationSound(
            user.preferences.soundChoice,
            user.preferences.soundVolume,
          );
        }
        if (data.notifications?.[0]) {
          showToast(`🔔 ${data.notifications[0].title}`);
        }
        if (
          user.preferences.desktopNotifications &&
          typeof Notification !== "undefined" &&
          Notification.permission === "granted" &&
          data.notifications?.[0]
        ) {
          try {
            new Notification(data.notifications[0].title, {
              body: data.notifications[0].body,
              icon: "/icons/icon-192.png",
              tag: data.notifications[0].id,
            });
          } catch {
            // fallback handled by Service Worker when available
          }
        }
      }
      notifInitRef.current = true;
      lastUnreadRef.current = data.unreadCount || 0;
    } catch {
      // offline
    }
  }, [user, showToast]);

  useEffect(() => {
    if (!user) return;
    const initialTimer = setTimeout(() => {
      void refreshNotifications();
    }, 0);
    const timer = setInterval(() => {
      void refreshNotifications();
    }, 20_000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(timer);
    };
  }, [user, refreshNotifications]);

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
      }
    },
    [user],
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

  const value = useMemo<SeasonaContextValue>(
    () => ({
      user,
      setUser,
      refreshUser,
      activeSeason,
      previewSeason,
      setPreviewSeason,
      updatePreferencesState,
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
    }),
    [
      user,
      refreshUser,
      activeSeason,
      previewSeason,
      updatePreferencesState,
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
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border px-4 py-3 text-sm font-medium shadow-lg"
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
