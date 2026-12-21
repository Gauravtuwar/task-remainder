"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock, Laptop, Pause, Play, ShieldAlert, X } from "lucide-react";
import type { DigitalActivitySessionRecord, DigitalActivityType } from "@/types/seasona";
import { formatLocalizedNumber } from "@/lib/i18n";
import { useSeasona } from "./SeasonaProvider";

export const ACTIVITY_OPTIONS: Array<{ value: DigitalActivityType; label: string }> = [
  { value: "assignment", label: "Completing Assignment" },
  { value: "document", label: "Creating / Submitting Document" },
  { value: "lecture", label: "Watching Educational Lecture" },
  { value: "course", label: "Watching Online Course" },
  { value: "study_research", label: "Studying & Researching" },
  { value: "coding", label: "Coding & Programming" },
  { value: "project_presentation", label: "Project & Presentation" },
  { value: "entertainment", label: "Movie / Entertainment" },
];

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function DigitalActivityPanel({
  open,
  initialTask,
  onClose,
  onCompleted,
}: {
  open: boolean;
  initialTask?: {
    id: string;
    title: string;
    activityType?: DigitalActivityType | null;
    targetDurationMinutes?: number | null;
  } | null;
  onClose: () => void;
  onCompleted?: () => void;
}) {
  if (!open) return null;
  return (
    <DigitalActivityPanelInner
      key={initialTask?.id || "standalone"}
      initialTask={initialTask}
      onClose={onClose}
      onCompleted={onCompleted}
    />
  );
}

