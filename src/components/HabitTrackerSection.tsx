"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Flame, Plus, Trash2 } from "lucide-react";
import type { HabitCategory, HabitRecord } from "@/types/seasona";
import { useSeasona } from "./SeasonaProvider";

const HABIT_CATEGORIES: Array<{ value: HabitCategory; label: string }> = [
  { value: "reading", label: "Reading" },
  { value: "exercise", label: "Exercise" },
  { value: "studying", label: "Studying" },
  { value: "coding", label: "Coding" },
  { value: "meditation", label: "Meditation" },
  { value: "other", label: "Other" },
];

export function HabitTrackerSection() {
  const router = useRouter();
  const { showToast, refreshNotifications } = useSeasona();
  const [habits, setHabits] = useState<HabitRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<HabitCategory>("reading");
  const [frequency, setFrequency] = useState<"daily" | "weekly">("daily");
  const [targetDaysPerWeek, setTargetDaysPerWeek] = useState(7);
  const [reminderTime, setReminderTime] = useState("");

  const loadHabits = useCallback(async () => {
    try {
      const res = await fetch("/api/habits", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (res.ok) {
        const d = (await res.json()) as { habits: HabitRecord[] };
        setHabits(d.habits || []);
        refreshNotifications();
      }
    } finally {
      setLoading(false);
    }
  }, [refreshNotifications, router]);

  useEffect(() => {
    void loadHabits();
  }, [loadHabits]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const res = await fetch("/api/habits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        category,
        frequency,
        targetDaysPerWeek: frequency === "daily" ? 7 : targetDaysPerWeek,
        reminderTime: reminderTime || null,
      }),
    });
    if (res.ok) {
      setTitle("");
      setReminderTime("");
      showToast("Habit added.");
      await loadHabits();
    }
  };

  const handleToggle = async (id: string) => {
    const res = await fetch(`/api/habits/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (res.ok) await loadHabits();
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/habits/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      showToast("Habit removed.");
      await loadHabits();
    }
  };

  const doneCount = habits.filter((h) => h.completedToday).length;
  const avgConsistency =
    habits.length > 0
      ? Math.round(habits.reduce((acc, h) => acc + h.consistencyRate30d, 0) / habits.length)
      : 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <div
          className="rounded-2xl border p-4"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <p className="text-xs font-semibold uppercase" style={{ color: "var(--text-muted)" }}>
            Completed Today
          </p>
          <p className="mt-1 text-2xl font-extrabold">
            {doneCount} / {habits.length}
          </p>
        </div>
        <div
          className="rounded-2xl border p-4"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <p className="text-xs font-semibold uppercase" style={{ color: "var(--text-muted)" }}>
            30-Day Consistency
          </p>
          <p className="mt-1 text-2xl font-extrabold">{avgConsistency}%</p>
        </div>
        <div
          className="rounded-2xl border p-4"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <p className="text-xs font-semibold uppercase" style={{ color: "var(--text-muted)" }}>
            Best Habit Streak
          </p>
          <p className="mt-1 text-2xl font-extrabold">
            {habits.reduce((m, h) => Math.max(m, h.longestStreak), 0)} days
          </p>
        </div>
      </div>

      <form
        onSubmit={handleAdd}
        className="grid gap-3 rounded-2xl border p-4 sm:grid-cols-12"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <div className="sm:col-span-4">
          <label htmlFor="habit-title" className="mb-1 block text-xs font-semibold">
            New habit
          </label>
          <input
            id="habit-title"
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Read 20 mins, Practice coding, Meditate"
            className="min-h-[42px] w-full rounded-xl border px-3 text-sm"
            style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="habit-cat" className="mb-1 block text-xs font-semibold">
            Category
          </label>
          <select
            id="habit-cat"
            value={category}
            onChange={(e) => setCategory(e.target.value as HabitCategory)}
            className="min-h-[42px] w-full rounded-xl border px-2.5 text-sm"
            style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
          >
            {HABIT_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="habit-freq" className="mb-1 block text-xs font-semibold">
            Frequency
          </label>
          <select
            id="habit-freq"
            value={frequency}
            onChange={(e) => setFrequency(e.target.value as "daily" | "weekly")}
            className="min-h-[42px] w-full rounded-xl border px-2.5 text-sm"
            style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
          >
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
          </select>
        </div>
        {frequency === "weekly" && (
          <div className="sm:col-span-1">
            <label htmlFor="habit-days" className="mb-1 block text-xs font-semibold">
              Days/wk
            </label>
            <input
              id="habit-days"
              type="number"
              min={1}
              max={7}
              value={targetDaysPerWeek}
              onChange={(e) => setTargetDaysPerWeek(Math.min(7, Math.max(1, Number(e.target.value))))}
              className="min-h-[42px] w-full rounded-xl border px-2 text-sm"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            />
          </div>
        )}
        <div className={frequency === "weekly" ? "sm:col-span-1" : "sm:col-span-2"}>
          <label htmlFor="habit-rem" className="mb-1 block text-xs font-semibold">
            Reminder
          </label>
          <input
            id="habit-rem"
            type="time"
            value={reminderTime}
            onChange={(e) => setReminderTime(e.target.value)}
            className="min-h-[42px] w-full rounded-xl border px-2 text-sm"
            style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
          />
        </div>
        <div className="flex items-end sm:col-span-2">
          <button
            type="submit"
            className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Habit
          </button>
        </div>
      </form>

      {loading ? (
        <div className="h-32 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-surface-soft)" }} />
      ) : habits.length === 0 ? (
        <div
          className="rounded-2xl border p-8 text-center"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <p className="text-base font-bold">No habits tracked yet</p>
          <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            Add daily or weekly habits like reading, coding, exercise, or meditation above.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {habits.map((h) => (
            <div
              key={h.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <button
                type="button"
                onClick={() => handleToggle(h.id)}
                className="flex flex-1 items-center gap-3 text-left"
              >
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2"
                  style={{
                    borderColor: h.completedToday ? "var(--accent)" : "var(--border-strong)",
                    backgroundColor: h.completedToday ? "var(--accent)" : "transparent",
                    color: "var(--accent-contrast)",
                  }}
                >
                  {h.completedToday && <Check className="h-4 w-4" aria-hidden="true" />}
                </span>
                <div>
                  <p className="text-sm font-bold">{h.title}</p>
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {h.category} · {h.frequency}
                    {h.reminderTime ? ` · Reminder ${h.reminderTime}` : ""} · 7d: {h.weeklyCompletions}/
                    {h.frequency === "daily" ? 7 : h.targetDaysPerWeek} · 30d: {h.consistencyRate30d}%
                  </p>
                </div>
              </button>

              <div className="flex items-center gap-3">
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold"
                  style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                >
                  <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  {h.currentStreak}d
                </span>
                <button
                  type="button"
                  onClick={() => handleDelete(h.id)}
                  aria-label={`Delete habit ${h.title}`}
                  className="rounded-lg p-1.5 text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
