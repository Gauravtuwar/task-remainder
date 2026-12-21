"use client";

import React, { useEffect, useRef, useState } from "react";
import { CalendarClock, X } from "lucide-react";
import type { TaskRecord } from "@/types/seasona";
import { findOverlappingTasks, formatReadableDate, formatTimeDisplay } from "@/lib/dates";
import { useSeasona } from "./SeasonaProvider";

export function RescheduleModal({
  open,
  task,
  notificationId,
  onClose,
  onSaved,
}: {
  open: boolean;
  task: Pick<TaskRecord, "id" | "title" | "scheduledDate" | "startTime" | "endTime">;
  notificationId?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const { showToast, locale, t } = useSeasona();
  const [date, setDate] = useState(task.scheduledDate);
  const [startTime, setStartTime] = useState(task.startTime || "");
  const [endTime, setEndTime] = useState(task.endTime || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingTasks, setPendingTasks] = useState<TaskRecord[]>([]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    fetch("/api/tasks?filter=pending", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { tasks?: TaskRecord[] } | null) => {
        if (active && d?.tasks) setPendingTasks(d.tasks);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open]);

  const timeOverlaps = findOverlappingTasks(
    {
      id: task.id,
      scheduledDate: date,
      startTime: startTime || null,
      endTime: endTime || null,
    },
    pendingTasks,
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const q = notificationId ? `?notificationId=${encodeURIComponent(notificationId)}` : "";
      const res = await fetch(`/api/tasks/${encodeURIComponent(task.id)}/action${q}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reschedule",
          scheduledDate: date,
          startTime: startTime || null,
          endTime: endTime || null,
        }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error || "Could not reschedule task.");
      }
      showToast(
        t("tasks.rescheduledToast", {
          title: task.title,
          date: formatReadableDate(date, locale),
        }),
      );
      onSaved();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to reschedule.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="reschedule-title"
      onClose={onClose}
      className="m-auto w-[min(94vw,440px)] rounded-2xl border p-0 shadow-2xl"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
        color: "var(--text-primary)",
      }}
    >
      <form onSubmit={handleSubmit} className="p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
            >
              <CalendarClock className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h1 id="reschedule-title" className="text-lg font-bold">
                {t("tasks.rescheduleTitle")}
              </h1>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                {task.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="rounded-lg p-2 hover:opacity-80"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div>
            <label htmlFor="reschedule-date" className="mb-1 block text-sm font-semibold">
              {t("tasks.newDateLabel")}
            </label>
            <input
              id="reschedule-date"
              type="date"
              required
              autoFocus
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="reschedule-start" className="mb-1 block text-sm font-semibold">
                {t("tasks.fieldStartTime")}
              </label>
              <input
                id="reschedule-start"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </div>
            <div>
              <label htmlFor="reschedule-end" className="mb-1 block text-sm font-semibold">
                {t("tasks.fieldEndTime")}
              </label>
              <input
                id="reschedule-end"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </div>
          </div>
        </div>

        {timeOverlaps.length > 0 && (
          <p
            role="status"
            className="mt-3 rounded-xl border px-3 py-2 text-xs font-medium"
            style={{
              backgroundColor: "var(--badge-warn-bg)",
              color: "var(--badge-warn-text)",
              borderColor: "var(--border-subtle)",
            }}
          >
            {t("tasks.rescheduleOverlap", {
              list: timeOverlaps
                .map((o) => `${o.title} (${formatTimeDisplay(o.startTime, locale)})`)
                .join(", "),
            })}
          </p>
        )}

        {error && (
          <p role="alert" className="mt-3 text-sm font-medium text-red-700">
            {error}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border px-4 py-2 text-sm font-semibold"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] rounded-xl px-5 py-2 text-sm font-semibold disabled:opacity-60"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            {saving ? t("tasks.updatingBtn") : t("tasks.saveNewTimeBtn")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
