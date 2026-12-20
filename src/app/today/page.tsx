"use client";

import React, { useCallback, useEffect, useState } from "react";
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
  const { user, refreshNotifications, locale, t } = useSeasona();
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
      if (res.ok) {
        const d = (await res.json()) as { tasks: TaskRecord[] };
        setTasks(d.tasks || []);
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadTasks();
    }, 0);
    return () => clearTimeout(t);
  }, [loadTasks]);

  const morning = tasks.filter((t) => t.startTime && t.startTime < "12:00");
  const afternoon = tasks.filter((t) => t.startTime && t.startTime >= "12:00" && t.startTime < "17:00");
  const evening = tasks.filter((t) => t.startTime && t.startTime >= "17:00");
  const anytime = tasks.filter((t) => !t.startTime);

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
            {[
              { title: t("tasks.morning"), list: morning },
              { title: t("tasks.afternoon"), list: afternoon },
              { title: t("tasks.evening"), list: evening },
              { title: t("tasks.anytimeToday"), list: anytime },
            ]
              .filter((g) => g.list.length > 0)
              .map((group) => (
                <section key={group.title} className="space-y-3">
                  <h2 className="text-lg font-bold">{group.title}</h2>
                  {group.list.map((t) => (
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
    </AppShell>
  );
}