function DigitalActivityPanelInner({
  initialTask,
  onClose,
  onCompleted,
}: {
  initialTask?: {
    id: string;
    title: string;
    activityType?: DigitalActivityType | null;
    targetDurationMinutes?: number | null;
  } | null;
  onClose: () => void;
  onCompleted?: () => void;
}) {
  const { showToast, language, t } = useSeasona();
  const initialTaskId = initialTask?.id;
  const [sessions, setSessions] = useState<DigitalActivitySessionRecord[]>([]);
  const [activeSession, setActiveSession] = useState<DigitalActivitySessionRecord | null>(null);
  const [activityType, setActivityType] = useState<DigitalActivityType>(
    initialTask?.activityType || "coding",
  );
  const [title, setTitle] = useState(initialTask?.title || "");
  const [sourceAppLabel, setSourceAppLabel] = useState("");
  const [targetMinutes, setTargetMinutes] = useState(
    initialTask?.targetDurationMinutes || 15,
  );
  const [verificationMode, setVerificationMode] = useState<"timer" | "confirmation">("timer");
  const [localSeconds, setLocalSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [tabHiddenWarning, setTabHiddenWarning] = useState(false);
  const pendingDeltaRef = useRef(0);

  const loadSessions = useCallback(async () => {
    const res = await fetch("/api/activities", { cache: "no-store" });
    if (res.ok) {
      const d = (await res.json()) as { sessions: DigitalActivitySessionRecord[] };
      setSessions(d.sessions || []);
      const running = (d.sessions || []).find(
        (s) =>
          s.status !== "completed" &&
          (initialTaskId ? s.taskId === initialTaskId : true),
      );
      if (running) {
        setActiveSession(running);
        setLocalSeconds(running.elapsedSeconds);
      }
    }
  }, [initialTaskId]);

  useEffect(() => {
    let active = true;
    fetch("/api/activities", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((d: { sessions: DigitalActivitySessionRecord[] } | null) => {
        if (!active || !d) return;
        setSessions(d.sessions || []);
        const running = (d.sessions || []).find(
          (s) =>
            s.status !== "completed" &&
            (initialTaskId ? s.taskId === initialTaskId : true),
        );
        if (running) {
          setActiveSession(running);
          setLocalSeconds(running.elapsedSeconds);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [initialTaskId]);

  // Active-window timer + periodic anti-idle heartbeat
  useEffect(() => {
    if (!activeSession || activeSession.status !== "running") return;

    const tick = window.setInterval(() => {
      if (document.visibilityState !== "visible") {
        setTabHiddenWarning(true);
        return;
      }
      setTabHiddenWarning(false);
      setLocalSeconds((s) => s + 1);
      pendingDeltaRef.current += 1;
    }, 1000);

    const beat = window.setInterval(async () => {
      if (pendingDeltaRef.current <= 0) return;
      const delta = Math.min(90, pendingDeltaRef.current);
      pendingDeltaRef.current = 0;
      const res = await fetch(`/api/activities/${encodeURIComponent(activeSession.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "heartbeat",
          elapsedDeltaSeconds: delta,
          windowFocused: document.visibilityState === "visible",
        }),
      });
      if (res.ok) {
        const d = (await res.json()) as { session: DigitalActivitySessionRecord };
        setActiveSession(d.session);
      }
    }, 15_000);

    return () => {
      window.clearInterval(tick);
      window.clearInterval(beat);
    };
  }, [activeSession]);

  const startSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          taskId: initialTask?.id || null,
          activityType,
          title: title.trim(),
          sourceAppLabel: sourceAppLabel.trim(),
          targetMinutes,
          verificationMode,
        }),
      });
      if (res.ok) {
        const d = (await res.json()) as { session: DigitalActivitySessionRecord };
        setActiveSession(d.session);
        setLocalSeconds(0);
        pendingDeltaRef.current = 0;
        showToast(t("activity.startedToast"));
        void loadSessions();
      } else {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        showToast(d.error || t("activity.startErrorToast"));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSessionAction = async (
    action: "pause" | "resume" | "complete",
    confirmCompletion = false,
  ) => {
    if (!activeSession) return;
    setBusy(true);
    try {
      // Flush any unsent focused seconds before pausing/completing
      if (pendingDeltaRef.current > 0) {
        const delta = Math.min(90, pendingDeltaRef.current);
        pendingDeltaRef.current = 0;
        await fetch(`/api/activities/${encodeURIComponent(activeSession.id)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "heartbeat",
            elapsedDeltaSeconds: delta,
            windowFocused: document.visibilityState === "visible",
          }),
        });
      }

      const res = await fetch(`/api/activities/${encodeURIComponent(activeSession.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, confirmCompletion }),
      });
      const d = (await res.json()) as {
        session?: DigitalActivitySessionRecord;
        gemsAwarded?: number;
        error?: string;
      };
      if (!res.ok) {
        showToast(d.error || t("activity.updateErrorToast"));
        return;
      }
      if (action === "complete") {
        showToast(
          d.gemsAwarded && d.gemsAwarded > 0
            ? t("activity.completedGemsToast", { count: formatLocalizedNumber(language, d.gemsAwarded) })
            : t("activity.completedToast"),
        );
        setActiveSession(null);
        await loadSessions();
        onCompleted?.();
      } else if (d.session) {
        setActiveSession(d.session);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="activity-panel-title"
    >
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border p-6 shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
          color: "var(--text-primary)",
        }}
      >
        <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: "var(--border-subtle)" }}>
          <div className="flex items-center gap-2">
            <Laptop className="h-5 w-5" style={{ color: "var(--accent)" }} aria-hidden="true" />
            <h2 id="activity-panel-title" className="text-lg font-bold">
              {t("activity.title")}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("activity.closeAria")}
            className="rounded-lg p-1.5"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-3 text-xs" style={{ color: "var(--text-secondary)" }}>
          {t("activity.desc")}
        </p>

        {activeSession ? (
          <div
            className="mt-4 rounded-2xl border p-4"
            style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--accent)" }}>
                  {t(`activity.opt_${activeSession.activityType}`)}
                </p>
                <p className="text-base font-bold">{activeSession.title}</p>
                {activeSession.sourceAppLabel && (
                  <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {t("activity.appLabel", { app: activeSession.sourceAppLabel })}
                  </p>
                )}
              </div>
              <div className="text-right">
                <p className="text-2xl font-extrabold tabular-nums" style={{ fontFamily: "var(--font-mono)" }}>
                  {formatDuration(localSeconds)}
                </p>
                <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                  {t("activity.goalMins", { mins: formatLocalizedNumber(language, activeSession.targetMinutes) })}
                </p>
              </div>
            </div>

            {tabHiddenWarning && (
              <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                {t("activity.tabHiddenWarning")}
              </p>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              {activeSession.status === "running" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSessionAction("pause")}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                >
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("activity.pause")}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSessionAction("resume")}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("activity.resume")}
                </button>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handleSessionAction(
                    "complete",
                    localSeconds < activeSession.targetMinutes * 60,
                  )
                }
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-4 text-xs font-bold"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {localSeconds >= activeSession.targetMinutes * 60
                  ? t("activity.completeClaim")
                  : t("activity.confirmDone")}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={startSession} className="mt-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="act-type" className="mb-1 block text-xs font-semibold">
                  {t("activity.typeLabel")}
                </label>
                <select
                  id="act-type"
                  value={activityType}
                  onChange={(e) => setActivityType(e.target.value as DigitalActivityType)}
                  className="min-h-[42px] w-full rounded-xl border px-3 text-sm"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                >
                  {ACTIVITY_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {t(`activity.opt_${o.value}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="act-mins" className="mb-1 block text-xs font-semibold">
                  {t("activity.targetDuration")}
                </label>
                <input
                  id="act-mins"
                  type="number"
                  min={1}
                  max={300}
                  value={targetMinutes}
                  onChange={(e) => setTargetMinutes(Math.max(1, Number(e.target.value)))}
                  className="min-h-[42px] w-full rounded-xl border px-3 text-sm"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                />
              </div>
            </div>

            <div>
              <label htmlFor="act-title" className="mb-1 block text-xs font-semibold">
                {t("activity.workingOn")}
              </label>
              <input
                id="act-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("activity.workingOnPlaceholder")}
                className="min-h-[42px] w-full rounded-xl border px-3 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="act-app" className="mb-1 block text-xs font-semibold">
                  {t("activity.appOptional")}
                </label>
                <input
                  id="act-app"
                  type="text"
                  value={sourceAppLabel}
                  onChange={(e) => setSourceAppLabel(e.target.value)}
                  placeholder={t("activity.appOptionalPlaceholder")}
                  className="min-h-[42px] w-full rounded-xl border px-3 text-sm"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                />
              </div>
              <div>
                <label htmlFor="act-mode" className="mb-1 block text-xs font-semibold">
                  {t("activity.verifMethod")}
                </label>
                <select
                  id="act-mode"
                  value={verificationMode}
                  onChange={(e) => setVerificationMode(e.target.value as "timer" | "confirmation")}
                  className="min-h-[42px] w-full rounded-xl border px-3 text-sm"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                >
                  <option value="timer">{t("activity.verifTimer")}</option>
                  <option value="confirmation">{t("activity.verifManual")}</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy || !title.trim()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 text-sm font-semibold"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              {t("activity.startBtn")}
            </button>
          </form>
        )}

        {sessions.length > 0 && (
          <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--border-subtle)" }}>
            <h3 className="text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
              {t("activity.historyTitle")}
            </h3>
            <ul className="mt-2.5 max-h-48 space-y-2 overflow-y-auto text-xs">
              {sessions.slice(0, 10).map((s) => (
                <li
                  key={s.id}
                  className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
                  style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{s.title}</p>
                    <p style={{ color: "var(--text-muted)" }}>
                      {t(`activity.opt_${s.activityType}`)} ·{" "}
                      {t("activity.minsTracked", { mins: formatLocalizedNumber(language, Math.floor(s.elapsedSeconds / 60)) })}
                    </p>
                  </div>
                  <span className="shrink-0 font-bold" style={{ color: "var(--accent)" }}>
                    {s.status === "completed"
                      ? t("tasks.gemsRewardPlural", { count: formatLocalizedNumber(language, s.gemsAwarded) })
                      : s.status}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
