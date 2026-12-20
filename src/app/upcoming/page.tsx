"use client";

import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { CalendarClock, Plus } from "lucide-react";
import type { TaskRecord } from "@/types/seasona";
import { AppShell } from "@/components/AppShell";
import { useSeasona } from "@/components/SeasonaProvider";
import { TaskCard } from "@/components/TaskCard";
import { addDaysToDateString, getTodayDateString } from "@/lib/dates";

const TaskFormModal = dynamic(
  () => import("@/components/TaskFormModal").then((m) => m.TaskFormModal),
  { ssr: false },
);

export default function UpcomingTasksPage() {
  const router = useRouter();
  const { user, refreshNotifications } = useSeasona();
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskRecord | null>(null);

  const tz = user?.profile.timezone || "UTC";
  const today = getTodayDateString(tz);
  const tomorrow = addDaysToDateString(today, 1);
  const weekEnd = addDaysToDateString(today, 7);

  const loadTasks = useCallback(async () => {
    try {
      const res = await fetch("/api/tasks?filter=pending", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (res.ok) {
        const d = (await res.json()) as { tasks: TaskRecord[] };
        setTasks((d.tasks || []).filter((t) => t.scheduledDate > today));
      }
    } finally {
      setLoading(false);
    }
  }, [router, today]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadTasks();
    }, 0);
    return () => clearTimeout(t);
  }, [loadTasks]);

  const tomorrowList = tasks.filter((t) => t.scheduledDate === tomorrow);
  const thisWeekList = tasks.filter((t) => t.scheduledDate > tomorrow && t.scheduledDate <= weekEnd);
  const laterList = tasks.filter((t) => t.scheduledDate > weekEnd);

  return (
    <AppShell onTaskMutated={loadTasks}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold sm:text-3xl">
              <CalendarClock className="h-7 w-7" style={{ color: "var(--accent)" }} aria-hidden="true" />
              Upcoming Tasks
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              Plan ahead for tomorrow, this week, and beyond.
            </p>
          </div>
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
            Schedule Future Task
          </button>
        </div>

        {loading ? (
          <div className="h-32 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-surface-soft)" }} />
        ) : tasks.length === 0 ? (
          <div
            className="rounded-2xl border p-10 text-center"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <p className="text-base font-bold">No upcoming tasks yet</p>
            <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
              Schedule tasks for tomorrow or next week to stay calmly prepared.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {[
              { title: "Tomorrow", list: tomorrowList },
              { title: "Later This Week", list: thisWeekList },
              { title: "Beyond This Week", list: laterList },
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
        defaultDate={tomorrow}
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
    </AppShell>
  );
}
