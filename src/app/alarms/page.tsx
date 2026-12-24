"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlarmClock,
  Bell,
  Calendar,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Music,
  Play,
  Plus,
  Square,
  Trash2,
  Upload,
  Vibrate,
} from "lucide-react";
import type {
  AlarmRecord,
  AlarmRepeatType,
  AlarmRingtoneId,
  TaskRecord,
} from "@/types/seasona";
import { AppShell } from "@/components/AppShell";
import { useSeasona } from "@/components/SeasonaProvider";
import { ALARM_RINGTONES, alarmAudioPlayer } from "@/lib/alarm-audio";
import {
  describeAlarmRepeat,
  format12HourParts,
  formatAlarmCountdown,
  to24HourTime,
  WEEKDAY_LABELS,
} from "@/lib/alarms";
import { getTodayDateString, resolveDeviceTimeZone } from "@/lib/dates";
import {
  getAndroidCapabilities,
  openAndroidExactAlarmSettings,
  requestAndroidBatteryExemption,
  requestAndroidNotificationPermission,
  scheduleTestNativeAndroidAlarm,
  type AndroidBridgeCapabilities,
} from "@/lib/android-bridge";
import { isVibrationSupported } from "@/lib/haptics";
import { translateDayName } from "@/lib/i18n";
import { readResponseJson } from "@/lib/http";

function getToneTranslationKey(id: AlarmRingtoneId): string {
  switch (id) {
    case "default":
      return "alarms.toneDefault";
    case "bell-tower":
      return "alarms.toneBellTower";
    case "rooster-morning":
      return "alarms.toneRooster";
    case "crystal-chime":
      return "alarms.toneCrystal";
    case "gentle-breeze":
      return "alarms.toneBreeze";
    case "custom":
      return "alarms.toneCustom";
  }
}

function AlarmsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    user,
    capabilities,
    showToast,
    triggerAlarmPreview,
    alarms,
    nextAlarm,
    alarmsLoaded,
    refreshAlarms,
    language,
    t,
  } = useSeasona();

  const tz = resolveDeviceTimeZone(user?.profile.timezone);
  const today = getTodayDateString(tz);

  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [loading, setLoading] = useState(() => !alarmsLoaded);
  const [nowTick, setNowTick] = useState(() => new Date());
  const [androidCaps, setAndroidCaps] = useState<AndroidBridgeCapabilities>(() =>
    getAndroidCapabilities(),
  );

  useEffect(() => {
    const syncCaps = () => setAndroidCaps(getAndroidCapabilities());
    const timer = setTimeout(syncCaps, 0);
    window.addEventListener("focus", syncCaps);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", syncCaps);
    };
  }, []);

  // Form modal/card state
  const [formOpen, setFormOpen] = useState(false);
  const [editingAlarm, setEditingAlarm] = useState<AlarmRecord | null>(null);
  const [title, setTitle] = useState("Morning Wake-Up");
  const [description, setDescription] = useState("");
  const [hour12, setHour12] = useState(7);
  const [minute, setMinute] = useState(0);
  const [period, setPeriod] = useState<"AM" | "PM">("AM");
  const [alarmDate, setAlarmDate] = useState(today);
  const [repeatType, setRepeatType] = useState<AlarmRepeatType>("daily");
  const [repeatDays, setRepeatDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [ringtone, setRingtone] = useState<AlarmRingtoneId>("default");
  const [customRingtoneUrl, setCustomRingtoneUrl] = useState<string | null>(null);
  const [customRingtoneName, setCustomRingtoneName] = useState<string | null>(null);
  const [vibrationEnabled, setVibrationEnabled] = useState(true);
  const [associatedTaskId, setAssociatedTaskId] = useState<string>("");

  const [saving, setSaving] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [previewingSound, setPreviewingSound] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notifPerm, setNotifPerm] = useState<string>("default");
  const vibSupported = isVibrationSupported();
  const deepLinkedHandledRef = useRef<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [, tasksRes] = await Promise.all([
        refreshAlarms({ ifStaleMs: 10_000 }),
        fetch("/api/tasks?filter=pending", { cache: "no-store" }),
      ]);
      if (tasksRes.status === 401) {
        router.push("/login");
        return;
      }
      if (tasksRes.ok) {
        const td = await readResponseJson<{ tasks?: TaskRecord[] }>(tasksRes);
        if (td?.tasks) {
          setTasks(td.tasks);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [refreshAlarms, router]);

  useEffect(() => {
    const init = setTimeout(() => {
      if (typeof Notification !== "undefined") {
        setNotifPerm(Notification.permission);
      }
      void loadData();
    }, 0);
    const tick = setInterval(() => setNowTick(new Date()), 30_000);
    return () => {
      clearTimeout(init);
      clearInterval(tick);
      alarmAudioPlayer.stop();
    };
  }, [loadData]);

  // Handle ?ring=<alarmId> deep link from Web Push notification click
  useEffect(() => {
    const ringId = searchParams.get("ring");
    if (!ringId || deepLinkedHandledRef.current === ringId || alarms.length === 0) return;
    const target = alarms.find((a) => a.id === ringId);
    if (target) {
      deepLinkedHandledRef.current = ringId;
      triggerAlarmPreview(target);
    }
  }, [searchParams, alarms, triggerAlarmPreview]);

  const openCreateForm = () => {
    setEditingAlarm(null);
    setTitle(t("alarms.defaultMorningTitle"));
    setDescription("");
    setHour12(7);
    setMinute(0);
    setPeriod("AM");
    setAlarmDate(today);
    setRepeatType("daily");
    setRepeatDays([1, 2, 3, 4, 5]);
    setRingtone("default");
    setCustomRingtoneUrl(null);
    setCustomRingtoneName(null);
    setVibrationEnabled(true);
    setAssociatedTaskId("");
    setFormError(null);
    setFormOpen(true);
  };

  const openEditForm = (alarm: AlarmRecord) => {
    const parts = format12HourParts(alarm.alarmTime);
    setEditingAlarm(alarm);
    setTitle(alarm.title);
    setDescription(alarm.description);
    setHour12(parts.hour12);
    setMinute(parts.minute);
    setPeriod(parts.period);
    setAlarmDate(alarm.alarmDate || today);
    setRepeatType(alarm.repeatType);
    setRepeatDays(alarm.repeatDays.length > 0 ? alarm.repeatDays : [1, 2, 3, 4, 5]);
    setRingtone(alarm.ringtone);
    setCustomRingtoneUrl(alarm.customRingtoneUrl);
    setCustomRingtoneName(alarm.customRingtoneName);
    setVibrationEnabled(alarm.vibrationEnabled);
    setAssociatedTaskId(alarm.associatedTaskId || "");
    setFormError(null);
    setFormOpen(true);
  };

  const handleToggleDay = (day: number) => {
    setRepeatDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b),
    );
  };

  const handleAudioPreview = async () => {
    alarmAudioPlayer.unlock();
    if (previewingSound) {
      alarmAudioPlayer.stop();
      setPreviewingSound(false);
      return;
    }
    if (ringtone === "custom" && !customRingtoneUrl) {
      const msg = t("alarms.customUploadMissing");
      setFormError(msg);
      showToast(msg);
      return;
    }
    setFormError(null);
    const res = await alarmAudioPlayer.play({
      ringtone,
      customRingtoneUrl,
      loop: false,
      onEnded: () => setPreviewingSound(false),
      onError: (msg) => {
        setPreviewingSound(false);
        setFormError(msg);
        showToast(msg);
      },
    });
    if (res.playing) {
      setPreviewingSound(true);
    } else if (res.blockedByAutoplay) {
      showToast(t("alarms.previewAutoplayToast"));
    } else {
      const msg = res.errorMessage || t("alarms.customUploadMissing");
      setFormError(msg);
      showToast(msg);
    }
  };

  const handleUploadCustomRingtone = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    alarmAudioPlayer.unlock();
    setUploadingAudio(true);
    setFormError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/alarms/ringtone", { method: "POST", body: fd });
      const data = await readResponseJson<{
        fileName?: string;
        fileUrl?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data?.fileUrl) {
        throw new Error(data?.error || "Could not upload ringtone audio.");
      }
      setCustomRingtoneUrl(data.fileUrl);
      setCustomRingtoneName(data.fileName || file.name);
      setRingtone("custom");
      showToast(t("alarms.customUploadSuccess"));
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : "Audio upload failed.");
    } finally {
      e.target.value = "";
      setUploadingAudio(false);
    }
  };

  const handleSaveAlarm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    alarmAudioPlayer.unlock();
    if (ringtone === "custom" && !customRingtoneUrl) {
      setFormError(t("alarms.customUploadMissing"));
      return;
    }
    setSaving(true);
    setFormError(null);
    alarmAudioPlayer.stop();
    setPreviewingSound(false);

    const alarmTime = to24HourTime(hour12, minute, period);
    const payload = {
      title: title.trim(),
      description: description.trim(),
      alarmTime,
      alarmDate: repeatType === "once" ? alarmDate || today : null,
      timezone: tz,
      repeatType,
      repeatDays: repeatType === "custom" ? repeatDays : [],
      ringtone,
      customRingtoneUrl: ringtone === "custom" ? customRingtoneUrl : customRingtoneUrl,
      customRingtoneName,
      vibrationEnabled,
      associatedTaskId: associatedTaskId || null,
    };

    try {
      const url = editingAlarm
        ? `/api/alarms/${encodeURIComponent(editingAlarm.id)}`
        : "/api/alarms";
      const method = editingAlarm ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await readResponseJson<{ alarm?: AlarmRecord; error?: string }>(res);
      if (!res.ok) {
        throw new Error(data?.error || `Failed to save alarm (${res.status}).`);
      }
      setFormOpen(false);
      setEditingAlarm(null);
      showToast(editingAlarm ? t("alarms.alarmUpdatedToast") : t("alarms.alarmSavedToast"));
      await loadData();
      window.dispatchEvent(new CustomEvent("tasker:alarms-updated"));
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : "Could not save alarm.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (alarm: AlarmRecord) => {
    const res = await fetch(`/api/alarms/${encodeURIComponent(alarm.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isEnabled: !alarm.isEnabled }),
    });
    if (res.ok) {
      showToast(alarm.isEnabled ? t("alarms.alarmPausedToast") : t("alarms.alarmEnabledToast"));
      await loadData();
      window.dispatchEvent(new CustomEvent("tasker:alarms-updated"));
    }
  };

  const handleDeleteAlarm = async (alarmId: string) => {
    const res = await fetch(`/api/alarms/${encodeURIComponent(alarmId)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      showToast(t("alarms.alarmDeletedToast"));
      await loadData();
      window.dispatchEvent(new CustomEvent("tasker:alarms-updated"));
    }
  };

  const handleRequestNotifications = async () => {
    if (typeof Notification === "undefined") {
      showToast(t("alarms.browserNotifsUnavailableToast"));
      return;
    }
    const p = await Notification.requestPermission();
    setNotifPerm(p);
    showToast(p === "granted" ? t("notifications.desktopEnabledToast") : t("notifications.permissionNotGranted"));
  };

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2 text-2xl font-extrabold sm:text-3xl">
              <AlarmClock className="h-7 w-7 shrink-0" style={{ color: "var(--accent)" }} aria-hidden="true" />
              {t("alarms.pageTitle")}
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              {t("alarms.pageSubtitle")}
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold shadow-sm"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("alarms.newAlarmBtn")}
          </button>
        </div>

        {/* Next Alarm Countdown Banner */}
        <section
          aria-label={t("alarms.nextAlarmLabel")}
          className="rounded-3xl border p-5 sm:p-6"
          style={{
            background: "var(--hero-gradient)",
            borderColor: "var(--border-subtle)",
            boxShadow: "var(--shadow-card)",
          }}
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                {t("alarms.nextAlarmLabel")}
              </p>
              {nextAlarm ? (
                <>
                  <div className="mt-1 flex flex-wrap items-baseline gap-2">
                    <span className="text-3xl font-extrabold tabular-nums sm:text-4xl">
                      {format12HourParts(nextAlarm.alarmTime).display}
                    </span>
                    <span
                      className="rounded-full px-2.5 py-0.5 text-xs font-bold"
                      style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                    >
                      {formatAlarmCountdown(nextAlarm.effectiveTriggerAt, nowTick)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-semibold">
                    {nextAlarm.title} ·{" "}
                    <span style={{ color: "var(--text-secondary)" }}>
                      {describeAlarmRepeat(
                        nextAlarm.repeatType,
                        nextAlarm.repeatDays,
                        nextAlarm.alarmDate,
                      )}
                    </span>
                  </p>
                </>
              ) : (
                <p className="mt-1 text-base font-bold" style={{ color: "var(--text-secondary)" }}>
                  {t("alarms.noActiveAlarms")}
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {nextAlarm && (
                <button
                  type="button"
                  onClick={() => triggerAlarmPreview(nextAlarm)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold shadow-sm"
                  style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
                >
                  <Play className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} aria-hidden="true" />
                  {t("alarms.previewFullScreen")}
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Create / Edit Alarm Form */}
        {formOpen && (
          <form
            onSubmit={handleSaveAlarm}
            aria-label={editingAlarm ? t("alarms.editAlarmTitle") : t("alarms.createAlarmTitle")}
            className="rounded-3xl border p-5 sm:p-6"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-strong)",
              boxShadow: "var(--shadow-elevated)",
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: "var(--border-subtle)" }}>
              <h2 className="text-lg font-extrabold">
                {editingAlarm ? t("alarms.editAlarmTitle") : t("alarms.createAlarmTitle")}
              </h2>
              <button
                type="button"
                onClick={() => {
                  alarmAudioPlayer.stop();
                  setPreviewingSound(false);
                  setFormOpen(false);
                }}
                className="rounded-xl border px-3 py-1.5 text-xs font-semibold"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                {t("common.cancel")}
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-medium text-red-800"
              >
                {formError}
              </div>
            )}

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {/* Time Picker (AM/PM) */}
              <div>
                <label className="mb-1.5 block text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  Alarm Time (AM / PM)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Hour"
                    value={hour12}
                    onChange={(e) => setHour12(Number(e.target.value))}
                    className="min-h-[44px] rounded-xl border px-3 text-base font-bold"
                    style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                  >
                    {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, "0")}
                      </option>
                    ))}
                  </select>
                  <span className="text-lg font-bold">:</span>
                  <select
                    aria-label="Minute"
                    value={minute}
                    onChange={(e) => setMinute(Number(e.target.value))}
                    className="min-h-[44px] rounded-xl border px-3 text-base font-bold"
                    style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                  >
                    {Array.from({ length: 60 }, (_, m) => (
                      <option key={m} value={m}>
                        {String(m).padStart(2, "0")}
                      </option>
                    ))}
                  </select>
                  <div className="inline-flex rounded-xl border p-0.5" style={{ borderColor: "var(--border-strong)" }}>
                    {(["AM", "PM"] as const).map((mer) => (
                      <button
                        key={mer}
                        type="button"
                        onClick={() => setPeriod(mer)}
                        className="min-h-[38px] rounded-lg px-3 text-xs font-bold"
                        style={{
                          backgroundColor: period === mer ? "var(--accent)" : "transparent",
                          color: period === mer ? "var(--accent-contrast)" : "var(--text-secondary)",
                        }}
                      >
                        {mer}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Repeat Schedule */}
              <div>
                <label htmlFor="alarm-repeat" className="mb-1.5 block text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  {t("alarms.repeatLabel")}
                </label>
                <select
                  id="alarm-repeat"
                  value={repeatType}
                  onChange={(e) => setRepeatType(e.target.value as AlarmRepeatType)}
                  className="min-h-[44px] w-full rounded-xl border px-3 text-sm font-semibold"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                >
                  <option value="once">{t("alarms.repeatOnce")}</option>
                  <option value="daily">{t("alarms.repeatDaily")}</option>
                  <option value="weekdays">{t("alarms.repeatWeekdays")}</option>
                  <option value="weekends">{t("alarms.repeatWeekends")}</option>
                  <option value="custom">{t("alarms.repeatCustom")}</option>
                </select>
              </div>

              {repeatType === "once" && (
                <div>
                  <label htmlFor="alarm-date" className="mb-1.5 block text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                    {t("alarms.dateLabel")}
                  </label>
                  <input
                    id="alarm-date"
                    type="date"
                    value={alarmDate}
                    min={today}
                    onChange={(e) => setAlarmDate(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border px-3 text-sm"
                    style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                  />
                </div>
              )}

              {repeatType === "custom" && (
                <div className="md:col-span-2">
                  <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                    {t("alarms.selectDaysLabel")}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {WEEKDAY_LABELS.map((w) => {
                      const active = repeatDays.includes(w.day);
                      return (
                        <button
                          key={w.day}
                          type="button"
                          onClick={() => handleToggleDay(w.day)}
                          className="min-h-[38px] min-w-[48px] rounded-xl border px-3 text-xs font-bold"
                          style={{
                            borderColor: active ? "var(--accent)" : "var(--border-subtle)",
                            backgroundColor: active ? "var(--accent)" : "var(--bg-surface-soft)",
                            color: active ? "var(--accent-contrast)" : "var(--text-primary)",
                          }}
                        >
                          {translateDayName(language, w.day, true)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Title & Description */}
              <div>
                <label htmlFor="alarm-title" className="mb-1.5 block text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  {t("alarms.alarmTitleLabel")}
                </label>
                <input
                  id="alarm-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t("alarms.alarmTitlePlaceholder")}
                  className="min-h-[44px] w-full rounded-xl border px-3 text-sm"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                />
              </div>

              <div>
                <label htmlFor="alarm-task-link" className="mb-1.5 block text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  {t("alarms.linkedTaskLabel")}
                </label>
                <select
                  id="alarm-task-link"
                  value={associatedTaskId}
                  onChange={(e) => setAssociatedTaskId(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border px-3 text-sm"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                >
                  <option value="">{t("alarms.noLinkedTask")}</option>
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title} ({t.scheduledDate})
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label htmlFor="alarm-desc" className="mb-1.5 block text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  {t("alarms.descriptionLabel")}
                </label>
                <input
                  id="alarm-desc"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t("alarms.notePlaceholder")}
                  className="min-h-[44px] w-full rounded-xl border px-3 text-sm"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                />
              </div>

              {/* Ringtone Picker & Custom Authorized Upload */}
              <div className="md:col-span-2">
                <label htmlFor="alarm-ringtone" className="mb-1.5 block text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  {t("alarms.ringtoneLabel")}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    id="alarm-ringtone"
                    value={ringtone}
                    onChange={(e) => setRingtone(e.target.value as AlarmRingtoneId)}
                    className="min-h-[44px] min-w-0 flex-1 rounded-xl border px-3 text-sm"
                    style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                  >
                    {ALARM_RINGTONES.map((r) => (
                      <option key={r.id} value={r.id}>
                        {t(getToneTranslationKey(r.id))}
                        {r.id === "custom" && customRingtoneName ? ` (${customRingtoneName})` : ""}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={handleAudioPreview}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold"
                    style={{ borderColor: "var(--border-strong)" }}
                  >
                    {previewingSound ? (
                      <>
                        <Square className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("common.stop")}
                      </>
                    ) : (
                      <>
                        <Music className="h-3.5 w-3.5" aria-hidden="true" />
                        {t("common.preview")}
                      </>
                    )}
                  </button>

                  <label
                    title={
                      capabilities.storageMode === "unconfigured"
                        ? "Custom audio upload requires Supabase Storage configuration in production."
                        : undefined
                    }
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold ${
                      capabilities.storageMode === "unconfigured"
                        ? "cursor-not-allowed opacity-60"
                        : "cursor-pointer"
                    }`}
                    style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface-soft)" }}
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    {uploadingAudio ? t("alarms.uploadingBtn") : t("alarms.uploadAudioBtn")}
                    <input
                      type="file"
                      accept=".mp3,.wav,.ogg,.m4a,.aac,audio/*"
                      disabled={uploadingAudio || capabilities.storageMode === "unconfigured"}
                      onChange={handleUploadCustomRingtone}
                      className="sr-only"
                    />
                  </label>
                </div>
                {ringtone === "custom" && customRingtoneName && customRingtoneUrl && (
                  <p className="mt-1.5 text-xs font-semibold" style={{ color: "var(--accent)" }}>
                    {t("alarms.selectedCustomAudio", { name: customRingtoneName })}
                  </p>
                )}
                <p className="mt-1.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                  {t("alarms.ringtoneHelper")}
                </p>
                {capabilities.storageMode === "unconfigured" && (
                  <p className="mt-1 text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Custom audio upload is unavailable until Supabase Storage is configured; built-in ringtones remain active.
                  </p>
                )}
              </div>

              {/* Vibration Option */}
              <div className="md:col-span-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={vibrationEnabled}
                    onChange={(e) => setVibrationEnabled(e.target.checked)}
                    className="h-4 w-4 rounded"
                    style={{ accentColor: "var(--accent)" }}
                  />
                  <Vibrate className="h-4 w-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
                  {t("alarms.vibrationLabel")}
                </label>
                <p className="mt-0.5 pl-6 text-[11px]" style={{ color: "var(--text-muted)" }}>
                  {vibSupported ? t("alarms.vibSupportedText") : t("alarms.vibUnsupportedText")}
                </p>
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-semibold shadow-sm disabled:opacity-60"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {saving ? t("common.saving") : editingAlarm ? t("alarms.updateAlarmBtn") : t("alarms.saveAlarmBtn")}
              </button>
            </div>
          </form>
        )}

        {/* Alarms List */}
        <section aria-label="Configured alarms" className="space-y-3">
          {loading ? (
            <div
              className="h-28 animate-pulse rounded-2xl border"
              style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
            />
          ) : alarms.length === 0 ? (
            <div
              className="rounded-2xl border p-8 text-center"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <AlarmClock className="mx-auto h-9 w-9" style={{ color: "var(--accent)" }} aria-hidden="true" />
              <h2 className="mt-3 text-base font-bold">{t("alarms.noAlarmsTitle")}</h2>
              <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
                {t("alarms.noAlarmsDesc")}
              </p>
            </div>
          ) : (
            alarms.map((alarm) => {
              const parts = format12HourParts(alarm.alarmTime);
              const toneLabel = t(getToneTranslationKey(alarm.ringtone));
              return (
                <article
                  key={alarm.id}
                  className="flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between"
                  style={{
                    backgroundColor: alarm.isEnabled ? "var(--bg-surface)" : "var(--bg-surface-soft)",
                    borderColor: "var(--border-subtle)",
                    opacity: alarm.isEnabled ? 1 : 0.72,
                    boxShadow: alarm.isEnabled ? "var(--shadow-card)" : "none",
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-2.5">
                      <span className="text-2xl font-extrabold tabular-nums">
                        {parts.display}
                      </span>
                      <span className="text-base font-bold">{alarm.title}</span>
                      {alarm.activeState === "snoozed" && alarm.snoozedUntil && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                          style={{ backgroundColor: "var(--badge-warn-bg)", color: "var(--badge-warn-text)" }}
                        >
                          Snoozed · {formatAlarmCountdown(alarm.snoozedUntil, nowTick)}
                        </span>
                      )}
                    </div>

                    {alarm.description && (
                      <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                        {alarm.description}
                      </p>
                    )}

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" style={{ color: "var(--text-muted)" }}>
                      <span className="inline-flex items-center gap-1 font-medium">
                        <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                        {describeAlarmRepeat(alarm.repeatType, alarm.repeatDays, alarm.alarmDate)}
                      </span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1">
                        <Music className="h-3.5 w-3.5" aria-hidden="true" />
                        {alarm.ringtone === "custom" && alarm.customRingtoneName
                          ? alarm.customRingtoneName
                          : toneLabel}
                      </span>
                      {alarm.isEnabled && alarm.effectiveTriggerAt && (
                        <>
                          <span>·</span>
                          <span className="font-semibold" style={{ color: "var(--accent)" }}>
                            {formatAlarmCountdown(alarm.effectiveTriggerAt, nowTick)}
                          </span>
                        </>
                      )}
                    </div>

                    {alarm.associatedTaskId && alarm.associatedTaskTitle && (
                      <div className="mt-2">
                        <Link
                          href="/tasks"
                          className="inline-flex items-center gap-1 text-xs font-semibold hover:underline"
                          style={{ color: "var(--accent)" }}
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          Linked Task: {alarm.associatedTaskTitle}
                        </Link>
                      </div>
                    )}
                  </div>

                  {/* Alarm Item Controls */}
                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    <button
                      type="button"
                      onClick={() => triggerAlarmPreview(alarm)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border px-3 text-xs font-semibold"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      {t("alarms.testRingBtn")}
                    </button>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={alarm.isEnabled}
                      onClick={() => handleToggleEnabled(alarm)}
                      className="min-h-[38px] rounded-xl border px-3 text-xs font-bold"
                      style={{
                        borderColor: alarm.isEnabled ? "var(--accent)" : "var(--border-strong)",
                        backgroundColor: alarm.isEnabled ? "var(--accent-soft)" : "transparent",
                        color: alarm.isEnabled ? "var(--accent)" : "var(--text-muted)",
                      }}
                    >
                      {alarm.isEnabled ? t("common.on") : t("common.off")}
                    </button>

                    <button
                      type="button"
                      aria-label={`Edit ${alarm.title}`}
                      onClick={() => openEditForm(alarm)}
                      className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <Edit3 className="h-4 w-4" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      aria-label={`Delete ${alarm.title}`}
                      onClick={() => handleDeleteAlarm(alarm.id)}
                      className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border text-red-700 hover:bg-red-50"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </section>

        {/* Honest Platform Capabilities & Background Limitations Card */}
        <section
          aria-label="Platform capabilities and background alarm behavior"
          className="rounded-2xl border p-5 text-xs leading-relaxed"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-bold" style={{ color: "var(--text-primary)" }}>
              <Bell className="h-4 w-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
              {t("alarms.platformTitle")}
            </h2>
            {notifPerm !== "granted" && (
              <button
                type="button"
                onClick={handleRequestNotifications}
                className="min-h-[36px] rounded-xl px-3 text-xs font-semibold"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                {t("alarms.browserNotifsBtn")}
              </button>
            )}
          </div>
          <ul className="mt-2.5 space-y-1.5">
            <li>
              <strong style={{ color: "var(--text-primary)" }}>{t("alarms.platformRule1Title")}</strong>{" "}
              {t("alarms.platformRule1Body")}
            </li>
            <li>
              <strong style={{ color: "var(--text-primary)" }}>{t("alarms.platformRule2Title")}</strong>{" "}
              {capabilities.webPushConfigured
                ? t("alarms.platformRule2BodyWebPush")
                : t("alarms.platformRule2BodyLocal")}
            </li>
            <li>
              <strong style={{ color: "var(--text-primary)" }}>{t("alarms.platformRule3Title")}</strong>{" "}
              {t("alarms.platformRule3Body")}
            </li>
          </ul>
          {androidCaps.available && (
            <div className="mt-3 space-y-2 border-t pt-3" style={{ borderColor: "var(--border-subtle)" }}>
              <p className="font-bold" style={{ color: "var(--text-primary)" }}>
                {t("settings.androidSectionTitle")}
              </p>
              <div className="flex flex-wrap gap-2">
                {!androidCaps.canScheduleExactAlarms && (
                  <button
                    type="button"
                    onClick={() => openAndroidExactAlarmSettings()}
                    className="min-h-[36px] rounded-xl px-3 text-xs font-semibold"
                    style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                  >
                    {t("settings.androidGrantExact")}
                  </button>
                )}
                {!androidCaps.hasNotificationPermission && (
                  <button
                    type="button"
                    onClick={() => requestAndroidNotificationPermission()}
                    className="min-h-[36px] rounded-xl px-3 text-xs font-semibold"
                    style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                  >
                    {t("settings.androidGrantNotif")}
                  </button>
                )}
                {!androidCaps.isIgnoringBatteryOptimizations && (
                  <button
                    type="button"
                    onClick={() => requestAndroidBatteryExemption()}
                    className="min-h-[36px] rounded-xl border px-3 text-xs font-semibold"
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
                  className="min-h-[36px] rounded-xl border px-3 text-xs font-semibold"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  {t("settings.androidTestAlarmBtn")}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}

export default function AlarmsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">Loading alarms...</div>}>
      <AlarmsPageInner />
    </Suspense>
  );
}
