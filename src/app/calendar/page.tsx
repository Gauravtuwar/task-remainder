"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Download,
  ExternalLink,
  Plus,
  RefreshCw,
  Upload,
} from "lucide-react";
import type { TaskRecord } from "@/types/seasona";
import { AppShell } from "@/components/AppShell";
import { useSeasona } from "@/components/SeasonaProvider";

const TaskFormModal = dynamic(
  () => import("@/components/TaskFormModal").then((m) => m.TaskFormModal),
  { ssr: false },
);
import {
  addDaysToDateString,
  formatReadableDate,
  formatTimeDisplay,
  getTodayDateString,
  resolveDeviceTimeZone,
} from "@/lib/dates";
import {
  formatLocalizedDate,
  translateCategoryName,
  translateDayName,
  translatePriorityLabel,
} from "@/lib/i18n";

type CalView = "month" | "week" | "day" | "agenda";

const CATEGORY_COLORS: Record<string, string> = {
  Personal: "#1D4ED8",
  Study: "#6D28D9",
  Work: "#C2410C",
  Health: "#047857",
  Family: "#BE185D",
  Shopping: "#B45309",
  Exercise: "#0E7490",
  Other: "#475569",
};

interface CalendarIntegrationsState {
  googleConfigured: boolean;
  google: { status: string; lastSyncedAt: string | null; syncError: string | null };
  apple: { status: string; feedUrl: string | null };
}

function CalendarPageInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, showToast, refreshNotifications, language, locale, t } = useSeasona();

  const tz = resolveDeviceTimeZone(user?.profile.timezone);
  const today = getTodayDateString(tz);
  const [cursorDate, setCursorDate] = useState(today);
  const [selectedDate, setSelectedDate] = useState(today);
  const [view, setView] = useState<CalView>("month");
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [modalDate, setModalDate] = useState(today);
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);
  const [dragTaskId, setDragTaskId] = useState<string | null>(null);
  const [integrations, setIntegrations] = useState<CalendarIntegrationsState | null>(null);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    const err = params.get("integrationError");
    const ok = params.get("integrationSuccess");
    if (err) showToast(err);
    if (ok === "google") showToast(t("calendar.googleConnectedToast"));
  }, [params, showToast, t]);

  const loadData = useCallback(async () => {
    const [tRes, iRes] = await Promise.all([
      fetch("/api/tasks", { cache: "no-store" }),
      fetch("/api/integrations/calendar", { cache: "no-store" }),
    ]);
    if (tRes.status === 401) {
      router.push("/login");
      return;
    }
    if (tRes.ok) {
      const td = (await tRes.json()) as { tasks: TaskRecord[] };
      setTasks(td.tasks || []);
    }
    if (iRes.ok) {
      setIntegrations((await iRes.json()) as CalendarIntegrationsState);
    }
  }, [router]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadData();
    }, 0);
    const onReconnect = () => void loadData();
    window.addEventListener("tasker:reconnected", onReconnect);
    return () => {
      clearTimeout(t);
      window.removeEventListener("tasker:reconnected", onReconnect);
    };
  }, [loadData]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, TaskRecord[]>();
    for (const t of tasks) {
      const list = map.get(t.scheduledDate) || [];
      list.push(t);
      map.set(t.scheduledDate, list);
    }
    return map;
  }, [tasks]);

  const handleDropOnDate = async (targetDate: string) => {
    if (!dragTaskId) return;
    const task = tasks.find((t) => t.id === dragTaskId);
    setDragTaskId(null);
    if (!task || task.scheduledDate === targetDate) return;

    const res = await fetch(`/api/tasks/${encodeURIComponent(task.id)}/action`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reschedule", scheduledDate: targetDate }),
    });
    if (res.ok) {
      showToast(t("tasks.rescheduledToast", { title: task.title, date: formatReadableDate(targetDate, locale) }));
      loadData();
      refreshNotifications();
    } else {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      showToast(err.error || t("tasks.updateErrorToast"));
    }
  };

  const navigateStep = (dir: -1 | 1) => {
    if (view === "day") {
      setCursorDate((d) => addDaysToDateString(d, dir));
    } else if (view === "week") {
      setCursorDate((d) => addDaysToDateString(d, dir * 7));
    } else {
      const [y, m] = cursorDate.split("-").map(Number);
      const next = new Date(Date.UTC(y, m - 1 + dir, 1));
      setCursorDate(next.toISOString().slice(0, 10));
    }
  };

  const navigateYear = (dir: -1 | 1) => {
    const [y, m] = cursorDate.split("-").map(Number);
    const next = new Date(Date.UTC(y + dir, m - 1, 1));
    setCursorDate(next.toISOString().slice(0, 10));
  };

  const monthGridDays = useMemo(() => {
    const [y, m] = cursorDate.split("-").map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const startDow = first.getUTCDay(); // 0=Sun
    const weekStart = user?.preferences.weekStartsOn ?? 1;
    const offset = (startDow - weekStart + 7) % 7;
    const startDate = addDaysToDateString(first.toISOString().slice(0, 10), -offset);
    return Array.from({ length: 42 }, (_, idx) => addDaysToDateString(startDate, idx));
  }, [cursorDate, user?.preferences.weekStartsOn]);

  const weekDays = useMemo(() => {
    const [y, m, d] = cursorDate.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dow = dt.getUTCDay();
    const weekStart = user?.preferences.weekStartsOn ?? 1;
    const offset = (dow - weekStart + 7) % 7;
    const start = addDaysToDateString(cursorDate, -offset);
    return Array.from({ length: 7 }, (_, i) => addDaysToDateString(start, i));
  }, [cursorDate, user?.preferences.weekStartsOn]);

  const headerLabel = useMemo(() => {
    const [y, m, d] = cursorDate.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (view === "day") {
      return new Intl.DateTimeFormat(locale, {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      }).format(dt);
    }
    return new Intl.DateTimeFormat(locale, {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(dt);
  }, [cursorDate, view, locale]);

  const handleImportIcs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/calendar/import", { method: "POST", body: fd });
    const data = (await res.json()) as { message?: string; error?: string };
    showToast(data.message || data.error || "Import finished.");
    loadData();
    e.target.value = "";
  };

  const handleSyncGoogle = async () => {
    setSyncing(true);
    try {
      const res = await fetch("/api/integrations/google-calendar/sync", { method: "POST" });
      const data = (await res.json()) as { message?: string; error?: string };
      showToast(data.message || data.error || "Sync complete.");
      loadData();
    } finally {
      setSyncing(false);
    }
  };

  const dayNames = useMemo(() => {
    const base = [0, 1, 2, 3, 4, 5, 6].map((idx) => translateDayName(language, idx, true));
    const start = user?.preferences.weekStartsOn ?? 1;
    return [...base.slice(start), ...base.slice(0, start)];
  }, [user?.preferences.weekStartsOn, language]);

  return (
    <AppShell onTaskMutated={loadData}>
      <div className="space-y-6">
        {/* Top Controls */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold sm:text-3xl">
              <CalendarIcon className="h-7 w-7" style={{ color: "var(--accent)" }} aria-hidden="true" />
              {t("tasks.calendarTitle")}
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              {t("tasks.calendarSubtitle")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEditingTask(null);
                setModalDate(cursorDate);
                setModalOpen(true);
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("dashboard.newTask")}
            </button>
          </div>
        </div>

        {/* Navigation & View Switcher */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3 sm:p-4"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => navigateYear(-1)}
              aria-label="Previous year"
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border sm:min-h-[40px] sm:min-w-[40px]"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <ChevronsLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => navigateStep(-1)}
              aria-label="Previous period"
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border sm:min-h-[40px] sm:min-w-[40px]"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => {
                setCursorDate(today);
                setSelectedDate(today);
              }}
              className="min-h-[38px] rounded-xl border px-3 text-xs font-semibold sm:min-h-[40px] sm:px-3.5"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              {t("tasks.goToToday")}
            </button>
            <button
              type="button"
              onClick={() => navigateStep(1)}
              aria-label="Next period"
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border sm:min-h-[40px] sm:min-w-[40px]"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => navigateYear(1)}
              aria-label="Next year"
              className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border sm:min-h-[40px] sm:min-w-[40px]"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <ChevronsRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <h2 className="ml-1 text-base font-bold sm:ml-2 sm:text-lg">{headerLabel}</h2>
          </div>

          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label={t("tasks.calendarTitle")}>
            {(
              [
                { id: "month", label: t("tasks.calendarMonthly") },
                { id: "week", label: t("tasks.calendarWeekly") },
                { id: "day", label: t("tasks.calendarDaily") },
                { id: "agenda", label: t("tasks.calendarAgenda") },
              ] as const
            ).map((v) => (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={view === v.id}
                onClick={() => setView(v.id)}
                className="min-h-[40px] rounded-xl px-3.5 text-xs font-semibold"
                style={{
                  backgroundColor: view === v.id ? "var(--accent)" : "var(--bg-surface-soft)",
                  color: view === v.id ? "var(--accent-contrast)" : "var(--text-secondary)",
                }}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        {/* Calendar Views */}
        {view === "month" && (
          <div
            className="overflow-hidden rounded-2xl border"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", boxShadow: "var(--shadow-card)" }}
          >
            <div className="grid grid-cols-7 border-b text-center text-xs font-bold uppercase" style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface-soft)" }}>
              {dayNames.map((d) => (
                <div key={d} className="py-2.5">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {monthGridDays.map((dateStr) => {
                const inMonth = dateStr.slice(0, 7) === cursorDate.slice(0, 7);
                const isToday = dateStr === today;
                const isSelected = dateStr === selectedDate;
                const dayTasks = tasksByDate.get(dateStr) || [];
                return (
                  <div
                    key={dateStr}
                    onClick={() => setSelectedDate(dateStr)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => handleDropOnDate(dateStr)}
                    className="min-h-[76px] min-w-0 overflow-hidden border-b border-r p-1 sm:min-h-[104px] sm:p-2"
                    style={{
                      borderColor: isSelected ? "var(--accent)" : "var(--border-subtle)",
                      backgroundColor: isToday ? "var(--accent-soft)" : inMonth ? "var(--bg-surface)" : "var(--bg-surface-soft)",
                      opacity: inMonth ? 1 : 0.65,
                      boxShadow: isSelected ? "inset 0 0 0 1px var(--accent)" : undefined,
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedDate(dateStr);
                          setEditingTask(null);
                          setModalDate(dateStr);
                          setModalOpen(true);
                        }}
                        aria-label={`Add task on ${dateStr}`}
                        className="rounded-md px-1.5 py-0.5 text-xs font-bold hover:underline"
                        style={{ color: isToday ? "var(--accent)" : "var(--text-primary)" }}
                      >
                        {Number(dateStr.slice(8, 10))}
                      </button>
                    </div>
                    <div className="mt-1 space-y-1">
                      {dayTasks.slice(0, 3).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          draggable
                          onDragStart={() => setDragTaskId(t.id)}
                          onClick={() => {
                            setEditingTask(t);
                            setModalOpen(true);
                          }}
                          className={`block w-full truncate rounded-md px-1.5 py-1 text-left text-[11px] font-semibold text-white ${
                            t.status === "completed" ? "line-through opacity-60" : ""
                          }`}
                          style={{ backgroundColor: CATEGORY_COLORS[t.categoryName] || "var(--accent)" }}
                        >
                          {t.startTime ? `${t.startTime} ` : ""}
                          {t.title}
                        </button>
                      ))}
                      {dayTasks.length > 3 && (
                        <p className="px-1 text-[10px] font-semibold" style={{ color: "var(--text-muted)" }}>
                          +{dayTasks.length - 3} more
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {view === "month" && (
          <section
            aria-label="Selected date schedule"
            className="rounded-2xl border p-5"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold">
                Tasks for {formatReadableDate(selectedDate, tz)} ({selectedDate})
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEditingTask(null);
                  setModalDate(selectedDate);
                  setModalOpen(true);
                }}
                className="text-xs font-semibold underline"
                style={{ color: "var(--accent)" }}
              >
                + Add task on {selectedDate}
              </button>
            </div>
            {(tasksByDate.get(selectedDate) || []).length === 0 ? (
              <p className="mt-2 text-xs" style={{ color: "var(--text-muted)" }}>
                No tasks scheduled for {selectedDate}.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {(tasksByDate.get(selectedDate) || []).map((t) => (
                  <li key={t.id} className="flex items-center justify-between rounded-xl border px-3 py-2 text-xs" style={{ borderColor: "var(--border-subtle)" }}>
                    <div>
                      <span className={`font-semibold ${t.status === "completed" ? "line-through opacity-60" : ""}`}>
                        {t.title}
                      </span>
                      <span className="ml-2" style={{ color: "var(--text-muted)" }}>
                        {t.startTime ? formatTimeDisplay(t.startTime) : "Anytime"} · {t.categoryName}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTask(t);
                        setModalOpen(true);
                      }}
                      className="font-semibold underline"
                      style={{ color: "var(--accent)" }}
                    >
                      Edit
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {view === "week" && (
          <div className="grid gap-3 md:grid-cols-7">
            {weekDays.map((dateStr) => {
              const dayTasks = tasksByDate.get(dateStr) || [];
              const isToday = dateStr === today;
              return (
                <div
                  key={dateStr}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDropOnDate(dateStr)}
                  className="flex min-h-[260px] flex-col rounded-2xl border p-3"
                  style={{
                    backgroundColor: isToday ? "var(--accent-soft)" : "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div className="flex items-center justify-between border-b pb-2" style={{ borderColor: "var(--border-subtle)" }}>
                    <span className="text-xs font-bold">{dateStr}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTask(null);
                        setModalDate(dateStr);
                        setModalOpen(true);
                      }}
                      aria-label={`Add event on ${dateStr}`}
                      className="rounded-md p-1 hover:opacity-80"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="mt-2 space-y-2">
                    {dayTasks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        draggable
                        onDragStart={() => setDragTaskId(t.id)}
                        onClick={() => {
                          setEditingTask(t);
                          setModalOpen(true);
                        }}
                        className="block w-full rounded-xl border p-2 text-left text-xs font-semibold"
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          borderColor: CATEGORY_COLORS[t.categoryName] || "var(--accent)",
                          borderLeftWidth: "4px",
                        }}
                      >
                        <p className={t.status === "completed" ? "line-through opacity-60" : ""}>{t.title}</p>
                        <p className="mt-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {t.startTime ? formatTimeDisplay(t.startTime) : "Anytime"}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {view === "day" && (
          <div
            className="rounded-2xl border p-5"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: "var(--border-subtle)" }}>
              <h3 className="text-base font-bold">Schedule for {cursorDate}</h3>
              <button
                type="button"
                onClick={() => {
                  setEditingTask(null);
                  setModalDate(cursorDate);
                  setModalOpen(true);
                }}
                className="text-xs font-semibold underline"
                style={{ color: "var(--accent)" }}
              >
                + {t("dashboard.addTaskBtn")}
              </button>
            </div>
            {(tasksByDate.get(cursorDate) || []).length === 0 ? (
              <p className="py-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                {t("calendar.noAgendaEvents")}
              </p>
            ) : (
              <ul className="mt-4 space-y-2.5">
                {(tasksByDate.get(cursorDate) || []).map((task) => (
                  <li key={task.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTask(task);
                        setModalOpen(true);
                      }}
                      className="flex w-full items-center justify-between rounded-xl border p-3.5 text-left"
                      style={{
                        borderColor: "var(--border-subtle)",
                        borderLeftWidth: "5px",
                        borderLeftColor: CATEGORY_COLORS[task.categoryName] || "var(--accent)",
                      }}
                    >
                      <div>
                        <p className={`text-sm font-bold ${task.status === "completed" ? "line-through opacity-60" : ""}`}>
                          {task.title}
                        </p>
                        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                          {task.startTime ? formatTimeDisplay(task.startTime, locale) : t("common.anytime")} ·{" "}
                          {translateCategoryName(language, task.categoryName)} ·{" "}
                          {translatePriorityLabel(language, task.priority)}
                        </p>
                      </div>
                      <span className="text-xs font-semibold" style={{ color: "var(--accent)" }}>
                        {t("common.edit")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {view === "agenda" && (
          <div
            className="rounded-2xl border p-5"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <h3 className="text-base font-bold">{t("calendar.agendaTitle")}</h3>
            {tasks.length === 0 ? (
              <p className="py-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                {t("calendar.noAgendaEvents")}
              </p>
            ) : (
              <ul className="mt-4 divide-y" style={{ borderColor: "var(--border-subtle)" }}>
                {tasks.slice(0, 40).map((task) => (
                  <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <p className={`text-sm font-semibold ${task.status === "completed" ? "line-through opacity-60" : ""}`}>
                        {task.title}
                      </p>
                      <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                        {formatReadableDate(task.scheduledDate, locale)} ·{" "}
                        {task.startTime ? formatTimeDisplay(task.startTime, locale) : t("common.anytime")} ·{" "}
                        {translateCategoryName(language, task.categoryName)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTask(task);
                        setModalOpen(true);
                      }}
                      className="rounded-lg border px-3 py-1.5 text-xs font-semibold"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      {t("common.viewEdit")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* External Calendar Integrations & ICS */}
        <section
          className="grid gap-5 rounded-2xl border p-6 lg:grid-cols-3"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          {/* ICS Import/Export */}
          <div>
            <h2 className="text-base font-bold">{t("calendar.icsTitle")}</h2>
            <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
              {t("calendar.icsDesc")}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <a
                href="/api/calendar/export?format=ics"
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold"
                style={{ borderColor: "var(--border-strong)" }}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {t("calendar.exportIcs")}
              </a>
              <label
                htmlFor="ics-import-input"
                className="inline-flex min-h-[42px] cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold"
                style={{ borderColor: "var(--border-strong)" }}
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                {t("calendar.importIcs")}
              </label>
              <input
                id="ics-import-input"
                type="file"
                accept=".ics,text/calendar"
                onChange={handleImportIcs}
                className="visually-hidden"
              />
            </div>
          </div>

          {/* Apple Calendar Subscription Feed */}
          <div>
            <h2 className="text-base font-bold">{t("calendar.appleTitle")}</h2>
            <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
              {t("calendar.appleDesc")}
            </p>
            {integrations?.apple.feedUrl ? (
              <div className="mt-3 flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  aria-label={t("calendar.appleTitle")}
                  value={integrations.apple.feedUrl}
                  className="min-h-[40px] flex-1 rounded-xl border px-3 text-xs"
                  style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface-soft)" }}
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(integrations.apple.feedUrl || "");
                    showToast(t("calendar.subscriptionCopiedToast"));
                  }}
                  aria-label={t("common.copy")}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border px-3 text-xs font-semibold"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("common.copy")}
                </button>
              </div>
            ) : (
              <p className="mt-2 text-xs" style={{ color: "var(--text-muted)" }}>
                {t("common.loading")}
              </p>
            )}
          </div>

          {/* Google Calendar OAuth */}
          <div>
            <h2 className="text-base font-bold">{t("calendar.googleTitle")}</h2>
            <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
              {integrations?.google.status === "connected"
                ? `${t("calendar.googleConnectedStatus")}${
                    integrations.google.lastSyncedAt
                      ? ` · ${t("calendar.googleLastSynced", {
                          time: formatLocalizedDate(language, integrations.google.lastSyncedAt, {
                            dateStyle: "short",
                            timeStyle: "short",
                          }),
                        })}`
                      : ""
                  }`
                : integrations?.googleConfigured
                  ? t("calendar.googleConnectDesc")
                  : t("calendar.googleUnconfiguredDesc")}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {integrations?.google.status === "connected" ? (
                <>
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={handleSyncGoogle}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold"
                    style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} aria-hidden="true" />
                    {t("common.syncNow")}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch("/api/integrations/calendar?provider=google", { method: "DELETE" });
                      showToast(t("calendar.googleDisconnectedToast"));
                      loadData();
                    }}
                    className="min-h-[42px] rounded-xl border px-3 py-2 text-xs font-semibold"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    {t("common.disconnect")}
                  </button>
                </>
              ) : (
                <a
                  href="/api/integrations/google-calendar/connect"
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold"
                  style={{ borderColor: "var(--border-strong)" }}
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("calendar.googleConnectBtn")}
                </a>
              )}
            </div>
          </div>
        </section>
      </div>

      <TaskFormModal
        open={modalOpen}
        initialTask={editingTask}
        defaultDate={modalDate}
        onClose={() => {
          setModalOpen(false);
          setEditingTask(null);
        }}
        onSaved={() => {
          setModalOpen(false);
          setEditingTask(null);
          loadData();
          refreshNotifications();
        }}
      />
    </AppShell>
  );
}

export default function CalendarPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">Loading calendar...</div>}>
      <CalendarPageInner />
    </Suspense>
  );
}
