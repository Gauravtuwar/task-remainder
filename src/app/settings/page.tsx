"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  Download,
  Globe,
  LogOut,
  Palette,
  Play,
  Shield,
  Sliders,
  Trash2,
  User,
  Volume2,
  VolumeX,
} from "lucide-react";
import type {
  AppLanguage,
  FontScale,
  NotificationCategoryKey,
  SeasonCalendar,
  SeasonId,
  SoundChoice,
  ThemeMode,
} from "@/types/seasona";
import { AppShell } from "@/components/AppShell";
import { InstallAppButton } from "@/components/InstallAppButton";
import { SeasonIcon } from "@/components/SeasonBadge";
import { useSeasona } from "@/components/SeasonaProvider";
import {
  clearAndroidUserData,
  getAndroidCapabilities,
  openAndroidExactAlarmSettings,
  requestAndroidBatteryExemption,
  requestAndroidNotificationPermission,
  scheduleTestNativeAndroidAlarm,
  type AndroidBridgeCapabilities,
} from "@/lib/android-bridge";
import { normalizeNotificationSettings } from "@/lib/notifications-config";
import {
  formatLocalizedDate,
  LANGUAGE_OPTIONS,
  translateDayName,
  translateSeasonInfo,
} from "@/lib/i18n";
import { SEASON_THEMES } from "@/lib/seasons";
import { playNotificationSound, SOUND_OPTIONS } from "@/lib/sound";
import { readResponseJson } from "@/lib/http";

