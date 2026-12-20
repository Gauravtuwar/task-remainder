"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Coffee,
  Edit3,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import type {
  DailyPlanRecord,
  DailyPlanScheduleItem,
  TaskPriority,
} from "@/types/seasona";
import { useSeasona } from "@/components/SeasonaProvider";
import { formatTimeDisplay } from "@/lib/dates";
import { readResponseJson } from "@/lib/http";

const PRIORITY_BADGE: Record<TaskPriority, { bg: string; text: string; label: string }> = {
  low: { bg: "#eef2f6", text: "#475569", label: "Low" },
  normal: { bg: "var(--accent-soft)", text: "var(--accent)", label: "Medium" },
  medium: { bg: "var(--accent-soft)", text: "var(--accent)", label: "Medium" },
  high: { bg: "#fff3df", text: "#9a5400", label: "High" },
  urgent: { bg: "#fdebec", text: "#b42318", label: "Urgent" },
};

function formatDurationSourceBadge(item: DailyPlanScheduleItem): {
  label: string;
  title: string;
} {
  if (item.kind === "break") {
    return {
      label: `Break · ${item.durationMinutes}m`,
      title: "Suggested rest break between deep focus blocks",
    };
  }
  if (item.durationSource === "user_provided") {
    return {
      label: `User-set · ${item.durationMinutes}m`,
      title: "Duration specified by you on this task",
    };
  }
  if (item.durationSource === "user_time_window") {
    return {
      label: `Window · ${item.durationMinutes}m`,
      title: "Duration calculated from your task start/end times",
    };
  }
  return {
    label: `Est. ~${item.durationMinutes}m`,
    title: "AI-estimated duration based on task difficulty",
  };
}

