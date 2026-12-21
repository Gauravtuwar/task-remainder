"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Plus, Sun, Target } from "lucide-react";
import type { TaskRecord } from "@/types/seasona";
import { AppShell } from "@/components/AppShell";
import { useSeasona } from "@/components/SeasonaProvider";
import { TaskCard } from "@/components/TaskCard";
import { formatFullHeaderDate } from "@/lib/dates";

const FocusModeModal = dynamic(
  () => import("@/components/FocusModeModal").then((m) => m.FocusModeModal),
  { ssr: false },
);
const TaskFormModal = dynamic(
  () => import("@/components/TaskFormModal").then((m) => m.TaskFormModal),
  { ssr: false },
);

export default function TodayTasksPage() {
  const router = useRouter();
  const { user, refreshNotifications, showToast, locale, t } = useSeasona();
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);
  const [focusOpen, setFocusOpen] = useState(false);

  const tz = user?.profile.timezone || "UTC";

  const loadTasks = useCallback(async () => {
    try {
      const res = await fetch("/api/tasks?filter=today", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) {
        showToast(t("common.loadErrorToast"));
        return;
      }
      const d = (await res.json()) as { tasks: TaskRecord[] };
      setTasks(d.tasks || []);
    } catch {
      showToast(t("common.loadErrorToast"));
    } finally {
      setLoading(false);
    }
  }, [router, showToast, t]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadTasks();
    }, 0);
    const onReconnect = () => void loadTasks();
    window.addEventListener("tasker:reconnected", onReconnect);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("tasker:reconnected", onReconnect);
    };
  }, [loadTasks]);

  const groups = useMemo(
    () =>
      [
        {
          title: t("tasks.morning"),
          list: tasks.filter((item) => item.startTime && item.startTime < "12:00"),
        },
        {
          title: t("tasks.afternoon"),
          list: tasks.filter(
            (item) => item.startTime && item.startTime >= "12:00" && item.startTime < "17:00",
          ),
        },
        {
          title: t("tasks.evening"),
          list: tasks.filter((item) => item.startTime && item.startTime >= "17:00"),
        },
        {
          title: t("tasks.anytimeToday"),
          list: tasks.filter((item) => !item.startTime),
        },
      ].filter((g) => g.list.length > 0),
    [tasks, t],
  );

  const handleEditTask = useCallback((task: TaskRecord) => {
    setEditingTask(task);
    setModalOpen(true);
  }, []);

  const handleModalSaved = useCallback(() => {
    setModalOpen(false);
    setEditingTask(null);
    void loadTasks();
    refreshNotifications();
  }, [loadTasks, refreshNotifications]);

  return (
    <AppShell onTaskMutated={loadTasks}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
              {formatFullHeaderDate(tz, new Date(), locale)}
            </p>
            <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold sm:text-3xl">
              <Sun className="h-7 w-7" style={{ color: "var(--accent)" }} aria-hidden="true" />
              {t("tasks.todayTitle")}
            </h1>
          </div>

          <div className="flex gap-2.5">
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
              {t("tasks.addForToday")}
            </button>
          </div>
        </div>

        {loading ? (
          <div className="h-32 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-surface-soft)" }} />
        ) : tasks.length === 0 ? (
          <div
            className="rounded-2xl border p-10 text-center"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <p className="text-base font-bold">{t("tasks.nothingToday")}</p>
            <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
              {t("tasks.nothingTodayDesc")}
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {groups.map((group) => (
              <section key={group.title} className="space-y-3">
                <h2 className="text-lg font-bold">{group.title}</h2>
                {group.list.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    onEdit={handleEditTask}
                    onMutated={loadTasks}
                  />
                ))}
              </section>
            ))}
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
        onSaved={handleModalSaved}
      />

      <FocusModeModal
        open={focusOpen}
        tasks={tasks}
        onClose={() => setFocusOpen(false)}
        onTaskUpdated={loadTasks}
      />
    </AppShell>
  );
}
