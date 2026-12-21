"use client";

import React, { useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Bell,
  CalendarClock,
  Check,
  Coffee,
  Edit3,
  Gem,
  Paperclip,
  Play,
  Repeat,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type { TaskRecord } from "@/types/seasona";
import { formatReadableDate, formatTimeDisplay, isTaskOverdue } from "@/lib/dates";
import {
  formatLocalizedNumber,
  translateCategoryName,
  translatePriorityLabel,
} from "@/lib/i18n";
import { describeRecurrence } from "@/lib/recurrence";
import { useSeasona } from "./SeasonaProvider";

const DigitalActivityPanel = dynamic(
  () => import("./DigitalActivityPanel").then((m) => m.DigitalActivityPanel),
  { ssr: false },
);
const RescheduleModal = dynamic(
  () => import("./RescheduleModal").then((m) => m.RescheduleModal),
  { ssr: false },
);

const PRIORITY_STYLES: Record<string, { bg: string; text: string; label: string }> = {
  low: { bg: "#eef2f6", text: "#475569", label: "Low" },
  normal: { bg: "var(--accent-soft)", text: "var(--accent)", label: "Medium" },
  medium: { bg: "var(--accent-soft)", text: "var(--accent)", label: "Medium" },
  high: { bg: "#fff3df", text: "#9a5400", label: "High" },
  urgent: { bg: "#fdebec", text: "#b42318", label: "Urgent" },
};

export const TaskCard = React.memo(function TaskCard({
  task,
  onEdit,
  onMutated,
}: {
  task: TaskRecord;
  onEdit: (task: TaskRecord) => void;
  onMutated: () => void;
}) {
  const { user, showToast, refreshNotifications, language, locale, t } = useSeasona();
  const tz = user?.profile.timezone || "UTC";
  const overdue = isTaskOverdue(task.scheduledDate, task.startTime, task.status, tz);
  const completed = task.status === "completed";
  const skipped = task.status === "skipped";
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [verifyPrompt, setVerifyPrompt] = useState<string | null>(null);
  const [verifyNote, setVerifyNote] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlightRef = useRef(false);

  const toggleComplete = async (confirmCompletion = false) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    try {
      const nextStatus = completed ? "pending" : "completed";
      const res = await fetch(`/api/tasks/${encodeURIComponent(task.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          ...(confirmCompletion ? { confirmCompletion: true } : {}),
          ...(verifyNote.trim() ? { verificationNote: verifyNote.trim() } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        requiresVerification?: boolean;
      };
      if (!res.ok) {
        if (data.requiresVerification) {
          setVerifyPrompt(data.error || "Please verify or confirm completion.");
        } else {
          showToast(data.error || "Could not update task.");
        }
        return;
      }
      setVerifyPrompt(null);
      setVerifyNote("");
      showToast(
        completed
          ? t("tasks.restoredToast")
          : t("tasks.completedToast", { title: task.title }),
      );
      onMutated();
      refreshNotifications();
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const handleQuickAction = async (
    action: "snooze_15" | "snooze_30" | "tomorrow" | "skip",
  ) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(task.id)}/action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        showToast(
          action === "tomorrow"
            ? t("tasks.movedTomorrowToast")
            : action === "skip"
              ? t("tasks.skippedToast")
              : t("tasks.snoozedToast"),
        );
        onMutated();
        refreshNotifications();
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const handleDelete = async (scope: "this_only" | "entire_series" = "this_only") => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(task.id)}?scope=${scope}`, {
        method: "DELETE",
      });
      if (res.ok) {
        showToast(
          scope === "entire_series"
            ? t("tasks.deletedSeriesToast", { title: task.title })
            : t("tasks.deletedToast", { title: task.title }),
        );
        onMutated();
      }
    } finally {
      inFlightRef.current = false;
      setBusy(false);
    }
  };

  const priorityMeta = PRIORITY_STYLES[task.priority] || PRIORITY_STYLES.normal;
  const gemValue = task.difficulty === "hard" ? 3 : task.difficulty === "medium" ? 2 : 1;

  return (
    <article
      className="group rounded-2xl border p-4 transition-all"
      style={{
        backgroundColor: completed ? "var(--bg-surface-soft)" : "var(--bg-surface)",
        borderColor: overdue ? "#dc2626" : "var(--border-subtle)",
        boxShadow: completed ? "none" : "var(--shadow-card)",
        opacity: skipped ? 0.7 : 1,
      }}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3 sm:gap-3.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => toggleComplete(false)}
            aria-pressed={completed}
            aria-label={completed ? `Undo completion of ${task.title}` : `Mark ${task.title} complete`}
            className="-ml-2 -mt-1.5 flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full transition-transform active:scale-95"
          >
            <span
              className="flex h-7 w-7 items-center justify-center rounded-full border-2"
              style={{
                borderColor: completed ? "var(--accent)" : "var(--border-strong)",
                backgroundColor: completed ? "var(--accent)" : "transparent",
                color: "var(--accent-contrast)",
              }}
            >
              {completed && <Check className="h-4 w-4" aria-hidden="true" />}
            </span>
          </button>

          <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              className={`min-w-0 break-words text-base font-semibold leading-snug ${
                completed ? "line-through opacity-70" : ""
              }`}
            >
              {task.title}
            </h3>

            {task.isBreak && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                style={{ backgroundColor: "#e7f6ee", color: "#146c43" }}
              >
                <Coffee className="h-3 w-3" aria-hidden="true" />
                {t("tasks.breakBadge")}
              </span>
            )}

            {overdue && (
              <span
                className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                style={{ backgroundColor: "#fdebec", color: "#b42318" }}
              >
                {t("tasks.overdueBadge")}
              </span>
            )}

            {skipped && (
              <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                {t("common.skipped")}
              </span>
            )}
          </div>

          {task.description && (
            <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
              {task.description}
            </p>
          )}

          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
            <span
              className="rounded-full px-2.5 py-0.5 font-semibold"
              style={{ backgroundColor: "var(--bg-surface-soft)", color: "var(--text-secondary)" }}
            >
              {formatReadableDate(task.scheduledDate, tz, locale)}
              {task.startTime ? ` · ${formatTimeDisplay(task.startTime, locale)}` : ""}
              {task.endTime ? `–${formatTimeDisplay(task.endTime, locale)}` : ""}
            </span>

            <span
              className="rounded-full px-2.5 py-0.5 font-semibold"
              style={{ backgroundColor: priorityMeta.bg, color: priorityMeta.text }}
            >
              {translatePriorityLabel(language, task.priority)}
            </span>

            <span
              className="rounded-full border px-2.5 py-0.5 font-medium"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
            >
              {translateCategoryName(language, task.categoryName)}
            </span>

            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold"
              style={{ backgroundColor: "var(--bg-surface-soft)", color: "var(--accent)" }}
            >
              <Gem className="h-3 w-3" aria-hidden="true" />
              {formatLocalizedNumber(language, gemValue)}G
            </span>

            {task.verificationStatus === "verified" && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold"
                style={{ backgroundColor: "var(--badge-success-bg)", color: "var(--badge-success-text)" }}
              >
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                {t("common.verified")}
              </span>
            )}

            {task.reminderOffsetMinutes !== null && task.reminderOffsetMinutes !== undefined && (
              <span className="inline-flex items-center gap-1" style={{ color: "var(--text-muted)" }}>
                <Bell className="h-3 w-3" aria-hidden="true" />
                {task.reminderOffsetMinutes === 0
                  ? t("settings.remAtTime")
                  : t("settings.remMinsBefore", {
                      mins: formatLocalizedNumber(language, task.reminderOffsetMinutes),
                    })}
              </span>
            )}

            {task.recurringRule && (
              <span className="inline-flex items-center gap-1" style={{ color: "var(--text-muted)" }}>
                <Repeat className="h-3 w-3" aria-hidden="true" />
                {describeRecurrence(task.recurringRule)}
              </span>
            )}

            {task.attachmentName &&
              task.attachmentUrl &&
              (task.attachmentUrl.startsWith("/api/attachments/") ||
                /^https:\/\//i.test(task.attachmentUrl)) && (
              <a
                href={task.attachmentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium underline"
                style={{ color: "var(--accent)" }}
              >
                <Paperclip className="h-3 w-3" aria-hidden="true" />
                {task.attachmentName}
              </a>
            )}
          </div>
        </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pl-10 sm:shrink-0 sm:pl-0">
          {!completed && (task.activityType || task.verificationMethod === "activity_timer") && (
            <button
              type="button"
              onClick={() => setActivityOpen(true)}
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold hover:opacity-80"
              style={{ borderColor: "var(--border-subtle)", color: "var(--accent)" }}
              title={t("tasks.trackActivityTitle")}
            >
              <Play className="h-3 w-3" aria-hidden="true" />
              {t("tasks.trackActivity")}
            </button>
          )}
          {!completed && (
            <>
              <button
                type="button"
                onClick={() => handleQuickAction("snooze_15")}
                disabled={busy}
                className="rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:opacity-80"
                style={{ borderColor: "var(--border-subtle)" }}
                title={t("tasks.snooze15")}
              >
                +15m
              </button>
              <button
                type="button"
                onClick={() => handleQuickAction("tomorrow")}
                disabled={busy}
                className="rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:opacity-80"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                {t("common.tomorrow")}
              </button>
              <button
                type="button"
                onClick={() => setRescheduleOpen(true)}
                aria-label={`${t("tasks.reschedule")} ${task.title}`}
                className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border px-2 text-xs font-medium hover:opacity-80"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <CalendarClock className="h-4 w-4" aria-hidden="true" />
              </button>
            </>
          )}

          {completed && (
            <button
              type="button"
              onClick={() => toggleComplete(false)}
              disabled={busy}
              aria-label={t("tasks.undoCompleteAria", { title: task.title })}
              className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {t("common.back")}
            </button>
          )}

          <button
            type="button"
            onClick={() => onEdit(task)}
            aria-label={`${t("common.edit")} ${task.title}`}
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border hover:opacity-80"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <Edit3 className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => handleDelete("this_only")}
            disabled={busy}
            aria-label={`${t("common.delete")} ${task.title}`}
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border text-red-700 hover:bg-red-50"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
          {task.recurringRuleId && (
            <button
              type="button"
              onClick={() => handleDelete("entire_series")}
              disabled={busy}
              className="rounded-lg border px-2 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-50"
              style={{ borderColor: "var(--border-subtle)" }}
              title={t("tasks.deleteSeriesTitle")}
            >
              {t("tasks.deleteSeries")}
            </button>
          )}
        </div>
      </div>

      {verifyPrompt && !completed && (
        <div
          className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border p-3 text-xs"
          style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
        >
          <p className="w-full font-semibold" style={{ color: "var(--text-primary)" }}>
            {verifyPrompt}
          </p>
          <input
            type="text"
            value={verifyNote}
            onChange={(e) => setVerifyNote(e.target.value)}
            placeholder={t("tasks.optionalNotePlaceholder")}
            className="min-h-[36px] flex-1 rounded-lg border px-2.5 text-xs"
            style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => toggleComplete(true)}
            className="min-h-[36px] rounded-lg px-3 font-semibold"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            {t("tasks.confirmCompletion")}
          </button>
          <button
            type="button"
            onClick={() => setVerifyPrompt(null)}
            className="min-h-[36px] rounded-lg border px-2.5 font-semibold"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            {t("common.cancel")}
          </button>
        </div>
      )}

      {rescheduleOpen && (
        <RescheduleModal
          open={rescheduleOpen}
          task={task}
          onClose={() => setRescheduleOpen(false)}
          onSaved={() => {
            setRescheduleOpen(false);
            onMutated();
          }}
        />
      )}

      {activityOpen && (
        <DigitalActivityPanel
          open={activityOpen}
          initialTask={{
            id: task.id,
            title: task.title,
            activityType: task.activityType,
            targetDurationMinutes: task.targetDurationMinutes,
          }}
          onClose={() => setActivityOpen(false)}
          onCompleted={() => {
            setActivityOpen(false);
            onMutated();
          }}
        />
      )}
    </article>
  );
});
