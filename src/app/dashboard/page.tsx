"use client";

import React, { useCallback, useEffect, useState } from "react";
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
import type { TaskRecord } from "@/types/seasona";
import { AppShell } from "@/components/AppShell";
import { useSeasona } from "@/components/SeasonaProvider";
import { StreakSection } from "@/components/StreakSection";
import { TaskCard } from "@/components/TaskCard";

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
  { ssr: false },
);
import {
  addDaysToDateString,
  formatFullHeaderDate,
  getTimeGreeting,
  getTodayDateString,
  isTaskOverdue,
  resolveDeviceTimeZone,
} from "@/lib/dates";
import { SEASON_THEMES } from "@/lib/seasons";
import { readResponseJson } from "@/lib/http";

export default function DashboardPage() {
  const router = useRouter();
  const { user, activeSeason, showToast, updatePreferencesState, refreshNotifications } =
    useSeasona();

  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickTime, setQuickTime] = useState("");
  const [quickAdding, setQuickAdding] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);
  const [focusOpen, setFocusOpen] = useState(false);
  const [streakRefreshKey, setStreakRefreshKey] = useState(0);
  const [weather, setWeather] = useState<{ temperatureC: number | null } | null>(null);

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
            setStreakRefreshKey((k) => k + 1);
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
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("auth") === "google") {
      showToast("Signed in with Google.");
      sp.delete("auth");
      const nextUrl =
        window.location.pathname + (sp.toString() ? `?${sp.toString()}` : "");
      window.history.replaceState({}, "", nextUrl);
    }
  }, [showToast]);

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
    if (!quickTitle.trim()) return;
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
        setQuickTitle("");
        setQuickTime("");
        showToast("Task added for today.");
        await loadTasks();
        refreshNotifications();
      }
    } finally {
      setQuickAdding(false);
    }
  };

  const handleVoiceQuickAdd = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast("Voice input is not supported in this browser.");
      return;
    }
    const rec = new SpeechRec() as {
      lang: string;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      start: () => void;
    };
    rec.lang = "en-US";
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
        showToast("Location permission declined. Using default regional weather.");
        updatePreferencesState({ showWeather: true });
      },
    );
  };

  const totalTasksCount = tasks.length;
  const totalPendingCount = tasks.filter((t) => t.status === "pending").length;
  const totalCompletedCount = tasks.filter((t) => t.status === "completed").length;
  const todayTasks = tasks.filter((t) => t.scheduledDate === today);
  const overdueTasks = tasks.filter((t) =>
    isTaskOverdue(t.scheduledDate, t.startTime, t.status, tz),
  );
  const pendingToday = todayTasks.filter((t) => t.status === "pending");
  const completedToday = todayTasks.filter((t) => t.status === "completed");
  const upcomingTasks = tasks.filter(
    (t) => t.status === "pending" && t.scheduledDate > today && t.scheduledDate <= weekEnd,
  );
  const completionPct =
    todayTasks.length > 0 ? Math.round((completedToday.length / todayTasks.length) * 100) : 0;

  const seasonMeta = SEASON_THEMES[activeSeason];
  const greeting = getTimeGreeting(tz);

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
              <p className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                {formatFullHeaderDate(tz)}
              </p>
              <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">
                {greeting}, {user?.profile.fullName.split(" ")[0] || "Friend"}!
              </h1>
              <p className="mt-1.5 text-sm sm:text-base" style={{ color: "var(--text-secondary)" }}>
                {greeting === "Good morning"
                  ? "Good morning! Let's make today productive."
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
                  <span>{Math.round(weather.temperatureC)}°C</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleEnableWeather}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                >
                  <CloudSun className="h-4 w-4" aria-hidden="true" />
                  Show Weather
                </button>
              )}

              <button
                type="button"
                onClick={() => setFocusOpen(true)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
              >
                <Target className="h-4 w-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
                Focus Mode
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
                New Task
              </button>
            </div>
          </div>

          {/* Quick Add Task Bar */}
          <form onSubmit={handleQuickAdd} className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <label htmlFor="quick-add-input" className="visually-hidden">
              Quick add task for today
            </label>
            <input
              id="quick-add-input"
              type="text"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder="Quick add a task for today (e.g., Drink water, Call Mom, Finish slides)..."
              className="min-h-[48px] flex-1 rounded-2xl border px-4 py-2.5 text-sm sm:text-base"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
            />
            <div className="flex gap-2">
              <label htmlFor="quick-add-time" className="visually-hidden">
                Optional time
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
                aria-label="Voice input for quick task"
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
                {quickAdding ? "Adding..." : "Quick Add"}
              </button>
            </div>
          </form>
        </section>

        {/* Daily Fire Streak Section */}
        <StreakSection refreshKey={streakRefreshKey} />

        {/* Overview KPI Strip */}
        <section aria-label="Today's Overview" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              label: "Total Tasks",
              value: totalTasksCount,
              sub: `${totalPendingCount} pending · ${totalCompletedCount} completed`,
            },
            {
              label: "Today's Tasks",
              value: todayTasks.length,
              sub: `${completedToday.length} completed (${completionPct}%)`,
            },
            { label: "Upcoming (7 Days)", value: upcomingTasks.length, sub: "Scheduled ahead" },
            {
              label: "Overdue",
              value: overdueTasks.length,
              sub: overdueTasks.length > 0 ? "Easy to reschedule" : "All caught up",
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
                  Needs a gentle reschedule ({overdueTasks.length})
                </h2>
              </div>
              <p className="text-xs text-red-700">
                No stress—tap Tomorrow or Reschedule on any item.
              </p>
            </div>
            <div className="mt-3 space-y-2.5">
              {overdueTasks.slice(0, 4).map((t) => (
                <TaskCard
                  key={t.id}
                  task={t}
                  onEdit={(task) => {
                    setEditingTask(task);
                    setModalOpen(true);
                  }}
                  onMutated={loadTasks}
                />
              ))}
            </div>
          </section>
        )}

        {/* AI Daily Planner */}
        {!loading && (
          <AiDailyPlannerPanel
            planDate={today}
            timezone={tz}
            taskSignature={tasks
              .map((t) => `${t.id}:${t.status}:${t.scheduledDate}:${t.startTime || ""}`)
              .join("|")}
            onPlanApplied={async () => {
              await loadTasks();
              refreshNotifications();
            }}
          />
        )}

        {/* Main Columns */}
        <div className={`grid gap-6 ${easyMode ? "" : "lg:grid-cols-12"}`}>
          {/* Today's Schedule / Pending */}
          <section className={easyMode ? "space-y-4" : "space-y-4 lg:col-span-8"}>
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold">Today&apos;s Schedule</h2>
              <div className="flex items-center gap-3">
                <Link href="/today" className="text-xs font-semibold hover:underline" style={{ color: "var(--accent)" }}>
                  Open Today view &rarr;
                </Link>
              </div>
            </div>

            {loading ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-20 animate-pulse rounded-2xl border"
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
                <h3 className="mt-3 text-base font-bold">Your pending list for today is clear</h3>
                <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
                  Use Quick Add above or browse Templates in All Tasks to plan your next step.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {pendingToday.map((t) => (
                  <TaskCard
                    key={t.id}
                    task={t}
                    onEdit={(task) => {
                      setEditingTask(task);
                      setModalOpen(true);
                    }}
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
                  Completed Today ({completedToday.length})
                </h2>
                <div className="space-y-2.5">
                  {completedToday.map((t) => (
                    <TaskCard
                      key={t.id}
                      task={t}
                      onEdit={(task) => {
                        setEditingTask(task);
                        setModalOpen(true);
                      }}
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
                  <h2 className="text-base font-bold">Productivity Overview</h2>
                  <Link href="/insights" className="text-xs font-semibold hover:underline" style={{ color: "var(--accent)" }}>
                    Insights
                  </Link>
                </div>
                <div className="mt-4">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span>Today&apos;s progress</span>
                    <span>{completionPct}%</span>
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
                    showToast("Added a 15-minute break reminder.");
                    loadTasks();
                  }}
                  className="mt-4 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <Coffee className="h-4 w-4" aria-hidden="true" />
                  Schedule a Break Reminder
                </button>
              </div>

              {/* Upcoming Tasks */}
              <div
                className="rounded-2xl border p-5"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", boxShadow: "var(--shadow-card)" }}
              >
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold">Upcoming This Week</h2>
                  <Link href="/upcoming" className="text-xs font-semibold hover:underline" style={{ color: "var(--accent)" }}>
                    See all
                  </Link>
                </div>
                {upcomingTasks.length === 0 ? (
                  <p className="mt-3 text-xs" style={{ color: "var(--text-muted)" }}>
                    No upcoming tasks scheduled for the next 7 days.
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
                          {u.scheduledDate} {u.startTime ? `· ${u.startTime}` : ""} · {u.categoryName}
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
                  <h2 className="text-base font-bold">Calendar Preview</h2>
                  <Link href="/calendar" className="text-xs font-semibold hover:underline" style={{ color: "var(--accent)" }}>
                    Full Calendar
                  </Link>
                </div>
                <p className="mt-2 text-xs" style={{ color: "var(--text-secondary)" }}>
                  View Monthly, Weekly, Daily, and Agenda layouts, drag tasks to reschedule, or export `.ics`.
                </p>
                <Link
                  href="/calendar"
                  className="mt-4 flex min-h-[42px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                >
                  <Calendar className="h-4 w-4" aria-hidden="true" />
                  Open Interactive Calendar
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
