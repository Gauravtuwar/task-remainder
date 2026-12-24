"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlarmClock,
  BarChart3,
  Bell,
  Calendar,
  CalendarClock,
  CheckSquare,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  NotebookPen,
  Settings,
  Sparkles,
  Sun,
  Sunrise,
  User,
  X,
} from "lucide-react";
import type { SeasonId } from "@/types/seasona";
import { SEASON_THEMES } from "@/lib/seasons";
import { translateSeasonInfo } from "@/lib/i18n";
import { NotificationBellPanel } from "./NotificationBellPanel";
import { VoiceAssistantPanel } from "./VoiceAssistantPanel";
import { SeasonBadge, SeasonIcon } from "./SeasonBadge";
import { SeasonaBrand } from "./SeasonaBrand";
import { useSeasona } from "./SeasonaProvider";
import { clearAndroidUserData } from "@/lib/android-bridge";

const NAV_ITEMS = [
  { href: "/dashboard", key: "nav.dashboard", icon: LayoutDashboard, easy: true },
  { href: "/today", key: "nav.today", icon: Sun, easy: true },
  { href: "/upcoming", key: "nav.upcoming", icon: CalendarClock, easy: false },
  { href: "/tasks", key: "nav.allTasks", icon: CheckSquare, easy: true },
  { href: "/calendar", key: "nav.calendar", icon: Calendar, easy: true },
  { href: "/routines", key: "nav.routines", icon: Sunrise, easy: true },
  { href: "/notes", key: "nav.notes", icon: NotebookPen, easy: false },
  { href: "/insights", key: "nav.insights", icon: BarChart3, easy: false },
  { href: "/notifications", key: "nav.notifications", icon: Bell, easy: false },
  { href: "/alarms", key: "nav.alarms", icon: AlarmClock, easy: true },
  { href: "/settings", key: "nav.settings", icon: Settings, easy: true },
];

