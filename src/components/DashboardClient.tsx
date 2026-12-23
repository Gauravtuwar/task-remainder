"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  CloudSun,
  Coffee,
  Mic,
  Plus,
  Sparkles,
  Target,
} from "lucide-react";
import type { DailyPlanRecord, TaskRecord } from "@/types/seasona";
import { AppShell } from "@/components/AppShell";
import { useSeasona } from "@/components/SeasonaProvider";
import { StreakSection, type InitialStreakPayload } from "@/components/StreakSection";
import { TaskCard } from "@/components/TaskCard";
import {
  addDaysToDateString,
  formatFullHeaderDate,
  formatReadableDate,
  formatTimeDisplay,
  getTimeGreeting,
  getTodayDateString,
  isTaskOverdue,
  resolveDeviceTimeZone,
} from "@/lib/dates";
import {
  formatLocalizedNumber,
  translateCategoryName,
  translateSeasonInfo,
} from "@/lib/i18n";
import { SEASON_THEMES } from "@/lib/seasons";
import { readResponseJson } from "@/lib/http";

const FocusModeModal = dynamic(
  () => import("@/components/FocusModeModal").then((m) => m.FocusModeModal),
  { ssr: false },
);
const TaskFormModal = dynamic(
  () => import("@/components/TaskFormModal").then((m) => m.TaskFormModal),
  { ssr: false },
);
const AiDailyPlannerPanel = dynamic(
  () => import("@/components/AiDailyPlannerPanel").then((m) => m.AiDailyPlannerPanel),
  {
    loading: () => (
      <div
        className="min-h-[228px] animate-pulse rounded-3xl border"
        style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
      />
    ),
  },
);

