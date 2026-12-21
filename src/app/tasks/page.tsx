"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Laptop, LayoutTemplate, Plus, Search, Target } from "lucide-react";
import type { TaskRecord } from "@/types/seasona";
import { AppShell } from "@/components/AppShell";
import { useSeasona } from "@/components/SeasonaProvider";
import { TaskCard } from "@/components/TaskCard";
import { getTodayDateString } from "@/lib/dates";
import { translateCategoryName, translatePriorityLabel } from "@/lib/i18n";
import { TASK_TEMPLATES, type TaskTemplate } from "@/lib/templates";

const DigitalActivityPanel = dynamic(
  () => import("@/components/DigitalActivityPanel").then((m) => m.DigitalActivityPanel),
  { ssr: false },
);
const FocusModeModal = dynamic(
  () => import("@/components/FocusModeModal").then((m) => m.FocusModeModal),
  { ssr: false },
);
const TaskFormModal = dynamic(
  () => import("@/components/TaskFormModal").then((m) => m.TaskFormModal),
  { ssr: false },
);

const FILTERS = [
  { id: "all", key: "tasks.filterAll" },
  { id: "today", key: "tasks.filterToday" },
  { id: "tomorrow", key: "common.tomorrow" },
  { id: "week", key: "dashboard.next7Days" },
  { id: "pending", key: "tasks.filterPending" },
  { id: "completed", key: "tasks.filterCompleted" },
  { id: "overdue", key: "tasks.filterOverdue" },
] as const;