export function AppShell({
  children,
  onTaskMutated,
}: {
  children: React.ReactNode;
  onTaskMutated?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, setUser, activeSeason, updatePreferencesState, showToast, language, t, isOnline, reconnecting } =
    useSeasona();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);
  const profileMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setThemeMenuOpen(false);
        setProfileMenuOpen(false);
        setMobileNavOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (themeMenuOpen && themeMenuRef.current && !themeMenuRef.current.contains(target)) {
        setThemeMenuOpen(false);
      }
      if (profileMenuOpen && profileMenuRef.current && !profileMenuRef.current.contains(target)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [themeMenuOpen, profileMenuOpen]);

  const easyMode = Boolean(user?.preferences.easyMode);
  const visibleNav = easyMode ? NAV_ITEMS.filter((item) => item.easy) : NAV_ITEMS;

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      try {
        navigator.serviceWorker.controller?.postMessage({ type: "CLEAR_USER_CACHE" });
        void navigator.serviceWorker
          .getRegistration()
          .then((reg) => {
            reg?.active?.postMessage({ type: "CLEAR_USER_CACHE" });
          })
          .catch(() => undefined);
      } catch {
        // ignore when service worker is unavailable
      }
    }
    clearAndroidUserData();
    setUser(null);
    router.push("/login");
    router.refresh();
  };

  const handleSelectSeason = async (season: SeasonId | "auto") => {
    setThemeMenuOpen(false);
    if (season === "auto") {
      await updatePreferencesState({ themeMode: "auto" });
      showToast(t("nav.seasonSwitchedAuto"));
    } else {
      await updatePreferencesState({ themeMode: "manual", manualSeason: season });
      showToast(
        t("nav.seasonSwitchedManual", {
          season: translateSeasonInfo(language, season).name,
        }),
      );
    }
  };

  const initials = (user?.profile.fullName || "T")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="relative z-10 flex min-h-screen flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside
        className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:px-4 lg:py-6"
        style={{
          backgroundColor: "var(--bg-nav)",
          borderColor: "var(--border-subtle)",
          backdropFilter: "blur(10px)",
        }}
      >
        <div className="px-2">
          <SeasonaBrand href="/dashboard" />
        </div>

        <nav aria-label="Primary" className="mt-7 flex-1 space-y-1">
          {visibleNav.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-xl px-3.5 ${
                  easyMode ? "py-3.5 text-base" : "py-2.5 text-sm"
                } font-semibold transition-colors`}
                style={{
                  backgroundColor: active ? "var(--accent-soft)" : "transparent",
                  color: active ? "var(--accent)" : "var(--text-secondary)",
                }}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{t(item.key)}</span>
              </Link>
            );
          })}
        </nav>

        <div
          className="mt-4 rounded-2xl border p-3.5"
          style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold" style={{ color: "var(--text-primary)" }}>
              {t("nav.easyModeTitle")}
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={easyMode}
              onClick={() => updatePreferencesState({ easyMode: !easyMode })}
              className="rounded-full px-3 py-1 text-xs font-bold transition-colors"
              style={{
                backgroundColor: easyMode ? "var(--accent)" : "var(--bg-surface)",
                color: easyMode ? "var(--accent-contrast)" : "var(--text-secondary)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              {easyMode ? t("common.on") : t("common.off")}
            </button>
          </div>
          <p className="mt-1.5 text-xs" style={{ color: "var(--text-muted)" }}>
            {t("nav.easyModeDesc")}
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Navigation Bar */}
        <header
          className="sticky top-0 z-30 flex items-center justify-between gap-1.5 border-b px-2 py-2.5 sm:gap-3 sm:px-6 sm:py-3"
          style={{
            backgroundColor: "var(--bg-nav)",
            borderColor: "var(--border-subtle)",
            backdropFilter: "blur(10px)",
          }}
        >
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border sm:min-h-[44px] sm:min-w-[44px] lg:hidden"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface)" }}
            >
              <Menu className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
            </button>
            <div className="shrink-0 lg:hidden">
              <SeasonaBrand href="/dashboard" compactOnMobile />
            </div>
            <div className="hidden sm:block">
              <SeasonBadge season={activeSeason} />
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2.5 md:gap-3">
            {/* Quick Seasonal Switcher */}
            <div className="relative" ref={themeMenuRef}>
              <button
                type="button"
                onClick={() => setThemeMenuOpen((o) => !o)}
                aria-expanded={themeMenuOpen}
                aria-label="Change seasonal theme"
                className="inline-flex h-9 w-9 items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold sm:min-h-[44px] sm:w-auto sm:min-w-[44px] sm:px-3 sm:py-2"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <SeasonIcon season={activeSeason} className="h-4 w-4" />
                <span className="hidden md:inline">
                  {user?.preferences.themeMode === "auto"
                    ? `${t("nav.autoSeasonPrefix")} (${translateSeasonInfo(language, activeSeason).name})`
                    : translateSeasonInfo(language, activeSeason).name}
                </span>
              </button>

              {themeMenuOpen && (
                <div
                  className="fixed inset-x-3 top-16 z-50 rounded-2xl border p-2 shadow-xl sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-60"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                    boxShadow: "var(--shadow-elevated)",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectSeason("auto")}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold hover:opacity-80"
                    style={{
                      backgroundColor:
                        user?.preferences.themeMode === "auto" ? "var(--accent-soft)" : "transparent",
                    }}
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    {t("nav.autoSeasonLabel")}
                  </button>
                  <div className="my-1.5 border-t" style={{ borderColor: "var(--border-subtle)" }} />
                  {(Object.keys(SEASON_THEMES) as SeasonId[]).map((s) => {
                    const sInfo = translateSeasonInfo(language, s);
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => handleSelectSeason(s)}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold hover:opacity-80"
                        style={{
                          backgroundColor:
                            user?.preferences.themeMode === "manual" &&
                            user.preferences.manualSeason === s
                              ? "var(--accent-soft)"
                              : "transparent",
                        }}
                      >
                        <SeasonIcon season={s} className="h-4 w-4" />
                        <span>
                          {sInfo.name} ({sInfo.indianName})
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <VoiceAssistantPanel onTaskMutated={onTaskMutated} />

            <NotificationBellPanel onTaskMutated={onTaskMutated} />

            {/* Profile Menu */}
            <div className="relative" ref={profileMenuRef}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen((o) => !o)}
                aria-expanded={profileMenuOpen}
                aria-label="Open profile menu"
                className="inline-flex h-9 items-center gap-2 rounded-xl border px-1.5 sm:min-h-[44px] sm:px-2.5 sm:py-1.5"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <span
                  className="flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-bold sm:h-7 sm:w-7 sm:text-xs"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                >
                  {initials}
                </span>
                <span className="hidden max-w-[120px] truncate text-sm font-semibold md:inline">
                  {user?.profile.fullName || "Account"}
                </span>
              </button>

              {profileMenuOpen && (
                <div
                  className="fixed inset-x-3 top-16 z-50 rounded-2xl border p-2 shadow-xl sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-56"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                    boxShadow: "var(--shadow-elevated)",
                  }}
                >
                  <div className="border-b px-3 py-2" style={{ borderColor: "var(--border-subtle)" }}>
                    <p className="truncate text-sm font-bold">{user?.profile.fullName}</p>
                    <p className="truncate text-xs" style={{ color: "var(--text-muted)" }}>
                      {user?.email}
                    </p>
                  </div>
                  <Link
                    href="/profile"
                    onClick={() => setProfileMenuOpen(false)}
                    className="mt-1 flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium hover:opacity-80"
                  >
                    <User className="h-4 w-4" aria-hidden="true" />
                    {t("nav.profile")}
                  </Link>
                  <Link
                    href="/settings"
                    onClick={() => setProfileMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium hover:opacity-80"
                  >
                    <Settings className="h-4 w-4" aria-hidden="true" />
                    {t("nav.settings")}
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold text-red-700 hover:bg-red-50"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    {t("common.signOut")}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {(!isOnline || reconnecting) && (
          <div
            role="status"
            aria-live="polite"
            className="border-b px-4 py-2 text-xs font-semibold sm:px-6"
            style={{
              backgroundColor: !isOnline ? "var(--badge-warn-bg)" : "var(--accent-soft)",
              color: !isOnline ? "var(--badge-warn-text)" : "var(--accent)",
              borderColor: "var(--border-subtle)",
            }}
          >
            {!isOnline ? t("common.offlineBanner") : t("common.reconnectingBanner")}
          </div>
        )}

        {user && !user.emailVerified && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 text-xs font-medium sm:px-6"
            style={{ backgroundColor: "var(--badge-warn-bg)", color: "var(--badge-warn-text)", borderColor: "var(--border-subtle)" }}
          >
            <span>{t("common.verifyBanner", { email: user.email })}</span>
            <Link href="/verify-email" className="font-bold underline">
              {t("common.verifyEmailLink")}
            </Link>
          </div>
        )}

        <main id="main-content" tabIndex={-1} className="flex-1 px-4 py-6 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:pb-10">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Mobile Navigation"
            className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r p-5 shadow-2xl"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <div className="flex items-center justify-between">
              <SeasonaBrand href="/dashboard" />
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <nav aria-label="Mobile" className="mt-6 flex-1 space-y-1 overflow-y-auto">
              {visibleNav.map((item) => {
                const active = pathname === item.href;
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileNavOpen(false)}
                    className="flex min-h-[46px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold"
                    style={{
                      backgroundColor: active ? "var(--accent-soft)" : "transparent",
                      color: active ? "var(--accent)" : "var(--text-secondary)",
                    }}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                    <span>{t(item.key)}</span>
                  </Link>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Mobile Bottom Quick Bar */}
      <nav
        aria-label="Quick mobile navigation"
        className="fixed bottom-0 inset-x-0 z-30 flex items-center justify-around border-t pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] lg:hidden"
        style={{
          backgroundColor: "var(--bg-nav)",
          borderColor: "var(--border-subtle)",
          backdropFilter: "blur(10px)",
        }}
      >
        {[
          { href: "/dashboard", key: "nav.home", icon: LayoutDashboard },
          { href: "/today", key: "nav.today", icon: Sun },
          { href: "/tasks", key: "nav.tasks", icon: ListChecks },
          { href: "/calendar", key: "nav.calendar", icon: Calendar },
          { href: "/settings", key: "nav.settings", icon: Settings },
        ].map((item) => {
          const active = pathname === item.href;
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className="flex min-h-[44px] min-w-0 flex-1 flex-col items-center justify-center rounded-lg px-1 py-1 text-[11px] font-semibold"
              style={{ color: active ? "var(--accent)" : "var(--text-muted)" }}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span className="truncate max-w-full">{t(item.key)}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