const COMMON_TIMEZONES = [
  "Asia/Kolkata",
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Dubai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function SettingsPage() {
  const router = useRouter();
  const {
    user,
    setUser,
    refreshUser,
    updatePreferencesState,
    language,
    setLanguage,
    t,
    capabilities,
    showToast,
  } = useSeasona();

  const [fullName, setFullName] = useState(user?.profile.fullName || "");
  const [bio, setBio] = useState(user?.profile.bio || "");
  const [timezone, setTimezone] = useState(user?.profile.timezone || "UTC");
  const [locationLabel, setLocationLabel] = useState(user?.profile.locationLabel || "");
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwMessage, setPwMessage] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);

  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [activeDevices, setActiveDevices] = useState<
    Array<{
      id: string;
      deviceLabel: string;
      createdAt: string;
      lastActivityAt: string;
      expiresAt: string;
      isCurrent: boolean;
    }>
  >([]);
  const [devicesLoading, setDevicesLoading] = useState(true);
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(null);
  const [androidCaps, setAndroidCaps] = useState<AndroidBridgeCapabilities>(() =>
    getAndroidCapabilities(),
  );

  useEffect(() => {
    const syncAndroidCaps = () => setAndroidCaps(getAndroidCapabilities());
    const t = setTimeout(syncAndroidCaps, 0);
    window.addEventListener("focus", syncAndroidCaps);
    return () => {
      clearTimeout(t);
      window.removeEventListener("focus", syncAndroidCaps);
    };
  }, []);
  const deleteDialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    if (!user) {
      fetch("/api/auth/me", { cache: "no-store" })
        .then(async (r) => {
          const d = await readResponseJson<{ user: unknown }>(r);
          if (!r.ok || !d?.user) router.push("/login");
        })
        .catch(() => router.push("/login"));
      return;
    }
    const t = setTimeout(() => {
      setFullName(user.profile.fullName);
      setBio(user.profile.bio);
      setTimezone(user.profile.timezone);
      setLocationLabel(user.profile.locationLabel);
    }, 0);
    return () => clearTimeout(t);
  }, [user, router]);

  useEffect(() => {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => setPushSubscribed(Boolean(sub)))
        .catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    fetch("/api/account/sessions", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok || cancelled) return;
        const d = await readResponseJson<{
          sessions?: Array<{
            id: string;
            deviceLabel: string;
            createdAt: string;
            lastActivityAt: string;
            expiresAt: string;
            isCurrent: boolean;
          }>;
        }>(r);
        if (!cancelled && d?.sessions) {
          setActiveDevices(d.sessions);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setDevicesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await fetch("/api/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fullName, bio, timezone, locationLabel }),
      });
      const data = await readResponseJson<{ error?: string }>(res);
      if (!res.ok) throw new Error(data?.error || "Could not update profile.");
      await refreshUser();
      showToast(t("settings.profileUpdatedToast"));
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMessage(null);
    setPwError(null);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      });
      const data = await readResponseJson<{ message?: string; error?: string }>(res);
      if (!res.ok) {
        setPwError(data?.error || "Could not change password.");
      } else {
        setPwMessage(data?.message || "Password updated.");
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      }
    } catch {
      setPwError("Network error while changing password.");
    }
  };

  const handleToggleWebPush = async () => {
    if (typeof Notification === "undefined" || !("serviceWorker" in navigator)) {
      showToast(t("settings.pushUnsupported"));
      return;
    }
    if (!capabilities.webPushConfigured || !capabilities.vapidPublicKey) {
      showToast(t("settings.pushNoVapid"));
      return;
    }

    const reg = await navigator.serviceWorker.ready;
    if (pushSubscribed) {
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      setPushSubscribed(false);
      showToast(t("settings.pushUnsubscribed"));
      return;
    }

    const perm = await Notification.requestPermission();
    if (perm !== "granted") {
      showToast(t("notifications.permissionNotGranted"));
      return;
    }

    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(capabilities.vapidPublicKey),
    });
    const json = sub.toJSON();
    await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(json),
    });
    setPushSubscribed(true);
    showToast(t("settings.pushEnabledToast"));
  };

  const handleDeleteAccount = async () => {
    const res = await fetch("/api/account", { method: "DELETE" });
    if (res.ok) {
      clearAndroidUserData();
      setUser(null);
      router.push("/");
      router.refresh();
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    clearAndroidUserData();
    setUser(null);
    router.push("/login");
    router.refresh();
  };

  const handleRevokeDevice = async (sessionId: string) => {
    setRevokingSessionId(sessionId);
    try {
      const res = await fetch(`/api/account/sessions?id=${encodeURIComponent(sessionId)}`, {
        method: "DELETE",
      });
      const data = await readResponseJson<{
        error?: string;
        signedOutCurrentDevice?: boolean;
      }>(res);
      if (!res.ok) {
        showToast(data?.error || "Could not sign out device.");
        return;
      }
      if (data?.signedOutCurrentDevice) {
        clearAndroidUserData();
        setUser(null);
        router.push("/login");
        router.refresh();
        return;
      }
      setActiveDevices((prev) => prev.filter((item) => item.id !== sessionId));
      showToast(t("settings.deviceSignedOut"));
    } catch {
      showToast(t("settings.deviceSignOutError"));
    } finally {
      setRevokingSessionId(null);
    }
  };

  if (!user) return null;
  const prefs = user.preferences;

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold sm:text-3xl">{t("settings.pageTitle")}</h1>
          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
            {t("settings.pageSubtitle")}
          </p>
        </div>

        {/* App Language */}
        <section
          className="rounded-2xl border p-6"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5">
            <Globe className="h-5 w-5" style={{ color: "var(--accent)" }} aria-hidden="true" />
            <h2 className="text-lg font-bold">{t("settings.languageSectionTitle")}</h2>
          </div>
          <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
            {t("settings.languageSectionDesc")}
          </p>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 sm:items-end">
            <div>
              <label htmlFor="app-language" className="mb-1 block text-sm font-semibold">
                {t("settings.languageLabel")}
              </label>
              <select
                id="app-language"
                value={language}
                onChange={async (e) => {
                  const nextLang = e.target.value as AppLanguage;
                  await setLanguage(nextLang);
                  const chosen = LANGUAGE_OPTIONS.find((l) => l.id === nextLang);
                  const msg =
                    nextLang === "hi"
                      ? `भाषा बदलकर ${chosen?.displayLabel || "हिन्दी"} की गई।`
                      : nextLang === "mr"
                        ? `भाषा बदलून ${chosen?.displayLabel || "मराठी"} केली.`
                        : `Language updated to ${chosen?.displayLabel || "English"}.`;
                  showToast(msg);
                }}
                className="min-h-[44px] w-full rounded-xl border px-3 text-sm font-medium"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                {LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.displayLabel}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              {t("settings.languageHelper")}
            </p>
          </div>
        </section>

        {/* 1. Seasonal Appearance */}
        <section
          className="rounded-2xl border p-6"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5">
            <Palette className="h-5 w-5" style={{ color: "var(--accent)" }} aria-hidden="true" />
            <h2 className="text-lg font-bold">{t("settings.seasonalTitle")}</h2>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="theme-mode" className="mb-1 block text-sm font-semibold">
                {t("settings.themeModeLabel")}
              </label>
              <select
                id="theme-mode"
                value={prefs.themeMode}
                onChange={(e) =>
                  updatePreferencesState({ themeMode: e.target.value as ThemeMode })
                }
                className="min-h-[44px] w-full rounded-xl border px-3 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <option value="auto">{t("settings.themeModeAuto")}</option>
                <option value="manual">{t("settings.themeModeManual")}</option>
              </select>
            </div>

            <div>
              <label htmlFor="season-cal" className="mb-1 block text-sm font-semibold">
                {t("settings.calendarLabel")}
              </label>
              <select
                id="season-cal"
                value={prefs.seasonCalendar}
                onChange={(e) =>
                  updatePreferencesState({ seasonCalendar: e.target.value as SeasonCalendar })
                }
                className="min-h-[44px] w-full rounded-xl border px-3 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <option value="auto">{t("settings.calendarAuto")}</option>
                <option value="indian">{t("settings.calendarIndian")}</option>
                <option value="northern">{t("settings.calendarNorthern")}</option>
                <option value="southern">{t("settings.calendarSouthern")}</option>
              </select>
            </div>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            {(Object.keys(SEASON_THEMES) as SeasonId[]).map((s) => {
              const selected = prefs.themeMode === "manual" && prefs.manualSeason === s;
              const sInfo = translateSeasonInfo(language, s);
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => updatePreferencesState({ themeMode: "manual", manualSeason: s })}
                  className="flex flex-col items-start rounded-2xl border p-3.5 text-left transition-all"
                  style={{
                    backgroundColor: selected ? "var(--accent-soft)" : "var(--bg-surface-soft)",
                    borderColor: selected ? "var(--accent)" : "var(--border-subtle)",
                  }}
                >
                  <div className="flex items-center gap-2 font-bold text-sm">
                    <SeasonIcon season={s} className="h-4 w-4" />
                    <span>{sInfo.name}</span>
                  </div>
                  <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
                    {sInfo.indianName}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Easy Mode & Accessibility */}
        <section
          className="rounded-2xl border p-6"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5">
            <Sliders className="h-5 w-5" style={{ color: "var(--accent)" }} aria-hidden="true" />
            <h2 className="text-lg font-bold">{t("settings.accessibilityTitle")}</h2>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex cursor-pointer items-center justify-between rounded-xl border p-3.5" style={{ borderColor: "var(--border-subtle)" }}>
              <div>
                <span className="block text-sm font-bold">{t("settings.easyModeLabel")}</span>
                <span className="text-xs" style={{ color: "var(--text-muted)" }}>{t("settings.easyModeHint")}</span>
              </div>
              <input
                type="checkbox"
                checked={prefs.easyMode}
                onChange={(e) => updatePreferencesState({ easyMode: e.target.checked })}
                className="h-5 w-5"
                style={{ accentColor: "var(--accent)" }}
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border p-3.5" style={{ borderColor: "var(--border-subtle)" }}>
              <div>
                <span className="block text-sm font-bold">{t("settings.highContrastLabel")}</span>
                <span className="text-xs" style={{ color: "var(--text-muted)" }}>{t("settings.highContrastHint")}</span>
              </div>
              <input
                type="checkbox"
                checked={prefs.highContrast}
                onChange={(e) => updatePreferencesState({ highContrast: e.target.checked })}
                className="h-5 w-5"
                style={{ accentColor: "var(--accent)" }}
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border p-3.5" style={{ borderColor: "var(--border-subtle)" }}>
              <div>
                <span className="block text-sm font-bold">{t("settings.reducedMotionLabel")}</span>
                <span className="text-xs" style={{ color: "var(--text-muted)" }}>{t("settings.reducedMotionHint")}</span>
              </div>
              <input
                type="checkbox"
                checked={prefs.reducedMotion}
                onChange={(e) => updatePreferencesState({ reducedMotion: e.target.checked })}
                className="h-5 w-5"
                style={{ accentColor: "var(--accent)" }}
              />
            </label>

            <div className="rounded-xl border p-3.5" style={{ borderColor: "var(--border-subtle)" }}>
              <label htmlFor="font-scale" className="block text-sm font-bold">
                {t("settings.fontSizeLabel")}
              </label>
              <select
                id="font-scale"
                value={prefs.fontScale}
                onChange={(e) => updatePreferencesState({ fontScale: e.target.value as FontScale })}
                className="mt-1.5 min-h-[38px] w-full rounded-lg border px-2 text-xs font-semibold"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <option value="small">{t("settings.fontSmall")}</option>
                <option value="medium">{t("settings.fontMedium")}</option>
                <option value="large">{t("settings.fontLarge")}</option>
                <option value="xlarge">{t("settings.fontXlarge")}</option>
              </select>
            </div>
          </div>
        </section>

        {/* 3. Notifications & Sound Preferences */}
        <section
          className="rounded-2xl border p-6"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5">
            <Bell className="h-5 w-5" style={{ color: "var(--accent)" }} aria-hidden="true" />
            <h2 className="text-lg font-bold">{t("settings.notifSectionTitle")}</h2>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="min-w-0">
              <label htmlFor="sound-choice" className="mb-1 block text-sm font-semibold">
                {t("settings.notifChimeLabel")}
              </label>
              <div className="flex min-w-0 gap-2">
                <select
                  id="sound-choice"
                  value={prefs.soundChoice}
                  onChange={(e) =>
                    updatePreferencesState({ soundChoice: e.target.value as SoundChoice })
                  }
                  className="min-h-[44px] w-full min-w-0 flex-1 rounded-xl border px-3 text-sm"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                >
                  {SOUND_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label} — {opt.description}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => playNotificationSound(prefs.soundChoice, prefs.soundVolume)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("common.preview")}
                </button>
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor="sound-vol" className="text-sm font-semibold">
                  {t("settings.volumeLabel", { volume: prefs.soundVolume })}
                </label>
                <button
                  type="button"
                  onClick={() => updatePreferencesState({ soundEnabled: !prefs.soundEnabled })}
                  className="inline-flex items-center gap-1 text-xs font-semibold"
                  style={{ color: "var(--accent)" }}
                >
                  {prefs.soundEnabled ? <Volume2 className="h-4 w-4" aria-hidden="true" /> : <VolumeX className="h-4 w-4" aria-hidden="true" />}
                  {prefs.soundEnabled ? t("settings.soundOn") : t("settings.soundMuted")}
                </button>
              </div>
              <input
                id="sound-vol"
                type="range"
                min={0}
                max={100}
                value={prefs.soundVolume}
                onChange={(e) => updatePreferencesState({ soundVolume: Number(e.target.value) })}
                className="mt-2 w-full"
                style={{ accentColor: "var(--accent)" }}
              />
            </div>

            <div>
              <label htmlFor="default-rem" className="mb-1 block text-sm font-semibold">
                {t("settings.defaultReminderLabel")}
              </label>
              <select
                id="default-rem"
                value={prefs.defaultReminderMinutes}
                onChange={(e) =>
                  updatePreferencesState({ defaultReminderMinutes: Number(e.target.value) })
                }
                className="min-h-[44px] w-full rounded-xl border px-3 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <option value={0}>{t("settings.remAtTime")}</option>
                <option value={5}>{t("settings.remMinsBefore", { mins: 5 })}</option>
                <option value={10}>{t("settings.remMinsBefore", { mins: 10 })}</option>
                <option value={15}>{t("settings.remMinsBefore", { mins: 15 })}</option>
                <option value={30}>{t("settings.remMinsBefore", { mins: 30 })}</option>
                <option value={60}>{t("settings.remHourBefore")}</option>
              </select>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4" style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}>
            <div>
              <p className="text-sm font-bold">{t("settings.webPushTitle")}</p>
              <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                {t("settings.webPushDesc")}
              </p>
              {!capabilities.webPushConfigured && (
                <p className="mt-1 text-[11px]" style={{ color: "var(--text-muted)" }}>
                  {t("settings.pushNoVapid")}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={handleToggleWebPush}
              className="min-h-[42px] rounded-xl px-4 py-2 text-xs font-semibold"
              style={{
                backgroundColor: pushSubscribed ? "var(--bg-surface)" : "var(--accent)",
                color: pushSubscribed ? "var(--text-primary)" : "var(--accent-contrast)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              {pushSubscribed ? t("settings.disableWebPush") : t("settings.enableWebPush")}
            </button>
          </div>

          <div className="mt-4">
            <InstallAppButton />
          </div>

          {/* Notification Categories, Quiet Hours & Lock-Screen Privacy */}
          {(() => {
            const notifCfg = normalizeNotificationSettings(prefs.notificationSettings);
            const categoryList: Array<{ key: NotificationCategoryKey; labelKey: string }> = [
              { key: "tasks", labelKey: "settings.catTasks" },
              { key: "habits", labelKey: "settings.catHabits" },
              { key: "streaks", labelKey: "settings.catStreaks" },
              { key: "planner", labelKey: "settings.catPlanner" },
              { key: "calendar", labelKey: "settings.catCalendar" },
              { key: "alarms", labelKey: "settings.catAlarms" },
            ];
            return (
              <div className="mt-4 space-y-4 rounded-xl border p-4" style={{ borderColor: "var(--border-subtle)" }}>
                <div>
                  <p className="text-sm font-bold">{t("settings.categoriesTitle")}</p>
                  <div className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {categoryList.map((cat) => (
                      <label
                        key={cat.key}
                        className="flex min-h-[42px] cursor-pointer items-center justify-between rounded-xl border px-3 py-2"
                        style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface-soft)" }}
                      >
                        <span className="text-xs font-semibold">{t(cat.labelKey)}</span>
                        <input
                          type="checkbox"
                          checked={notifCfg.categories[cat.key]}
                          onChange={(e) =>
                            updatePreferencesState({
                              notificationSettings: {
                                ...notifCfg,
                                categories: {
                                  ...notifCfg.categories,
                                  [cat.key]: e.target.checked,
                                },
                              },
                            })
                          }
                          className="h-4 w-4"
                          style={{ accentColor: "var(--accent)" }}
                        />
                      </label>
                    ))}
                  </div>
                </div>

                <div className="border-t pt-3" style={{ borderColor: "var(--border-subtle)" }}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold">{t("settings.quietHoursTitle")}</p>
                      <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
                        {t("settings.quietHoursDesc")}
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      aria-label={t("settings.quietHoursTitle")}
                      checked={notifCfg.quietHoursEnabled}
                      onChange={(e) =>
                        updatePreferencesState({
                          notificationSettings: {
                            ...notifCfg,
                            quietHoursEnabled: e.target.checked,
                          },
                        })
                      }
                      className="h-5 w-5"
                      style={{ accentColor: "var(--accent)" }}
                    />
                  </div>
                  {notifCfg.quietHoursEnabled && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-1.5 text-xs font-semibold">
                        <span>{t("settings.quietStart")}</span>
                        <input
                          type="time"
                          value={notifCfg.quietHoursStart}
                          onChange={(e) =>
                            updatePreferencesState({
                              notificationSettings: {
                                ...notifCfg,
                                quietHoursStart: e.target.value,
                              },
                            })
                          }
                          className="min-h-[38px] rounded-lg border px-2 text-xs"
                          style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                        />
                      </label>
                      <label className="flex items-center gap-1.5 text-xs font-semibold">
                        <span>{t("settings.quietEnd")}</span>
                        <input
                          type="time"
                          value={notifCfg.quietHoursEnd}
                          onChange={(e) =>
                            updatePreferencesState({
                              notificationSettings: {
                                ...notifCfg,
                                quietHoursEnd: e.target.value,
                              },
                            })
                          }
                          className="min-h-[38px] rounded-lg border px-2 text-xs"
                          style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                        />
                      </label>
                    </div>
                  )}
                </div>

                <label
                  className="flex min-h-[42px] cursor-pointer items-center justify-between border-t pt-3"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <span className="text-xs font-semibold">{t("settings.lockScreenPrivacy")}</span>
                  <input
                    type="checkbox"
                    checked={notifCfg.hideSensitiveOnLockScreen}
                    onChange={(e) =>
                      updatePreferencesState({
                        notificationSettings: {
                          ...notifCfg,
                          hideSensitiveOnLockScreen: e.target.checked,
                        },
                      })
                    }
                    className="h-5 w-5"
                    style={{ accentColor: "var(--accent)" }}
                  />
                </label>

                {androidCaps.available && (
                  <div className="space-y-2.5 border-t pt-3" style={{ borderColor: "var(--border-subtle)" }}>
                    <p className="text-sm font-bold">{t("settings.androidSectionTitle")}</p>
                    <div className="flex flex-wrap gap-2 text-xs">
                      <span
                        className="rounded-lg border px-2.5 py-1 font-semibold"
                        style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface-soft)" }}
                      >
                        {androidCaps.canScheduleExactAlarms
                          ? t("settings.androidExactReady")
                          : t("settings.androidExactMissing")}
                      </span>
                      <span
                        className="rounded-lg border px-2.5 py-1 font-semibold"
                        style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface-soft)" }}
                      >
                        {androidCaps.hasNotificationPermission
                          ? t("settings.androidNotifReady")
                          : t("settings.androidNotifMissing")}
                      </span>
                      <span
                        className="rounded-lg border px-2.5 py-1 font-semibold"
                        style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface-soft)" }}
                      >
                        {androidCaps.isIgnoringBatteryOptimizations
                          ? t("settings.androidBatteryOk")
                          : t("settings.androidBatteryRestricted")}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {!androidCaps.canScheduleExactAlarms && (
                        <button
                          type="button"
                          onClick={() => openAndroidExactAlarmSettings()}
                          className="min-h-[38px] rounded-xl px-3 text-xs font-semibold"
                          style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                        >
                          {t("settings.androidGrantExact")}
                        </button>
                      )}
                      {!androidCaps.hasNotificationPermission && (
                        <button
                          type="button"
                          onClick={() => requestAndroidNotificationPermission()}
                          className="min-h-[38px] rounded-xl px-3 text-xs font-semibold"
                          style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                        >
                          {t("settings.androidGrantNotif")}
                        </button>
                      )}
                      {!androidCaps.isIgnoringBatteryOptimizations && (
                        <button
                          type="button"
                          onClick={() => requestAndroidBatteryExemption()}
                          className="min-h-[38px] rounded-xl border px-3 text-xs font-semibold"
                          style={{ borderColor: "var(--border-strong)" }}
                        >
                          {t("settings.androidExemptBattery")}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (scheduleTestNativeAndroidAlarm()) {
                            showToast(t("settings.androidTestAlarmToast"));
                          }
                        }}
                        className="min-h-[38px] rounded-xl border px-3 text-xs font-semibold"
                        style={{ borderColor: "var(--border-strong)" }}
                      >
                        {t("settings.androidTestAlarmBtn")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <label className="flex cursor-pointer items-center justify-between rounded-xl border p-3" style={{ borderColor: "var(--border-subtle)" }}>
              <span className="text-sm font-semibold">{t("settings.morningSummary")}</span>
              <input
                type="checkbox"
                checked={prefs.morningSummaryEnabled}
                onChange={(e) => updatePreferencesState({ morningSummaryEnabled: e.target.checked })}
                className="h-5 w-5"
                style={{ accentColor: "var(--accent)" }}
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between rounded-xl border p-3" style={{ borderColor: "var(--border-subtle)" }}>
              <span className="text-sm font-semibold">{t("settings.eveningSummary")}</span>
              <input
                type="checkbox"
                checked={prefs.eveningSummaryEnabled}
                onChange={(e) => updatePreferencesState({ eveningSummaryEnabled: e.target.checked })}
                className="h-5 w-5"
                style={{ accentColor: "var(--accent)" }}
              />
            </label>
            <div>
              <label htmlFor="week-start" className="mb-1 block text-xs font-semibold">
                {t("settings.weekStartsOn")}
              </label>
              <select
                id="week-start"
                value={prefs.weekStartsOn}
                onChange={(e) => updatePreferencesState({ weekStartsOn: Number(e.target.value) })}
                className="min-h-[40px] w-full rounded-xl border px-3 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <option value={1}>{translateDayName(language, 1)}</option>
                <option value={0}>{translateDayName(language, 0)}</option>
              </select>
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center justify-between rounded-xl border p-3" style={{ borderColor: "var(--border-subtle)" }}>
              <span className="text-sm font-semibold">{t("settings.weeklyReportToggle")}</span>
              <input
                type="checkbox"
                checked={prefs.weeklyReportEnabled !== false}
                onChange={(e) => updatePreferencesState({ weeklyReportEnabled: e.target.checked })}
                className="h-5 w-5"
                style={{ accentColor: "var(--accent)" }}
              />
            </label>
            <div>
              <label htmlFor="weekly-report-day" className="mb-1 block text-xs font-semibold">
                {t("settings.weeklyReportDay")}
              </label>
              <select
                id="weekly-report-day"
                value={prefs.weeklyReportDay ?? 0}
                onChange={(e) => updatePreferencesState({ weeklyReportDay: Number(e.target.value) })}
                className="min-h-[40px] w-full rounded-xl border px-3 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                {[0, 1, 2, 3, 4, 5, 6].map((dayIdx) => (
                  <option key={dayIdx} value={dayIdx}>
                    {translateDayName(language, dayIdx)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </section>

        {/* 4. Profile & Timezone */}
        <section
          className="rounded-2xl border p-6"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center gap-2.5">
            <User className="h-5 w-5" style={{ color: "var(--accent)" }} aria-hidden="true" />
            <h2 className="text-lg font-bold">{t("settings.profileSectionTitle")}</h2>
          </div>

          <form onSubmit={handleSaveProfile} className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="set-name" className="mb-1 block text-sm font-semibold">
                {t("settings.fullNameLabel")}
              </label>
              <input
                id="set-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border px-3.5 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </div>

            <div>
              <label htmlFor="set-tz" className="mb-1 block text-sm font-semibold">
                {t("settings.timezoneLabel")}
              </label>
              <select
                id="set-tz"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border px-3 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                {!COMMON_TIMEZONES.includes(timezone) && <option value={timezone}>{timezone}</option>}
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="set-loc" className="mb-1 block text-sm font-semibold">
                {t("settings.locationLabel")}
              </label>
              <input
                id="set-loc"
                type="text"
                value={locationLabel}
                onChange={(e) => setLocationLabel(e.target.value)}
                placeholder={t("settings.locationPlaceholder")}
                className="min-h-[44px] w-full rounded-xl border px-3.5 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </div>

            <div>
              <label htmlFor="set-bio" className="mb-1 block text-sm font-semibold">
                {t("settings.bioLabel")}
              </label>
              <input
                id="set-bio"
                type="text"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder={t("settings.bioPlaceholder")}
                className="min-h-[44px] w-full rounded-xl border px-3.5 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </div>

            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={savingProfile}
                className="min-h-[44px] rounded-xl px-5 py-2 text-sm font-semibold"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                {savingProfile ? t("common.saving") : t("settings.saveProfileBtn")}
              </button>
            </div>
          </form>
        </section>

        {/* 5. Security, Password & Calendar Connections */}
        <div className="grid gap-6 lg:grid-cols-2">
          <section
            className="rounded-2xl border p-6"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <div className="flex items-center gap-2.5">
              <Shield className="h-5 w-5" style={{ color: "var(--accent)" }} aria-hidden="true" />
              <h2 className="text-lg font-bold">{t("settings.securityTitle")}</h2>
            </div>

            {user.authProvider === "google" ? (
              <p className="mt-3 text-sm" style={{ color: "var(--text-secondary)" }}>
                {t("settings.googleSecurityNote")}
              </p>
            ) : (
              <form onSubmit={handleChangePassword} className="mt-4 space-y-3">
                <div>
                  <label htmlFor="cur-pw" className="mb-1 block text-xs font-semibold">
                    {t("settings.currentPassword")}
                  </label>
                  <input
                    id="cur-pw"
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border px-3 text-sm"
                    style={{ borderColor: "var(--border-strong)" }}
                  />
                </div>
                <div>
                  <label htmlFor="new-pw" className="mb-1 block text-xs font-semibold">
                    {t("settings.newPassword")}
                  </label>
                  <input
                    id="new-pw"
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border px-3 text-sm"
                    style={{ borderColor: "var(--border-strong)" }}
                  />
                </div>
                <div>
                  <label htmlFor="conf-pw" className="mb-1 block text-xs font-semibold">
                    {t("settings.confirmNewPassword")}
                  </label>
                  <input
                    id="conf-pw"
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border px-3 text-sm"
                    style={{ borderColor: "var(--border-strong)" }}
                  />
                </div>
                {pwError && <p className="text-xs font-semibold text-red-700">{pwError}</p>}
                {pwMessage && <p className="text-xs font-semibold text-green-700">{pwMessage}</p>}
                <button
                  type="submit"
                  className="min-h-[42px] rounded-xl border px-4 py-2 text-xs font-semibold"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  {t("settings.changePasswordBtn")}
                </button>
              </form>
            )}
          </section>

          {/* Data Export, Calendar & Account Actions */}
          <section
            className="space-y-5 rounded-2xl border p-6"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <div>
              <div className="flex items-center gap-2.5">
                <Download className="h-5 w-5" style={{ color: "var(--accent)" }} aria-hidden="true" />
                <h2 className="text-lg font-bold">{t("settings.exportTitle")}</h2>
              </div>
              <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                {t("settings.exportDesc")}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href="/api/calendar/export?format=json"
                  className="inline-flex min-h-[40px] items-center rounded-xl border px-3.5 text-xs font-semibold"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  {t("settings.exportJson")}
                </a>
                <a
                  href="/api/calendar/export?format=csv"
                  className="inline-flex min-h-[40px] items-center rounded-xl border px-3.5 text-xs font-semibold"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  {t("settings.exportCsv")}
                </a>
                <a
                  href="/api/calendar/export?format=ics"
                  className="inline-flex min-h-[40px] items-center rounded-xl border px-3.5 text-xs font-semibold"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  {t("settings.exportIcs")}
                </a>
                <Link
                  href="/calendar"
                  className="inline-flex min-h-[40px] items-center rounded-xl px-3.5 text-xs font-semibold"
                  style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                >
                  {t("settings.calendarConnections")}
                </Link>
                <Link
                  href="/widget"
                  className="inline-flex min-h-[40px] items-center rounded-xl border px-3.5 text-xs font-semibold"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  {t("settings.openWidget")}
                </Link>
              </div>
              <p className="mt-2.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                {t("settings.pwaInstallHint")}
              </p>
            </div>

            <div className="border-t pt-4" style={{ borderColor: "var(--border-subtle)" }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold">
                  {t("settings.activeDevicesTitle", { count: activeDevices.length })}
                </h3>
                <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                  {t("settings.autoLogoutHint")}
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {devicesLoading ? (
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {t("settings.loadingDevices")}
                  </p>
                ) : activeDevices.length === 0 ? (
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {t("settings.noDevices")}
                  </p>
                ) : (
                  activeDevices.map((device) => (
                    <div
                      key={device.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs"
                      style={{
                        borderColor: "var(--border-subtle)",
                        backgroundColor: "var(--bg-surface-soft)",
                      }}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                          <span className="truncate">{device.deviceLabel}</span>
                          {device.isCurrent && (
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                              style={{
                                backgroundColor: "var(--accent-soft)",
                                color: "var(--accent)",
                              }}
                            >
                              {t("settings.thisDevice")}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {t("settings.lastActive", {
                            date: formatLocalizedDate(language, device.lastActivityAt),
                          })}{" "}
                          ·{" "}
                          {t("settings.expiresAt", {
                            date: formatLocalizedDate(language, device.expiresAt),
                          })}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={revokingSessionId === device.id}
                        onClick={() => handleRevokeDevice(device.id)}
                        className="min-h-[36px] shrink-0 rounded-lg border px-3 text-[11px] font-semibold disabled:opacity-50"
                        style={{ borderColor: "var(--border-strong)" }}
                      >
                        {revokingSessionId === device.id ? t("common.signingOut") : t("common.signOut")}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="border-t pt-4" style={{ borderColor: "var(--border-subtle)" }}>
              <h3 className="text-sm font-bold">{t("settings.accountControlsTitle")}</h3>
              <div className="mt-3 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-4 text-xs font-semibold"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  {t("common.signOut")}
                </button>
                <button
                  type="button"
                  onClick={() => deleteDialogRef.current?.showModal()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-4 text-xs font-semibold text-red-800"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  {t("settings.deleteAccountBtn")}
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Native Delete Account Confirmation Dialog */}
      <dialog
        ref={deleteDialogRef}
        aria-labelledby="del-acc-title"
        className="m-auto w-[min(92vw,420px)] rounded-2xl border p-6 shadow-2xl"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <h2 id="del-acc-title" className="text-lg font-bold text-red-800">
          {t("settings.deleteDialogTitle")}
        </h2>
        <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
          {t("settings.deleteDialogDesc")}
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <button
            type="button"
            autoFocus
            onClick={() => deleteDialogRef.current?.close()}
            className="min-h-[44px] rounded-xl border px-4 text-sm font-semibold"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            {t("settings.keepAccountBtn")}
          </button>
          <button
            type="button"
            onClick={handleDeleteAccount}
            className="min-h-[44px] rounded-xl bg-red-700 px-4 text-sm font-semibold text-white"
          >
            {t("settings.deletePermanentBtn")}
          </button>
        </div>
      </dialog>
    </AppShell>
  );
}