export default function AllTasksPage() {
  const router = useRouter();
  const { user, showToast, refreshNotifications, language, t } = useSeasona();
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>("all");
  const [category, setCategory] = useState<string>("all");
  const [priority, setPriority] = useState<string>("all");
  const [search, setSearch] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(50);
  const applyingTemplateRef = useRef(false);

  const tz = user?.profile.timezone || "UTC";

  useEffect(() => {
    const tmr = setTimeout(() => {
      setDebouncedSearch(search);
      setVisibleCount(50);
    }, 250);
    return () => clearTimeout(tmr);
  }, [search]);

  const buildTasksUrl = useCallback(() => {
    const params = new URLSearchParams({ filter });
    if (category !== "all") params.set("category", category);
    if (priority !== "all") params.set("priority", priority);
    if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
    return `/api/tasks?${params.toString()}`;
  }, [filter, category, priority, debouncedSearch]);

  const loadTasks = useCallback(async () => {
    try {
      const res = await fetch(buildTasksUrl(), { cache: "no-store" });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (res.ok) {
        const d = (await res.json()) as { tasks: TaskRecord[] };
        setTasks(d.tasks || []);
      }
    } finally {
      setLoading(false);
    }
  }, [buildTasksUrl, router]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(buildTasksUrl(), { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        if (controller.signal.aborted) return;
        if (res.status === 401) {
          router.push("/login");
          return;
        }
        if (res.ok) {
          const d = (await res.json()) as { tasks: TaskRecord[] };
          if (!controller.signal.aborted) {
            setTasks(d.tasks || []);
          }
        }
      })
      .catch(() => {
        // aborted or offline
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [buildTasksUrl, router]);

  useEffect(() => {
    const onReconnect = () => {
      void loadTasks();
    };
    window.addEventListener("tasker:reconnected", onReconnect);
    return () => window.removeEventListener("tasker:reconnected", onReconnect);
  }, [loadTasks]);

  const applyTemplate = async (tpl: TaskTemplate) => {
    if (applyingTemplateRef.current) return;
    applyingTemplateRef.current = true;
    try {
      const today = getTodayDateString(tz);
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: tpl.title,
          description: tpl.description,
          scheduledDate: today,
          startTime: tpl.startTime,
          endTime: tpl.endTime,
          priority: tpl.priority,
          categoryName: tpl.categoryName,
          isBreak: Boolean(tpl.isBreak),
        }),
      });
      if (res.ok) {
        showToast(t("tasks.templateAddedToast", { title: tpl.title }));
        loadTasks();
        refreshNotifications();
      }
    } finally {
      applyingTemplateRef.current = false;
    }
  };

  return (
    <AppShell onTaskMutated={loadTasks}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold sm:text-3xl">{t("tasks.allTasksTitle")}</h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              {t("tasks.allTasksSubtitle")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => setActivityOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <Laptop className="h-4 w-4" aria-hidden="true" />
              {t("tasks.digitalActivity")}
            </button>
            <button
              type="button"
              onClick={() => setTemplatesOpen((o) => !o)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <LayoutTemplate className="h-4 w-4" aria-hidden="true" />
              {t("tasks.templates")}
            </button>
            <button
              type="button"
              onClick={() => setFocusOpen(true)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <Target className="h-4 w-4" aria-hidden="true" />
              {t("dashboard.focusMode")}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingTask(null);
                setModalOpen(true);
              }}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("dashboard.addTaskBtn")}
            </button>
          </div>
        </div>

        {/* Templates Drawer */}
        {templatesOpen && (
          <section
            aria-label={t("tasks.readyTemplates")}
            className="rounded-2xl border p-5"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <h2 className="text-base font-bold">{t("tasks.readyTemplates")}</h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
              {t("tasks.templateHint")}
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {TASK_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="rounded-xl border p-3.5 text-left transition-colors hover:opacity-90"
                  style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
                >
                  <span className="text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--accent)" }}>
                    {tpl.group}
                  </span>
                  <p className="mt-1 text-sm font-bold">{tpl.title}</p>
                  <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                    {tpl.startTime} · {translateCategoryName(language, tpl.categoryName)}
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Filter Chips & Search */}
        <div
          className="space-y-4 rounded-2xl border p-4"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div className="flex flex-wrap gap-2" role="tablist" aria-label={t("tasks.allTasksTitle")}>
            {FILTERS.map((f) => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(f.id)}
                  className="min-h-[40px] rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors"
                  style={{
                    backgroundColor: active ? "var(--accent)" : "var(--bg-surface-soft)",
                    color: active ? "var(--accent-contrast)" : "var(--text-secondary)",
                  }}
                >
                  {t(f.key)}
                </button>
              );
            })}
          </div>

          <search className="grid gap-3 sm:grid-cols-4">
            <div className="relative sm:col-span-2">
              <Search className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4" style={{ color: "var(--text-muted)" }} aria-hidden="true" />
              <label htmlFor="task-search" className="visually-hidden">
                {t("tasks.searchPlaceholder")}
              </label>
              <input
                id="task-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("tasks.searchPlaceholder")}
                className="min-h-[44px] w-full rounded-xl border pl-10 pr-3.5 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </div>

            <div>
              <label htmlFor="filter-cat" className="visually-hidden">
                {t("tasks.allCategories")}
              </label>
              <select
                id="filter-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border px-3 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <option value="all">{t("tasks.allCategories")}</option>
                {["Personal", "Study", "Work", "Health", "Family", "Shopping", "Exercise", "Other"].map((c) => (
                  <option key={c} value={c}>
                    {translateCategoryName(language, c)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="filter-pri" className="visually-hidden">
                {t("tasks.allPriorities")}
              </label>
              <select
                id="filter-pri"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border px-3 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <option value="all">{t("tasks.allPriorities")}</option>
                <option value="urgent">{translatePriorityLabel(language, "urgent")}</option>
                <option value="high">{translatePriorityLabel(language, "high")}</option>
                <option value="medium">{translatePriorityLabel(language, "medium")}</option>
                <option value="low">{translatePriorityLabel(language, "low")}</option>
              </select>
            </div>
          </search>
        </div>

        {/* Task List */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-surface-soft)" }} />
            ))}
          </div>
        ) : tasks.length === 0 ? (
          <div
            className="rounded-2xl border p-10 text-center"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <p className="text-base font-bold">{t("tasks.noMatchingTasks")}</p>
            <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
              {t("tasks.noMatchingTasksDesc")}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {tasks.slice(0, visibleCount).map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                onEdit={(item) => {
                  setEditingTask(item);
                  setModalOpen(true);
                }}
                onMutated={loadTasks}
              />
            ))}
            {tasks.length > visibleCount && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleCount((c) => c + 50)}
                  className="inline-flex min-h-[42px] items-center rounded-xl border px-5 text-sm font-semibold"
                  style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                >
                  {t("common.showMore", { count: tasks.length - visibleCount })}
                </button>
              </div>
            )}
          </div>
        )}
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
        tasks={tasks}
        onClose={() => setFocusOpen(false)}
        onTaskUpdated={loadTasks}
      />

      <DigitalActivityPanel
        open={activityOpen}
        onClose={() => setActivityOpen(false)}
        onCompleted={loadTasks}
      />
    </AppShell>
  );
}