export function AiDailyPlannerPanel({
  planDate,
  timezone,
  taskSignature,
  onPlanApplied,
}: {
  planDate: string;
  timezone: string;
  taskSignature: string;
  onPlanApplied: () => Promise<void> | void;
}) {
  const { showToast, t } = useSeasona();

  const [plan, setPlan] = useState<DailyPlanRecord | null>(null);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [applying, setApplying] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [availStart, setAvailStart] = useState("09:00");
  const [availEnd, setAvailEnd] = useState("21:00");
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editStartTime, setEditStartTime] = useState("09:00");
  const [editEndTime, setEditEndTime] = useState("09:30");

  const inFlightGenRef = useRef(false);

  const loadSavedPlan = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/planner?date=${encodeURIComponent(planDate)}&tz=${encodeURIComponent(timezone)}`,
        { cache: "no-store" },
      );
      if (!res.ok) return;
      const data = await readResponseJson<{ plan?: DailyPlanRecord | null }>(res);
      if (data?.plan) {
        setPlan(data.plan);
        setAvailStart(data.plan.availableStartTime);
        setAvailEnd(data.plan.availableEndTime);
      }
    } catch {
      // ignore offline on passive load
    } finally {
      setLoadingInitial(false);
    }
  }, [planDate, timezone]);

  useEffect(() => {
    let active = true;
    const t = setTimeout(() => {
      if (active) void loadSavedPlan();
    }, 0);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [loadSavedPlan, taskSignature]);

  const handleGenerate = async (action: "generate" | "regenerate") => {
    if (inFlightGenRef.current || generating) return;
    if (availStart && availEnd && availEnd <= availStart) {
      setError("Availability end time must be after start time.");
      return;
    }
    inFlightGenRef.current = true;
    setGenerating(true);
    setError(null);
    setConfirmOpen(false);
    setEditingItemId(null);

    try {
      const res = await fetch("/api/planner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          planDate,
          timezone,
          availableStartTime: availStart,
          availableEndTime: availEnd,
        }),
      });
      const data = await readResponseJson<{
        plan?: DailyPlanRecord;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data?.plan) {
        throw new Error(data?.error || `Could not generate plan (${res.status}).`);
      }
      setPlan(data.plan);
      showToast(data.message || "Daily plan ready.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to generate AI daily plan.");
    } finally {
      setGenerating(false);
      inFlightGenRef.current = false;
    }
  };

  const persistDraftUpdate = async (nextPlan: DailyPlanRecord) => {
    setSavingDraft(true);
    setError(null);
    try {
      const res = await fetch("/api/planner", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_draft",
          planDate: nextPlan.planDate,
          timezone,
          items: nextPlan.items.map((item, idx) => ({
            itemId: item.itemId,
            plannedStartTime: item.plannedStartTime,
            plannedEndTime: item.plannedEndTime,
            orderIndex: idx,
            accepted: item.accepted,
          })),
          postponeSuggestions: nextPlan.postponeSuggestions.map((p) => ({
            taskId: p.taskId,
            accepted: p.accepted,
          })),
        }),
      });
      const data = await readResponseJson<{ plan?: DailyPlanRecord; error?: string }>(res);
      if (!res.ok || !data?.plan) {
        throw new Error(data?.error || "Could not save draft adjustment.");
      }
      setPlan(data.plan);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to update schedule item.");
    } finally {
      setSavingDraft(false);
    }
  };

  const handleToggleAcceptItem = async (itemId: string) => {
    if (!plan || savingDraft) return;
    const nextPlan: DailyPlanRecord = {
      ...plan,
      items: plan.items.map((it) =>
        it.itemId === itemId ? { ...it, accepted: !it.accepted } : it,
      ),
    };
    setPlan(nextPlan);
    await persistDraftUpdate(nextPlan);
  };

  const handleTogglePostpone = async (taskId: string) => {
    if (!plan || savingDraft) return;
    const nextPlan: DailyPlanRecord = {
      ...plan,
      postponeSuggestions: plan.postponeSuggestions.map((p) =>
        p.taskId === taskId ? { ...p, accepted: !p.accepted } : p,
      ),
    };
    setPlan(nextPlan);
    await persistDraftUpdate(nextPlan);
  };

  const handleMoveItem = async (index: number, delta: -1 | 1) => {
    if (!plan || savingDraft) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= plan.items.length) return;
    const reordered = [...plan.items];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    const nextPlan: DailyPlanRecord = {
      ...plan,
      items: reordered.map((it, idx) => ({ ...it, orderIndex: idx })),
    };
    setPlan(nextPlan);
    await persistDraftUpdate(nextPlan);
  };

  const handleSaveItemTime = async (itemId: string) => {
    if (!plan || savingDraft) return;
    if (editEndTime <= editStartTime) {
      setError("End time must be after start time.");
      return;
    }
    const nextPlan: DailyPlanRecord = {
      ...plan,
      items: plan.items.map((it) =>
        it.itemId === itemId
          ? { ...it, plannedStartTime: editStartTime, plannedEndTime: editEndTime }
          : it,
      ),
    };
    setEditingItemId(null);
    await persistDraftUpdate(nextPlan);
  };

  const handleConfirmApply = async () => {
    if (!plan || applying) return;
    setApplying(true);
    setError(null);
    try {
      const res = await fetch("/api/planner", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "apply_plan",
          planDate: plan.planDate,
          timezone,
          confirmApply: true,
          items: plan.items.map((item, idx) => ({
            itemId: item.itemId,
            plannedStartTime: item.plannedStartTime,
            plannedEndTime: item.plannedEndTime,
            orderIndex: idx,
            accepted: item.accepted,
          })),
          postponeSuggestions: plan.postponeSuggestions.map((p) => ({
            taskId: p.taskId,
            accepted: p.accepted,
          })),
        }),
      });
      const data = await readResponseJson<{
        plan?: DailyPlanRecord;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data?.plan) {
        throw new Error(data?.error || "Could not apply schedule changes.");
      }
      setPlan(data.plan);
      setConfirmOpen(false);
      showToast(data.message || "Schedule updated cleanly.");
      await onPlanApplied();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to apply schedule changes.");
    } finally {
      setApplying(false);
    }
  };

  const acceptedTaskCount = plan
    ? plan.items.filter((i) => i.kind === "task" && i.accepted).length
    : 0;
  const acceptedPostponeCount = plan
    ? plan.postponeSuggestions.filter((p) => p.accepted).length
    : 0;

  return (
    <section
      aria-label="AI Daily Planner"
      className="rounded-3xl border p-5 sm:p-6"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
        boxShadow: "var(--shadow-card)",
      }}
    >
      {/* Header Row */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="h-5 w-5 shrink-0" style={{ color: "var(--accent)" }} aria-hidden="true" />
            <h2 className="text-lg font-extrabold sm:text-xl">{t("planner.title")}</h2>
            {plan && (
              <span
                className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor:
                    plan.status === "accepted" ? "var(--badge-success-bg)" : "var(--accent-soft)",
                  color:
                    plan.status === "accepted" ? "var(--badge-success-text)" : "var(--accent)",
                }}
              >
                {plan.status === "accepted" ? "Applied to Schedule" : "Draft Plan"}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
            Organizes pending priorities, detects time conflicts, adds healthy breaks, and keeps you in control.
          </p>
        </div>

        {/* Availability Window & Generate Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex min-w-0 flex-wrap items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs"
            style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface-soft)" }}
          >
            <Clock className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--accent)" }} aria-hidden="true" />
            <label htmlFor="planner-start" className="font-semibold" style={{ color: "var(--text-muted)" }}>
              From
            </label>
            <input
              id="planner-start"
              type="time"
              value={availStart}
              onChange={(e) => setAvailStart(e.target.value)}
              className="min-h-[34px] rounded-lg border px-1.5 text-xs font-medium"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            />
            <label htmlFor="planner-end" className="font-semibold" style={{ color: "var(--text-muted)" }}>
              to
            </label>
            <input
              id="planner-end"
              type="time"
              value={availEnd}
              onChange={(e) => setAvailEnd(e.target.value)}
              className="min-h-[34px] rounded-lg border px-1.5 text-xs font-medium"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            />
          </div>

          <button
            type="button"
            disabled={generating}
            onClick={() => handleGenerate(plan ? "regenerate" : "generate")}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold shadow-sm disabled:opacity-60 sm:text-sm"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            {generating ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : plan ? (
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            )}
            {generating ? t("common.loading") : plan ? t("planner.regenerateBtn") : t("planner.generateBtn")}
          </button>

          {plan && plan.items.length > 0 && (
            <button
              type="button"
              disabled={applying || savingDraft || (acceptedTaskCount === 0 && acceptedPostponeCount === 0)}
              onClick={() => setConfirmOpen(true)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-semibold disabled:opacity-50 sm:text-sm"
              style={{
                borderColor: "var(--accent)",
                backgroundColor: "var(--accent-soft)",
                color: "var(--accent)",
              }}
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {t("planner.applyBtn")}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-medium text-red-800 sm:text-sm"
        >
          {error}
        </div>
      )}

      {/* Confirmation Gate Before Applying Schedule Changes */}
      {confirmOpen && plan && (
        <div
          role="dialog"
          aria-label="Confirm schedule update"
          className="mt-4 rounded-2xl border p-4"
          style={{
            backgroundColor: "var(--accent-soft)",
            borderColor: "var(--accent)",
          }}
        >
          <p className="text-sm font-bold">
            Apply schedule to your tasks?
          </p>
          <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
            This will schedule <strong>{acceptedTaskCount}</strong> accepted task{acceptedTaskCount === 1 ? "" : "s"} into today&apos;s suggested times
            {acceptedPostponeCount > 0
              ? ` and move ${acceptedPostponeCount} deferred task${acceptedPostponeCount === 1 ? "" : "s"} to tomorrow`
              : ""}
            . Rejected items stay untouched, and no tasks, deadlines, or priorities are ever deleted.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={applying}
              onClick={handleConfirmApply}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
            >
              {applying && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              {applying ? "Applying..." : "Confirm & Apply Plan"}
            </button>
            <button
              type="button"
              disabled={applying}
              onClick={() => setConfirmOpen(false)}
              className="inline-flex min-h-[40px] items-center rounded-xl border px-4 text-xs font-semibold"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            >
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}

      {loadingInitial ? (
        <div
          className="mt-4 h-24 animate-pulse rounded-2xl border"
          style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
        />
      ) : !plan ? (
        <div
          className="mt-4 flex flex-col items-start justify-between gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center"
          style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
        >
          <div className="min-w-0">
            <p className="text-sm font-bold">Ready when you are</p>
            <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
              Choose your available window and click <strong>Generate Plan</strong> to prioritize pending &amp; overdue tasks automatically.
            </p>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {/* Progress Bar + Target Summary */}
          <div
            className="rounded-2xl border p-4"
            style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
              <span>
                Planned Progress: {plan.progress.completedPlannedCount}/{plan.progress.acceptedTaskCount} accepted tasks completed ({plan.progress.completionPct}%)
              </span>
              <span style={{ color: "var(--text-secondary)" }}>
                Realistic Target: {plan.recommendations.realisticTargetCount} task{plan.recommendations.realisticTargetCount === 1 ? "" : "s"} · {plan.recommendations.totalEstimatedMinutes}m / {plan.recommendations.availableMinutes}m window
              </span>
            </div>
            <div
              className="mt-2 h-2.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--bg-surface)" }}
            >
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${plan.progress.completionPct}%`, backgroundColor: "var(--accent)" }}
              />
            </div>
          </div>

          {/* AI Recommendations & Conflicts */}
          <div className="grid gap-3 md:grid-cols-2">
            <div
              className="rounded-2xl border p-4"
              style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <h3 className="text-sm font-bold">AI Recommendations</h3>
                <span className="text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
                  {plan.usedExternalAi ? "AI-Enhanced Coaching" : "Smart Scheduling Engine"}
                </span>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                {plan.recommendations.startFirstTitle && (
                  <li>
                    <strong style={{ color: "var(--text-primary)" }}>Start first:</strong>{" "}
                    {plan.recommendations.startFirstTitle}
                  </li>
                )}
                <li>
                  <strong style={{ color: "var(--text-primary)" }}>Urgent &amp; Deadlines:</strong>{" "}
                  {plan.recommendations.urgentSummary}
                </li>
                <li>
                  <strong style={{ color: "var(--text-primary)" }}>Productivity Tip:</strong>{" "}
                  {plan.recommendations.productivityTip}
                </li>
              </ul>
            </div>

            <div
              className="rounded-2xl border p-4"
              style={{
                backgroundColor:
                  plan.conflicts.length > 0 ? "var(--badge-warn-bg)" : "var(--bg-surface-soft)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <h3 className="flex items-center gap-1.5 text-sm font-bold">
                {plan.conflicts.length > 0 ? (
                  <AlertTriangle className="h-4 w-4 text-amber-700" aria-hidden="true" />
                ) : (
                  <CalendarClock className="h-4 w-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
                )}
                {plan.conflicts.length > 0
                  ? `Detected Conflicts (${plan.conflicts.length})`
                  : "Schedule Balance"}
              </h3>
              {plan.conflicts.length > 0 ? (
                <ul className="mt-2 space-y-1.5 text-xs">
                  {plan.conflicts.map((c) => (
                    <li key={c.conflictId} className="rounded-lg bg-white/70 px-2.5 py-1.5">
                      <span className="font-semibold text-amber-900">
                        Overlap ({c.overlapWindow}):
                      </span>{" "}
                      {c.suggestion}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs" style={{ color: "var(--text-secondary)" }}>
                  {plan.recommendations.postponeSummary}
                </p>
              )}
            </div>
          </div>

          {/* Postpone Suggestions with Individual Accept / Reject */}
          {plan.postponeSuggestions.length > 0 && (
            <div
              className="rounded-2xl border p-4"
              style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
            >
              <p className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                Suggested to Postpone ({plan.postponeSuggestions.length})
              </p>
              <div className="mt-2.5 space-y-2">
                {plan.postponeSuggestions.map((p) => (
                  <div
                    key={p.taskId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                    style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{p.title}</p>
                      <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                        Move {p.scheduledDate} &rarr; {p.recommendedDate} · {p.durationSource === "ai_estimated" ? `Est. ~${p.estimatedMinutes}m` : `${p.estimatedMinutes}m`} · {p.reason}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={savingDraft}
                      onClick={() => handleTogglePostpone(p.taskId)}
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold"
                      style={{
                        borderColor: p.accepted ? "var(--accent)" : "var(--border-strong)",
                        backgroundColor: p.accepted ? "var(--accent-soft)" : "transparent",
                        color: p.accepted ? "var(--accent)" : "var(--text-muted)",
                      }}
                    >
                      {p.accepted ? <Check className="h-3 w-3" aria-hidden="true" /> : <X className="h-3 w-3" aria-hidden="true" />}
                      {p.accepted ? "Accepted" : "Keep Today"}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Planned Daily Schedule List */}
          {plan.items.length === 0 ? (
            <div
              className="rounded-2xl border p-6 text-center text-sm"
              style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
            >
              You have no pending tasks to schedule right now. Add a task above and click <strong>Regenerate Plan</strong>.
            </div>
          ) : (
            <div className="space-y-2.5">
              {plan.items.map((item, idx) => {
                const durMeta = formatDurationSourceBadge(item);
                const priMeta = item.priority ? PRIORITY_BADGE[item.priority] || PRIORITY_BADGE.normal : null;
                const isEditing = editingItemId === item.itemId;
                return (
                  <div
                    key={item.itemId}
                    className="flex flex-col gap-2.5 rounded-2xl border p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    style={{
                      backgroundColor: item.accepted ? "var(--bg-surface)" : "var(--bg-surface-soft)",
                      borderColor:
                        item.kind === "break"
                          ? "var(--border-subtle)"
                          : item.urgencyLevel === "overdue"
                            ? "#f5c2c0"
                            : "var(--border-subtle)",
                      opacity: item.accepted ? 1 : 0.65,
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="rounded-lg px-2 py-0.5 text-xs font-bold tabular-nums"
                          style={{
                            backgroundColor:
                              item.kind === "break" ? "#e7f6ee" : "var(--accent-soft)",
                            color: item.kind === "break" ? "#146c43" : "var(--accent)",
                          }}
                        >
                          {formatTimeDisplay(item.plannedStartTime)} &ndash;{" "}
                          {formatTimeDisplay(item.plannedEndTime)}
                        </span>

                        {item.kind === "break" && (
                          <Coffee className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        )}

                        <p
                          className={`text-sm font-bold ${
                            item.isTaskCompleted ? "line-through opacity-65" : ""
                          }`}
                        >
                          {item.title}
                        </p>

                        {item.isTaskCompleted && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                            Done
                          </span>
                        )}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                        {priMeta && (
                          <span
                            className="rounded-full px-2 py-0.5 font-semibold"
                            style={{ backgroundColor: priMeta.bg, color: priMeta.text }}
                          >
                            {priMeta.label}
                          </span>
                        )}

                        {item.urgencyLevel === "overdue" && item.kind === "task" && (
                          <span className="rounded-full bg-red-100 px-2 py-0.5 font-semibold text-red-800">
                            Overdue
                          </span>
                        )}

                        <span
                          title={durMeta.title}
                          className="rounded-full border px-2 py-0.5 font-medium"
                          style={{
                            borderColor: "var(--border-subtle)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          {durMeta.label}
                        </span>

                        <span style={{ color: "var(--text-muted)" }}>{item.reason}</span>
                      </div>

                      {isEditing && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <input
                            type="time"
                            aria-label="Edit start time"
                            value={editStartTime}
                            onChange={(e) => setEditStartTime(e.target.value)}
                            className="min-h-[36px] rounded-lg border px-2 text-xs"
                            style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                          />
                          <span className="text-xs">&ndash;</span>
                          <input
                            type="time"
                            aria-label="Edit end time"
                            value={editEndTime}
                            onChange={(e) => setEditEndTime(e.target.value)}
                            className="min-h-[36px] rounded-lg border px-2 text-xs"
                            style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                          />
                          <button
                            type="button"
                            disabled={savingDraft}
                            onClick={() => handleSaveItemTime(item.itemId)}
                            className="min-h-[36px] rounded-lg px-3 text-xs font-semibold"
                            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingItemId(null)}
                            className="min-h-[36px] rounded-lg border px-3 text-xs font-semibold"
                            style={{ borderColor: "var(--border-subtle)" }}
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Controls: Reorder, Edit time, Accept/Reject */}
                    <div className="flex shrink-0 flex-wrap items-center gap-1">
                      <button
                        type="button"
                        disabled={savingDraft || idx === 0}
                        onClick={() => handleMoveItem(idx, -1)}
                        aria-label={`Move ${item.title} up`}
                        className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border disabled:opacity-40"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={savingDraft || idx === plan.items.length - 1}
                        onClick={() => handleMoveItem(idx, 1)}
                        aria-label={`Move ${item.title} down`}
                        className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border disabled:opacity-40"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingItemId(isEditing ? null : item.itemId);
                          setEditStartTime(item.plannedStartTime);
                          setEditEndTime(item.plannedEndTime);
                        }}
                        aria-label={`Edit time for ${item.title}`}
                        className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={savingDraft}
                        onClick={() => handleToggleAcceptItem(item.itemId)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold"
                        style={{
                          borderColor: item.accepted ? "var(--accent)" : "var(--border-strong)",
                          backgroundColor: item.accepted ? "var(--accent-soft)" : "transparent",
                          color: item.accepted ? "var(--accent)" : "var(--text-muted)",
                        }}
                      >
                        {item.accepted ? <Check className="h-3 w-3" aria-hidden="true" /> : <X className="h-3 w-3" aria-hidden="true" />}
                        {item.accepted ? "Accepted" : "Rejected"}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