export function DashboardClient({
  initialTasks,
  initialStreakData,
  initialPlan,
  initialPlanLoaded,
}: {
  initialTasks?: TaskRecord[];
  initialStreakData?: InitialStreakPayload | null;
  initialPlan?: DailyPlanRecord | null;
  initialPlanLoaded?: boolean;
}) {
  const router = useRouter();
  const { user, activeSeason, showToast, updatePreferencesState, refreshNotifications, language, locale, t } =
    useSeasona();

  const hasInitialTasks = initialTasks !== undefined;
  const [tasks, setTasks] = useState<TaskRecord[]>(() => initialTasks ?? []);
  const [loading, setLoading] = useState(() => !hasInitialTasks);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickTime, setQuickTime] = useState("");
  const [quickAdding, setQuickAdding] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);
  const [focusOpen, setFocusOpen] = useState(false);
  const [streakRefreshKey, setStreakRefreshKey] = useState(0);
  const [weather, setWeather] = useState<{ temperatureC: number | null } | null>(null);
  const quickAddInFlightRef = useRef(false);
  const skippedInitialTaskFetchRef = useRef(hasInitialTasks);

  const tz = resolveDeviceTimeZone(user?.profile.timezone);
  const today = getTodayDateString(tz);
  const weekEnd = addDaysToDateString(today, 7);
  const easyMode = Boolean(user?.preferences.easyMode);

  const loadTasks = useCallback(async () => {
    try {
      const res = await fetch("/api/tasks", { cache: "no-store" });
      if (res.status === 401) {
        const d = await readResponseJson<{ sessionExpired?: boolean }>(res);
        router.push(d?.sessionExpired ? "/login?reason=session_expired" : "/login");
        return;
      }
      if (res.ok) {
        const d = (await res.json()) as { tasks: TaskRecord[] };
        setTasks(d.tasks || []);
        setStreakRefreshKey((k) => k + 1);
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  const currentUserId = user?.id ?? null;
  useEffect(() => {
    let active = true;
    if (!currentUserId) {
      fetch("/api/auth/me", { cache: "no-store" })
        .then(async (r) => {
          const d = await readResponseJson<{ user: unknown; sessionExpired?: boolean }>(r);
          if (active && (!r.ok || !d?.user)) {
            router.push(d?.sessionExpired ? "/login?reason=session_expired" : "/login");
          }
        })
        .catch(() => {
          if (active) router.push("/login");
        });
    } else if (skippedInitialTaskFetchRef.current) {
      skippedInitialTaskFetchRef.current = false;
      setLoading(false);
    } else {
      fetch("/api/tasks", { cache: "no-store" })
        .then(async (res) => {
          if (!active) return;
          if (res.status === 401) {
            const d = await readResponseJson<{ sessionExpired?: boolean }>(res);
            router.push(d?.sessionExpired ? "/login?reason=session_expired" : "/login");
            return;
          }
          if (res.ok) {
            const d = (await res.json()) as { tasks: TaskRecord[] };
            setTasks(d.tasks || []);
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [currentUserId, router]);

  useEffect(() => {
    const onReconnect = () => {
      void loadTasks();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        void loadTasks();
      }
    };
    window.addEventListener("tasker:reconnected", onReconnect);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("tasker:reconnected", onReconnect);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [loadTasks]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("auth") === "google") {
      showToast(t("auth.signedInGoogleToast"));
      sp.delete("auth");
      const nextUrl =
        window.location.pathname + (sp.toString() ? `?${sp.toString()}` : "");
      window.history.replaceState({}, "", nextUrl);
    }
  }, [showToast, t]);

  useEffect(() => {
    if (!user?.preferences.showWeather) {
      return;
    }
    let active = true;
    fetch("/api/weather")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d && d.temperatureC !== null) setWeather(d);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user?.preferences.showWeather]);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim() || quickAddInFlightRef.current) return;
    quickAddInFlightRef.current = true;
    setQuickAdding(true);
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: quickTitle.trim(),
          scheduledDate: today,
          startTime: quickTime || null,
          priority: "normal",
          categoryName: "Personal",
        }),
      });
      if (res.ok) {
        const created = await readResponseJson<{ task?: TaskRecord }>(res);
        setQuickTitle("");
        setQuickTime("");
        showToast(t("dashboard.taskAddedTodayToast"));
        if (created?.task) {
          setTasks((prev) => [created.task!, ...prev]);
          setStreakRefreshKey((k) => k + 1);
        } else {
          await loadTasks();
        }
        refreshNotifications();
      }
    } finally {
      quickAddInFlightRef.current = false;
      setQuickAdding(false);
    }
  };

  const handleVoiceQuickAdd = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast(t("dashboard.voiceNotSupported"));
      return;
    }
    const rec = new SpeechRec() as {
      lang: string;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      start: () => void;
    };
    rec.lang = locale;
    rec.onresult = (ev) => {
      const spoken = ev.results?.[0]?.[0]?.transcript || "";
      if (spoken) setQuickTitle((p) => (p ? `${p} ${spoken}` : spoken));
    };
    rec.start();
  };

  const handleEnableWeather = () => {
    if (!navigator.geolocation) {
      updatePreferencesState({ showWeather: true });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        updatePreferencesState({
          showWeather: true,
          weatherLat: pos.coords.latitude,
          weatherLon: pos.coords.longitude,
        });
      },
      () => {
        showToast(t("dashboard.locationDeclined"));
        updatePreferencesState({ showWeather: true });
      },
    );
  };

  const handleEditTask = useCallback((task: TaskRecord) => {
    setEditingTask(task);
    setModalOpen(true);
  }, []);

  const handlePlanApplied = useCallback(async () => {
    await loadTasks();
    refreshNotifications();
  }, [loadTasks, refreshNotifications]);

  const {
    totalTasksCount,
    totalPendingCount,
    totalCompletedCount,
    todayTasks,
    overdueTasks,
    pendingToday,
    completedToday,
    upcomingTasks,
    completionPct,
    taskSignature,
  } = useMemo(() => {
    let pendingCount = 0;
    let completedCount = 0;
    const todayList: TaskRecord[] = [];
    const overdueList: TaskRecord[] = [];
    const pendingTodayList: TaskRecord[] = [];
    const completedTodayList: TaskRecord[] = [];
    const upcomingList: TaskRecord[] = [];
    const sigParts: string[] = [];

    for (const item of tasks) {
      if (item.status === "pending") pendingCount += 1;
      else if (item.status === "completed") completedCount += 1;

      if (item.scheduledDate === today) {
        todayList.push(item);
        if (item.status === "pending") pendingTodayList.push(item);
        else if (item.status === "completed") completedTodayList.push(item);
      }
      if (isTaskOverdue(item.scheduledDate, item.startTime, item.status, tz)) {
        overdueList.push(item);
      }
      if (item.status === "pending" && item.scheduledDate > today && item.scheduledDate <= weekEnd) {
        upcomingList.push(item);
      }
      sigParts.push(`${item.id}:${item.status}:${item.scheduledDate}:${item.startTime || ""}`);
    }

    const pct =
      todayList.length > 0 ? Math.round((completedTodayList.length / todayList.length) * 100) : 0;

    return {
      totalTasksCount: tasks.length,
      totalPendingCount: pendingCount,
      totalCompletedCount: completedCount,
      todayTasks: todayList,
      overdueTasks: overdueList,
      pendingToday: pendingTodayList,
      completedToday: completedTodayList,
      upcomingTasks: upcomingList,
      completionPct: pct,
      taskSignature: sigParts.join("|"),
    };
  }, [tasks, today, weekEnd, tz]);

  const seasonMeta = SEASON_THEMES[activeSeason];
  const greeting = getTimeGreeting(tz, new Date(), language);
  const seasonTranslated = translateSeasonInfo(language, activeSeason);

  return (
    <AppShell onTaskMutated={loadTasks}>
      <div className="space-y-6">
        {/* Top Personalized Greeting Banner */}
        <section
          className="rounded-3xl border p-6 sm:p-7"
          style={{
            background: "var(--hero-gradient)",
            borderColor: "var(--border-subtle)",
            boxShadow: "var(--shadow-card)",
          }}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p
                suppressHydrationWarning
                className="text-xs font-bold uppercase tracking-wider"
                style={{ color: "var(--accent)" }}
              >
                {formatFullHeaderDate(tz, new Date(), locale)}
              </p>
              <h1 suppressHydrationWarning className="mt-1 text-2xl font-extrabold sm:text-3xl">
                {greeting}, {user?.profile.fullName.split(" ")[0] || t("dashboard.friendFallback")}!
              </h1>
              <p className="mt-1.5 text-sm sm:text-base" style={{ color: "var(--text-secondary)" }}>
                {language !== "en"
                  ? seasonTranslated.tagline
                  : greeting === "Good morning"
                    ? t("dashboard.morningGreetingSub")
                    : seasonMeta.greeting}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {user?.preferences.showWeather && weather?.temperatureC !== null && weather?.temperatureC !== undefined ? (
                <div
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold"
                  style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                >
                  <CloudSun className="h-4 w-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
                  <span>{formatLocalizedNumber(language, Math.round(weather.temperatureC))}°C</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleEnableWeather}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                >
                  <CloudSun className="h-4 w-4" aria-hidden="true" />
                  {t("dashboard.showWeather")}
                </button>
              )}

              <button
                type="button"
                onClick={() => setFocusOpen(true)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
              >
                <Target className="h-4 w-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
                {t("dashboard.focusMode")}
              </button>

              <button
                type="button"
                onClick={() => {
                  setEditingTask(null);
                  setModalOpen(true);
                }}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold shadow-sm"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t("dashboard.newTask")}
              </button>
            </div>
          </div>

          {/* Quick Add Task Bar */}
          <form onSubmit={handleQuickAdd} className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <label htmlFor="quick-add-input" className="visually-hidden">
              {t("dashboard.quickAddTitle")}
            </label>
            <input
              id="quick-add-input"
              type="text"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder={t("dashboard.quickAddPlaceholder")}
              className="min-h-[48px] flex-1 rounded-2xl border px-4 py-2.5 text-sm sm:text-base"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
            />
            <div className="flex gap-2">
              <label htmlFor="quick-add-time" className="visually-hidden">
                {t("tasks.fieldStartTime")}
              </label>
              <input
                id="quick-add-time"
                type="time"
                value={quickTime}
                onChange={(e) => setQuickTime(e.target.value)}
                className="min-h-[48px] rounded-2xl border px-3 py-2 text-sm"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
              />
              <button
                type="button"
                onClick={handleVoiceQuickAdd}
                aria-label={t("voice.openAria")}
                className="inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-2xl border"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
              >
                <Mic className="h-5 w-5" aria-hidden="true" />
              </button>
              <button
                type="submit"
                disabled={quickAdding || !quickTitle.trim()}
                className="min-h-[48px] rounded-2xl px-5 py-2.5 text-sm font-semibold disabled:opacity-60"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                {quickAdding ? t("dashboard.addingBtn") : t("dashboard.quickAddBtn")}
              </button>
            </div>
          </form>
        </section>

        {/* Daily Fire Streak Section */}
        <StreakSection refreshKey={streakRefreshKey} initialData={initialStreakData} />

        {/* Overview KPI Strip */}
        <section aria-label={t("dashboard.productivityOverview")} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              label: t("dashboard.totalTasks"),
              value: formatLocalizedNumber(language, totalTasksCount),
              sub: t("dashboard.pendingCompletedSummary", {
                pending: formatLocalizedNumber(language, totalPendingCount),
                completed: formatLocalizedNumber(language, totalCompletedCount),
              }),
            },
            {
              label: t("tasks.todayTitle"),
              value: formatLocalizedNumber(language, todayTasks.length),
              sub: t("dashboard.completedPctSummary", {
                completed: formatLocalizedNumber(language, completedToday.length),
                pct: formatLocalizedNumber(language, completionPct),
              }),
            },
            {
              label: t("dashboard.upcoming7Days"),
              value: formatLocalizedNumber(language, upcomingTasks.length),
              sub: t("dashboard.scheduledAhead"),
            },
            {
              label: t("dashboard.overdue"),
              value: formatLocalizedNumber(language, overdueTasks.length),
              sub: overdueTasks.length > 0 ? t("dashboard.easyReschedule") : t("dashboard.allCaughtUp"),
              alert: overdueTasks.length > 0,
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border p-4 sm:p-5"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: stat.alert ? "#dc2626" : "var(--border-subtle)",
                boxShadow: "var(--shadow-card)",
              }}
            >
              <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                {stat.label}
              </p>
              <p className="mt-1 text-3xl font-extrabold tabular-nums" style={{ fontFamily: "var(--font-mono)" }}>
                {stat.value}
              </p>
              <p className="mt-0.5 text-xs font-medium" style={{ color: stat.alert ? "#b91c1c" : "var(--text-secondary)" }}>
                {stat.sub}
              </p>
            </div>
          ))}
        </section>

        {/* Overdue gentle recovery section */}
        {overdueTasks.length > 0 && (
          <section
            className="rounded-2xl border p-5"
            style={{ backgroundColor: "#fff8f6", borderColor: "#f5c2c0" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-red-800">
                <AlertCircle className="h-5 w-5" aria-hidden="true" />
                <h2 className="text-base font-bold">
                  {t("dashboard.needsGentleReschedule", {
                    count: formatLocalizedNumber(language, overdueTasks.length),
                  })}
                </h2>
              </div>
              <p className="text-xs text-red-700">
                {t("dashboard.rescheduleHint")}
              </p>
            </div>
            <div className="mt-3 space-y-2.5">
              {overdueTasks.slice(0, 4).map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  onEdit={handleEditTask}
                  onMutated={loadTasks}
                />
              ))}
            </div>
          </section>
        )}

        {/* AI Daily Planner */}
        <AiDailyPlannerPanel
          planDate={today}
          timezone={tz}
          taskSignature={taskSignature}
          onPlanApplied={handlePlanApplied}
          initialPlan={initialPlan}
          initialPlanLoaded={initialPlanLoaded}
        />

        {/* Main Columns */}
        <div className={`grid gap-6 ${easyMode ? "" : "lg:grid-cols-12"}`}>
          {/* Today's Schedule / Pending */}
          <section className={easyMode ? "space-y-4" : "space-y-4 lg:col-span-8"}>
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold">{t("dashboard.todaysPlan")}</h2>
              <div className="flex items-center gap-3">
                <Link href="/today" className="text-xs font-semibold hover:underline" style={{ color: "var(--accent)" }}>
                  {t("dashboard.openTodayView")}
                </Link>
              </div>
            </div>

            {loading ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-[78px] animate-pulse rounded-2xl border"
                    style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
                  />
                ))}
              </div>
            ) : pendingToday.length === 0 ? (
              <div
                className="rounded-2xl border p-8 text-center"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
              >
                <Sparkles className="mx-auto h-8 w-8" style={{ color: "var(--accent)" }} aria-hidden="true" />
                <h3 className="mt-3 text-base font-bold">{t("dashboard.noTasksToday")}</h3>
                <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
                  {t("dashboard.noTasksTodayDesc")}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {pendingToday.map((t) => (
                  <TaskCard
                    key={t.id}
                    task={t}
                    onEdit={handleEditTask}
                    onMutated={loadTasks}
                  />
                ))}
              </div>
            )}

            {/* Completed Today */}
            {completedToday.length > 0 && (
              <div className="pt-4">
                <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">
                  <CheckCircle2 className="h-5 w-5" style={{ color: "var(--accent)" }} aria-hidden="true" />
                  {t("dashboard.completedToday", {
                    count: formatLocalizedNumber(language, completedToday.length),
                  })}
                </h2>
                <div className="space-y-2.5">
                  {completedToday.map((t) => (
                    <TaskCard
                      key={t.id}
                      task={t}
                      onEdit={handleEditTask}
                      onMutated={loadTasks}
                    />
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Right Sidebar: Upcoming, Calendar Preview, Productivity Overview */}
          {!easyMode && (
            <aside className="space-y-5 lg:col-span-4">
              {/* Productivity Overview */}
              <div
                className="rounded-2xl border p-5"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", boxShadow: "var(--shadow-card)" }}
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold">{t("dashboard.productivityOverview")}</h2>
                  <Link href="/insights" className="text-xs font-semibold hover:underline" style={{ color: "var(--accent)" }}>
                    {t("nav.insights")}
                  </Link>
                </div>
                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span>{t("dashboard.todaysProgress")}</span>
                    <span>{formatLocalizedNumber(language, completionPct)}%</span>
                  </div>
                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: "var(--bg-surface-soft)" }}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${completionPct}%`, backgroundColor: "var(--accent)" }}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await fetch("/api/tasks", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        title: "Take a mindful 15-minute break",
                        scheduledDate: today,
                        priority: "normal",
                        categoryName: "Health",
                        isBreak: true,
                      }),
                    });
                    showToast(t("dashboard.breakAddedToast"));
                    loadTasks();
                  }}
                  className="mt-4 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <Coffee className="h-4 w-4" aria-hidden="true" />
                  {t("dashboard.scheduleBreakBtn")}
                </button>
              </div>

              {/* Upcoming Tasks */}
              <div
                className="rounded-2xl border p-5"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", boxShadow: "var(--shadow-card)" }}
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold">{t("dashboard.upcomingThisWeek")}</h2>
                  <Link href="/upcoming" className="text-xs font-semibold hover:underline" style={{ color: "var(--accent)" }}>
                    {t("dashboard.seeAll")}
                  </Link>
                </div>
                {upcomingTasks.length === 0 ? (
                  <p className="mt-3 text-xs" style={{ color: "var(--text-muted)" }}>
                    {t("dashboard.noUpcoming7d")}
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2.5">
                    {upcomingTasks.slice(0, 5).map((u) => (
                      <li
                        key={u.id}
                        className="rounded-xl border p-3 text-xs"
                        style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
                      >
                        <p className="font-semibold">{u.title}</p>
                        <p className="mt-0.5" style={{ color: "var(--text-muted)" }}>
                          {formatReadableDate(u.scheduledDate, tz, locale)}{" "}
                          {u.startTime ? `· ${formatTimeDisplay(u.startTime, locale)}` : ""} ·{" "}
                          {translateCategoryName(language, u.categoryName)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Calendar Preview Card */}
              <div
                className="rounded-2xl border p-5"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", boxShadow: "var(--shadow-card)" }}
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold">{t("dashboard.calendarPreview")}</h2>
                  <Link href="/calendar" className="text-xs font-semibold hover:underline" style={{ color: "var(--accent)" }}>
                    {t("dashboard.fullCalendar")}
                  </Link>
                </div>
                <p className="mt-2 text-xs" style={{ color: "var(--text-secondary)" }}>
                  {t("dashboard.calendarPreviewDesc")}
                </p>
                <Link
                  href="/calendar"
                  className="mt-4 flex min-h-[42px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                >
                  <Calendar className="h-4 w-4" aria-hidden="true" />
                  {t("dashboard.openCalendarBtn")}
                </Link>
              </div>
            </aside>
          )}
        </div>
      </div>

      <TaskFormModal
        open={modalOpen}
        initialTask={editingTask}
        onClose={() => {
          setModalOpen(false);
          setEditingTask(null);
        }}
        onSaved={() => {
          setModalOpen(false);
          setEditingTask(null);
          loadTasks();
          refreshNotifications();
        }}
      />

      <FocusModeModal
        open={focusOpen}
        tasks={todayTasks.length > 0 ? todayTasks : tasks}
        onClose={() => setFocusOpen(false)}
        onTaskUpdated={loadTasks}
      />
    </AppShell>
  );
}
