"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Flame, Plus, Trash2 } from "lucide-react";
import type { HabitCategory, HabitRecord } from "@/types/seasona";
import { formatLocalizedNumber } from "@/lib/i18n";
import { useSeasona } from "./SeasonaProvider";

const HABIT_CATEGORIES: Array<{ value: HabitCategory; key: string }> = [
  { value: "reading", key: "habits.catReading" },
  { value: "exercise", key: "habits.catExercise" },
  { value: "studying", key: "habits.catStudying" },
  { value: "coding", key: "habits.catCoding" },
  { value: "meditation", key: "habits.catMeditation" },
  { value: "other", key: "habits.catOther" },
];

export function HabitTrackerSection() {
  const router = useRouter();
  const { showToast, refreshNotifications, language, t } = useSeasona();
  const [habits, setHabits] = useState<HabitRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<HabitCategory>("reading");
  const [frequency, setFrequency] = useState<"daily" | "weekly">("daily");
  const [targetDaysPerWeek, setTargetDaysPerWeek] = useState(7);
  const [reminderTime, setReminderTime] = useState("");
  const [adding, setAdding] = useState(false);
  const togglingIdsRef = useRef<Set<string>>(new Set());
  const deletingIdsRef = useRef<Set<string>>(new Set());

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
    const onReconnect = () => {
      void loadHabits();
    };
    window.addEventListener("tasker:reconnected", onReconnect);
    return () => window.removeEventListener("tasker:reconnected", onReconnect);
  }, [loadHabits]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || adding) return;
    setAdding(true);
    try {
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
        showToast(t("habits.addedToast"));
        await loadHabits();
      }
    } finally {
      setAdding(false);
    }
  };

  const handleToggle = async (id: string) => {
    if (togglingIdsRef.current.has(id)) return;
    togglingIdsRef.current.add(id);
    const snapshot = habits;
    setHabits((prev) =>
      prev.map((h) => {
        if (h.id !== id) return h;
        const nextDone = !h.completedToday;
        return {
          ...h,
          completedToday: nextDone,
          currentStreak: nextDone ? h.currentStreak + 1 : Math.max(0, h.currentStreak - 1),
          weeklyCompletions: nextDone
            ? h.weeklyCompletions + 1
            : Math.max(0, h.weeklyCompletions - 1),
        };
      }),
    );
    try {
      const res = await fetch(`/api/habits/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        await loadHabits();
      } else {
        setHabits(snapshot);
      }
    } catch {
      setHabits(snapshot);
    } finally {
      togglingIdsRef.current.delete(id);
    }
  };

  const handleDelete = async (id: string) => {
    if (deletingIdsRef.current.has(id)) return;
    deletingIdsRef.current.add(id);
    const snapshot = habits;
    setHabits((prev) => prev.filter((h) => h.id !== id));
    try {
      const res = await fetch(`/api/habits/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        showToast(t("habits.removedToast"));
        await loadHabits();
      } else {
        setHabits(snapshot);
      }
    } catch {
      setHabits(snapshot);
    } finally {
      deletingIdsRef.current.delete(id);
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
            {t("habits.completedToday")}
          </p>
          <p className="mt-1 text-2xl font-extrabold">
            {formatLocalizedNumber(language, doneCount)} / {formatLocalizedNumber(language, habits.length)}
          </p>
        </div>
        <div
          className="rounded-2xl border p-4"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <p className="text-xs font-semibold uppercase" style={{ color: "var(--text-muted)" }}>
            {t("habits.consistency30d")}
          </p>
          <p className="mt-1 text-2xl font-extrabold">{formatLocalizedNumber(language, avgConsistency)}%</p>
        </div>
        <div
          className="rounded-2xl border p-4"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <p className="text-xs font-semibold uppercase" style={{ color: "var(--text-muted)" }}>
            {t("habits.bestStreak")}
          </p>
          <p className="mt-1 text-2xl font-extrabold">
            {formatLocalizedNumber(language, habits.reduce((m, h) => Math.max(m, h.longestStreak), 0))}{" "}
            {t("common.days")}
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
            {t("habits.newHabitLabel")}
          </label>
          <input
            id="habit-title"
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("habits.newHabitPlaceholder")}
            className="min-h-[42px] w-full rounded-xl border px-3 text-sm"
            style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="habit-cat" className="mb-1 block text-xs font-semibold">
            {t("habits.categoryLabel")}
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
                {t(c.key)}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="habit-freq" className="mb-1 block text-xs font-semibold">
            {t("habits.frequencyLabel")}
          </label>
          <select
            id="habit-freq"
            value={frequency}
            onChange={(e) => setFrequency(e.target.value as "daily" | "weekly")}
            className="min-h-[42px] w-full rounded-xl border px-2.5 text-sm"
            style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
          >
            <option value="daily">{t("habits.daily")}</option>
            <option value="weekly">{t("habits.weekly")}</option>
          </select>
        </div>
        {frequency === "weekly" && (
          <div className="sm:col-span-1">
            <label htmlFor="habit-days" className="mb-1 block text-xs font-semibold">
              {t("habits.daysPerWeek")}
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
            {t("habits.reminderLabel")}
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
            disabled={adding}
            className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold disabled:opacity-60"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("habits.addHabitBtn")}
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
          <p className="text-base font-bold">{t("habits.noHabitsTitle")}</p>
          <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
            {t("habits.noHabitsDesc")}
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
                    {(() => {
                      const catMap: Record<string, string> = {
                        Reading: t("habits.catReading"),
                        Exercise: t("habits.catExercise"),
                        Studying: t("habits.catStudying"),
                        Coding: t("habits.catCoding"),
                        Meditation: t("habits.catMeditation"),
                        Other: t("habits.catOther"),
                      };
                      return catMap[h.category] || h.category;
                    })()}{" "}
                    · {h.frequency === "daily" ? t("habits.daily") : t("habits.weekly")}
                    {h.reminderTime ? ` · ${t("habits.reminderLabel")} ${h.reminderTime}` : ""} · 7d:{" "}
                    {formatLocalizedNumber(language, h.weeklyCompletions)}/
                    {formatLocalizedNumber(language, h.frequency === "daily" ? 7 : h.targetDaysPerWeek)} · 30d:{" "}
                    {formatLocalizedNumber(language, h.consistencyRate30d)}%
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
