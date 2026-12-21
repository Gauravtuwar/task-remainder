"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Moon, Plus, Sun, Sunrise, Trash2 } from "lucide-react";
import type { DailyRoutineRecord } from "@/types/seasona";
import { AppShell } from "@/components/AppShell";
import { HabitTrackerSection } from "@/components/HabitTrackerSection";
import { useSeasona } from "@/components/SeasonaProvider";
import { getTodayDateString } from "@/lib/dates";

const STARTER_ROUTINES: Array<{
  period: "morning" | "afternoon" | "evening";
  title: string;
  timeSlot: string;
  durationMinutes: number;
}> = [
  { period: "morning", title: "Drink a glass of warm water", timeSlot: "07:15", durationMinutes: 5 },
  { period: "morning", title: "10-minute gentle stretch & sunlight", timeSlot: "07:30", durationMinutes: 10 },
  { period: "afternoon", title: "Midday hydration & eye rest", timeSlot: "14:30", durationMinutes: 10 },
  { period: "evening", title: "Review tomorrow's top 3 priorities", timeSlot: "20:00", durationMinutes: 10 },
];

export default function RoutinesPage() {
  const router = useRouter();
  const { user, showToast, t } = useSeasona();
  const [routines, setRoutines] = useState<DailyRoutineRecord[]>([]);
  const [activeTab, setActiveTab] = useState<"routines" | "habits">("routines");
  const [period, setPeriod] = useState<"morning" | "afternoon" | "evening">("morning");
  const [title, setTitle] = useState("");
  const [timeSlot, setTimeSlot] = useState("07:30");
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [loading, setLoading] = useState(true);

  const tz = user?.profile.timezone || "UTC";
  const today = getTodayDateString(tz);

  const loadRoutines = useCallback(async () => {
    try {
      const res = await fetch("/api/routines", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (res.ok) {
        const d = (await res.json()) as { routines: DailyRoutineRecord[] };
        setRoutines(d.routines || []);
      }
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadRoutines();
    }, 0);
    return () => clearTimeout(t);
  }, [loadRoutines]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const res = await fetch("/api/routines", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ period, title: title.trim(), timeSlot, durationMinutes }),
    });
    if (res.ok) {
      setTitle("");
      showToast(t("routines.addedToast"));
      loadRoutines();
    }
  };

  const toggleDone = async (id: string) => {
    const res = await fetch(`/api/routines/${encodeURIComponent(id)}`, { method: "PATCH" });
    if (res.ok) loadRoutines();
  };

  const removeRoutine = async (id: string) => {
    const res = await fetch(`/api/routines/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) {
      showToast(t("routines.removedToast"));
      loadRoutines();
    }
  };

  const addStarterSet = async () => {
    for (const item of STARTER_ROUTINES) {
      await fetch("/api/routines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item),
      });
    }
    showToast(t("routines.starterAddedToast"));
    loadRoutines();
  };

  const periods: Array<{
    key: "morning" | "afternoon" | "evening";
    label: string;
    icon: typeof Sunrise;
  }> = [
    { key: "morning", label: t("tasks.morning"), icon: Sunrise },
    { key: "afternoon", label: t("tasks.afternoon"), icon: Sun },
    { key: "evening", label: t("tasks.evening"), icon: Moon },
  ];

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold sm:text-3xl">{t("tasks.routinesTitle")}</h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              {t("tasks.routinesSubtitle")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "routines", label: t("nav.routines") },
                { id: "habits", label: t("habits.pageTitle") },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className="min-h-[40px] rounded-xl border px-3.5 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor:
                    activeTab === tab.id ? "var(--accent)" : "var(--bg-surface)",
                  color:
                    activeTab === tab.id ? "var(--accent-contrast)" : "var(--text-secondary)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                {tab.label}
              </button>
            ))}
            {activeTab === "routines" && routines.length === 0 && !loading && (
              <button
                type="button"
                onClick={addStarterSet}
                className="min-h-[40px] rounded-xl border px-4 py-1.5 text-xs font-semibold"
                style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
              >
                {t("routines.addStarterIdeas")}
              </button>
            )}
          </div>
        </div>

        {activeTab === "habits" ? (
          <HabitTrackerSection />
        ) : (
          <>

        {/* Add Routine Form */}
        <form
          onSubmit={handleAdd}
          className="grid gap-3 rounded-2xl border p-4 sm:grid-cols-12"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div className="sm:col-span-3">
            <label htmlFor="routine-period" className="mb-1 block text-xs font-semibold">
              {t("routines.partOfDay")}
            </label>
            <select
              id="routine-period"
              value={period}
              onChange={(e) => setPeriod(e.target.value as "morning" | "afternoon" | "evening")}
              className="min-h-[44px] w-full rounded-xl border px-3 text-sm"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            >
              <option value="morning">{t("tasks.morning")}</option>
              <option value="afternoon">{t("tasks.afternoon")}</option>
              <option value="evening">{t("tasks.evening")}</option>
            </select>
          </div>
          <div className="sm:col-span-4">
            <label htmlFor="routine-title" className="mb-1 block text-xs font-semibold">
              {t("routines.routineStep")}
            </label>
            <input
              id="routine-title"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("routines.routinePlaceholder")}
              className="min-h-[44px] w-full rounded-xl border px-3.5 text-sm"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="routine-time" className="mb-1 block text-xs font-semibold">
              {t("routines.timeLabel")}
            </label>
            <input
              id="routine-time"
              type="time"
              value={timeSlot}
              onChange={(e) => setTimeSlot(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border px-3 text-sm"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            />
          </div>
          <div className="sm:col-span-1">
            <label htmlFor="routine-dur" className="mb-1 block text-xs font-semibold">
              {t("routines.minutesShort")}
            </label>
            <input
              id="routine-dur"
              type="number"
              min={1}
              max={240}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="min-h-[44px] w-full rounded-xl border px-2 text-sm"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            />
          </div>
          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t("common.add")}
            </button>
          </div>
        </form>

        {/* Three Period Cards */}
        <div className="grid gap-5 lg:grid-cols-3">
          {periods.map((p) => {
            const Icon = p.icon;
            const list = routines.filter((r) => r.period === p.key);
            return (
              <section
                key={p.key}
                className="rounded-2xl border p-5"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", boxShadow: "var(--shadow-card)" }}
              >
                <div className="flex items-center gap-2.5 border-b pb-3" style={{ borderColor: "var(--border-subtle)" }}>
                  <Icon className="h-5 w-5" style={{ color: "var(--accent)" }} aria-hidden="true" />
                  <h2 className="text-base font-bold">{p.label}</h2>
                </div>

                {list.length === 0 ? (
                  <p className="py-6 text-center text-xs" style={{ color: "var(--text-muted)" }}>
                    {t("routines.noStepsPeriod", { period: p.label })}
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2.5">
                    {list.map((r) => {
                      const doneToday = r.lastCompletedDate === today;
                      return (
                        <li
                          key={r.id}
                          className="flex items-center justify-between gap-2 rounded-xl border p-3"
                          style={{
                            backgroundColor: doneToday ? "var(--bg-surface-soft)" : "var(--bg-surface)",
                            borderColor: "var(--border-subtle)",
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => toggleDone(r.id)}
                            aria-pressed={doneToday}
                            className="flex flex-1 items-center gap-2.5 text-left"
                          >
                            <span
                              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2"
                              style={{
                                borderColor: doneToday ? "var(--accent)" : "var(--border-strong)",
                                backgroundColor: doneToday ? "var(--accent)" : "transparent",
                                color: "var(--accent-contrast)",
                              }}
                            >
                              {doneToday && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                            </span>
                            <div>
                              <p className={`text-sm font-semibold ${doneToday ? "line-through opacity-70" : ""}`}>
                                {r.title}
                              </p>
                              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                                {r.timeSlot} · {r.durationMinutes} {t("routines.unitMin")}
                              </p>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => removeRoutine(r.id)}
                            aria-label={`${t("common.delete")} ${r.title}`}
                            className="rounded-lg p-1.5 text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
