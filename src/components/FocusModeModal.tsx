"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, Coffee, Pause, Play, RotateCcw, SkipForward, X } from "lucide-react";
import type { TaskRecord } from "@/types/seasona";
import { formatTimeDisplay } from "@/lib/dates";
import { formatLocalizedNumber, translateCategoryName } from "@/lib/i18n";
import { useSeasona } from "./SeasonaProvider";

export function FocusModeModal({
  open,
  tasks,
  onClose,
  onTaskUpdated,
}: {
  open: boolean;
  tasks: TaskRecord[];
  onClose: () => void;
  onTaskUpdated: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const { showToast, language, locale, t } = useSeasona();
  const pendingTasks = tasks.filter((t) => t.status === "pending");
  const [index, setIndex] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setIndex(0);
      setSecondsLeft(25 * 60);
      setRunning(false);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          showToast(t("focus.finishedToast"));
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [running, showToast, t]);

  const currentTask = pendingTasks[index] || pendingTasks[0] || null;
  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const secs = String(secondsLeft % 60).padStart(2, "0");

  const completeCurrent = async () => {
    if (!currentTask) return;
    const res = await fetch(`/api/tasks/${encodeURIComponent(currentTask.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "completed" }),
    });
    if (res.ok) {
      showToast(t("tasks.completedToast", { title: currentTask.title }));
      setRunning(false);
      setSecondsLeft(25 * 60);
      onTaskUpdated();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="focus-mode-title"
      onClose={onClose}
      className="m-auto w-[min(95vw,560px)] rounded-3xl border p-0 shadow-2xl"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
        color: "var(--text-primary)",
      }}
    >
      <div className="p-7 text-center">
        <div className="flex items-center justify-between">
          <span
            className="rounded-full px-3 py-1 text-xs font-semibold"
            style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
          >
            {t("focus.badge")}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("focus.exitAria")}
            className="rounded-lg p-2 hover:opacity-80"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {!currentTask ? (
          <div className="py-12">
            <h1 id="focus-mode-title" className="text-2xl font-bold">
              {t("focus.allDoneTitle")}
            </h1>
            <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
              {t("focus.allDoneDesc")}
            </p>
          </div>
        ) : (
          <div className="mt-6">
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              {t("focus.taskOf", {
                current: formatLocalizedNumber(language, Math.min(index + 1, pendingTasks.length)),
                total: formatLocalizedNumber(language, pendingTasks.length),
                category: translateCategoryName(language, currentTask.categoryName),
              })}
            </p>
            <h1 id="focus-mode-title" className="mt-2 text-2xl font-bold">
              {currentTask.title}
            </h1>
            {currentTask.description && (
              <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
                {currentTask.description}
              </p>
            )}
            <p className="mt-2 text-xs font-medium" style={{ color: "var(--text-muted)" }}>
              {currentTask.startTime
                ? t("focus.scheduledAt", { time: formatTimeDisplay(currentTask.startTime, locale) })
                : t("focus.flexibleTime")}
            </p>

            <div
              className="mx-auto mt-6 max-w-xs rounded-2xl border p-5"
              style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
            >
              <div
                className="text-4xl font-bold tabular-nums tracking-tight"
                style={{ fontFamily: "var(--font-mono)" }}
              >
                {mins}:{secs}
              </div>
              <div className="mt-4 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setRunning((r) => !r)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                >
                  {running ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                  {running ? t("focus.pause") : t("focus.start")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRunning(false);
                    setSecondsLeft(25 * 60);
                  }}
                  aria-label={t("focus.resetAria")}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border px-3 py-2 text-sm font-medium"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRunning(false);
                    setSecondsLeft(5 * 60);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-xl border px-3 py-2 text-xs font-semibold"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <Coffee className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("focus.fiveMinBreak")}
                </button>
              </div>
            </div>

            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={completeCurrent}
                className="inline-flex min-h-[46px] items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                <Check className="h-4 w-4" aria-hidden="true" />
                {t("focus.completeNext")}
              </button>
              {pendingTasks.length > 1 && (
                <button
                  type="button"
                  onClick={() => setIndex((i) => (i + 1) % pendingTasks.length)}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                  {t("focus.nextTask")}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
