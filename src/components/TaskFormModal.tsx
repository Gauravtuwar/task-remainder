"use client";

import React, { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Paperclip, X } from "lucide-react";
import type {
  DigitalActivityType,
  RecurrenceEditScope,
  RecurrenceFrequency,
  TaskCategoryName,
  TaskDifficulty,
  TaskHistoryRecord,
  TaskPriority,
  TaskRecord,
  TaskVerificationMethod,
} from "@/types/seasona";
import { useSeasona } from "./SeasonaProvider";
import { findOverlappingTasks, getTodayDateString, resolveDeviceTimeZone } from "@/lib/dates";
import { translateCategoryName, translatePriorityLabel } from "@/lib/i18n";

const CATEGORIES: TaskCategoryName[] = [
  "Personal",
  "Study",
  "Work",
  "Health",
  "Family",
  "Shopping",
  "Exercise",
  "Other",
];

const PRIORITIES: Array<{ value: TaskPriority; label: string }> = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "urgent", label: "Urgent" },
];

const REMINDER_PRESETS = [
  { value: "none", label: "No reminder" },
  { value: "0", label: "At task time" },
  { value: "5", label: "5 minutes before" },
  { value: "10", label: "10 minutes before" },
  { value: "15", label: "15 minutes before" },
  { value: "30", label: "30 minutes before" },
  { value: "60", label: "1 hour before" },
  { value: "custom", label: "Custom minutes before" },
];

export function TaskFormModal(props: {
  open: boolean;
  initialTask?: TaskRecord | null;
  defaultDate?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  if (!props.open) return null;
  const formKey = `${props.initialTask?.id || "new"}-${props.defaultDate || ""}`;
  return <TaskFormModalInner key={formKey} {...props} />;
}

function TaskFormModalInner({
  open,
  initialTask,
  defaultDate,
  onClose,
  onSaved,
}: {
  open: boolean;
  initialTask?: TaskRecord | null;
  defaultDate?: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const { user, showToast, language, t } = useSeasona();
  const tz = resolveDeviceTimeZone(user?.profile.timezone);
  const today = defaultDate || getTodayDateString(tz);

  const initOffset = initialTask?.reminderOffsetMinutes;
  const initPreset = initialTask
    ? initOffset === null || initOffset === undefined
      ? "none"
      : [0, 5, 10, 15, 30, 60].includes(initOffset)
        ? String(initOffset)
        : "custom"
    : [0, 5, 10, 15, 30, 60].includes(user?.preferences.defaultReminderMinutes ?? 10)
      ? String(user?.preferences.defaultReminderMinutes ?? 10)
      : "10";

  const [title, setTitle] = useState(initialTask?.title || "");
  const [description, setDescription] = useState(initialTask?.description || "");
  const [notes, setNotes] = useState(initialTask?.notes || "");
  const [scheduledDate, setScheduledDate] = useState(initialTask?.scheduledDate || today);
  const [startTime, setStartTime] = useState(initialTask?.startTime || "");
  const [endTime, setEndTime] = useState(initialTask?.endTime || "");
  const [priority, setPriority] = useState<TaskPriority>(
    initialTask?.priority === "normal" ? "medium" : initialTask?.priority || "medium",
  );
  const [categoryName, setCategoryName] = useState<string>(initialTask?.categoryName || "Personal");
  const [reminderPreset, setReminderPreset] = useState<string>(initPreset);
  const [customMinutes, setCustomMinutes] = useState<number>(
    initOffset && ![0, 5, 10, 15, 30, 60].includes(initOffset) ? initOffset : 20,
  );
  const [repeatFreq, setRepeatFreq] = useState<"none" | RecurrenceFrequency>(
    initialTask?.recurringRule?.frequency || "none",
  );
  const [repeatInterval, setRepeatInterval] = useState<number>(
    initialTask?.recurringRule?.intervalValue || 1,
  );
  const [repeatEndDate, setRepeatEndDate] = useState<string>(
    initialTask?.recurringRule?.endDate || "",
  );
  const [editScope, setEditScope] = useState<RecurrenceEditScope>("this_only");
  const [isBreak, setIsBreak] = useState(Boolean(initialTask?.isBreak));
  const [difficulty, setDifficulty] = useState<TaskDifficulty>(initialTask?.difficulty || "easy");
  const [verificationMethod, setVerificationMethod] = useState<TaskVerificationMethod>(
    initialTask?.verificationMethod || "manual",
  );
  const [activityType, setActivityType] = useState<DigitalActivityType | "">(
    initialTask?.activityType || "",
  );
  const [targetDurationMinutes, setTargetDurationMinutes] = useState<number>(
    initialTask?.targetDurationMinutes || 20,
  );

  const [attachmentName, setAttachmentName] = useState<string | null>(
    initialTask?.attachmentName ?? null,
  );
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(
    initialTask?.attachmentUrl ?? null,
  );
  const [attachmentSize, setAttachmentSize] = useState<number | null>(
    initialTask?.attachmentSize ?? null,
  );
  const [attachmentType, setAttachmentType] = useState<string | null>(
    initialTask?.attachmentType ?? null,
  );
  const [uploading, setUploading] = useState(false);

  const [listening, setListening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingTasks, setPendingTasks] = useState<TaskRecord[]>([]);
  const [history, setHistory] = useState<TaskHistoryRecord[]>([]);

  useEffect(() => {
    let active = true;
    fetch("/api/tasks?filter=pending", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { tasks?: TaskRecord[] } | null) => {
        if (active && d?.tasks) setPendingTasks(d.tasks);
      })
      .catch(() => undefined);

    if (initialTask?.id) {
      fetch(`/api/tasks/${encodeURIComponent(initialTask.id)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { history?: TaskHistoryRecord[] } | null) => {
          if (active && d?.history) setHistory(d.history);
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [initialTask?.id]);

  const timeOverlaps = findOverlappingTasks(
    {
      id: initialTask?.id,
      scheduledDate,
      startTime: startTime || null,
      endTime: endTime || null,
    },
    pendingTasks,
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  const handleVoiceInput = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      showToast("Voice dictation is not supported in this browser.");
      return;
    }

    type RecInstance = {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };

    const rec = new SpeechRec() as RecInstance;
    rec.lang = "en-US";
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript || "";
      if (spoken) setTitle((prev) => (prev ? `${prev} ${spoken}` : spoken));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = (await res.json()) as {
        error?: string;
        attachmentName?: string;
        attachmentUrl?: string;
        attachmentSize?: number;
        attachmentType?: string;
      };
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setAttachmentName(data.attachmentName || file.name);
      setAttachmentUrl(data.attachmentUrl || null);
      setAttachmentSize(data.attachmentSize || file.size);
      setAttachmentType(data.attachmentType || file.type);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not upload attachment.");
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    const reminderOffsetMinutes =
      reminderPreset === "none"
        ? null
        : reminderPreset === "custom"
          ? Math.max(0, Number(customMinutes) || 0)
          : Number(reminderPreset);

    try {
      const payload = {
        title,
        description,
        notes,
        scheduledDate,
        startTime: startTime || null,
        endTime: endTime || null,
        priority,
        categoryName,
        reminderOffsetMinutes,
        isBreak,
        difficulty,
        verificationMethod,
        activityType: activityType || null,
        targetDurationMinutes:
          activityType || verificationMethod === "activity_timer"
            ? targetDurationMinutes
            : null,
        attachmentName,
        attachmentUrl,
        attachmentSize,
        attachmentType,
        ...(initialTask
          ? { editScope }
          : {
              recurrence:
                repeatFreq === "none"
                  ? null
                  : {
                      frequency: repeatFreq,
                      intervalValue: repeatInterval,
                      endDate: repeatEndDate || null,
                    },
            }),
      };

      const res = await fetch(
        initialTask ? `/api/tasks/${encodeURIComponent(initialTask.id)}` : "/api/tasks",
        {
          method: initialTask ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );

      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error || "Could not save task.");
      }

      showToast(initialTask ? "Task updated." : "Task added to your schedule.");
      onSaved();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save task.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="task-modal-heading"
      onClose={onClose}
      className="m-auto w-[min(95vw,600px)] max-h-[92vh] overflow-y-auto rounded-2xl border p-0 shadow-2xl"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
        color: "var(--text-primary)",
      }}
    >
      <form onSubmit={handleSubmit} className="p-6">
        <div className="flex items-center justify-between gap-3 border-b pb-4" style={{ borderColor: "var(--border-subtle)" }}>
          <h1 id="task-modal-heading" className="text-xl font-bold">
            {initialTask ? t("tasks.modalEditTitle") : t("tasks.modalCreateTitle")}
          </h1>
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
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor="task-title" className="text-sm font-semibold">
                {t("tasks.fieldTitle")} <span aria-hidden="true">*</span>
              </label>
              <button
                type="button"
                onClick={handleVoiceInput}
                aria-label="Dictate task title by voice"
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold"
                style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
              >
                {listening ? <MicOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Mic className="h-3.5 w-3.5" aria-hidden="true" />}
                {listening ? t("voice.listening") : t("voice.title")}
              </button>
            </div>
            <input
              id="task-title"
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("tasks.fieldTitlePlaceholder")}
              className="min-h-[46px] w-full rounded-xl border px-3.5 py-2.5 text-sm"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="task-date" className="mb-1 block text-sm font-semibold">
                {t("tasks.fieldDate")} <span aria-hidden="true">*</span>
              </label>
              <input
                id="task-date"
                type="date"
                required
                value={scheduledDate}
                onChange={(e) => setScheduledDate(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </div>
            <div>
              <label htmlFor="task-start" className="mb-1 block text-sm font-semibold">
                {t("tasks.fieldStartTime")}
              </label>
              <input
                id="task-start"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </div>
            <div>
              <label htmlFor="task-end" className="mb-1 block text-sm font-semibold">
                {t("tasks.fieldEndTime")}
              </label>
              <input
                id="task-end"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="task-category" className="mb-1 block text-sm font-semibold">
                {t("tasks.fieldCategory")}
              </label>
              <select
                id="task-category"
                value={categoryName}
                onChange={(e) => setCategoryName(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {translateCategoryName(language, c)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="task-priority" className="mb-1 block text-sm font-semibold">
                {t("tasks.fieldPriority")}
              </label>
              <select
                id="task-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                {PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {translatePriorityLabel(language, p.value)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="task-difficulty" className="mb-1 block text-sm font-semibold">
                {t("tasks.fieldDifficulty")}
              </label>
              <select
                id="task-difficulty"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as TaskDifficulty)}
                className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <option value="easy">{t("tasks.diffEasy")}</option>
                <option value="medium">{t("tasks.diffMedium")}</option>
                <option value="hard">{t("tasks.diffHard")}</option>
              </select>
            </div>
            <div>
              <label htmlFor="task-verification" className="mb-1 block text-sm font-semibold">
                Completion verification
              </label>
              <select
                id="task-verification"
                value={verificationMethod}
                onChange={(e) => setVerificationMethod(e.target.value as TaskVerificationMethod)}
                className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <option value="manual">Manual confirmation</option>
                <option value="activity_timer">Digital activity timer</option>
                <option value="attachment">File attachment proof</option>
                <option value="note">Completion reflection note</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="task-activity-type" className="mb-1 block text-sm font-semibold">
                Digital activity (optional)
              </label>
              <select
                id="task-activity-type"
                value={activityType}
                onChange={(e) => {
                  const val = e.target.value as DigitalActivityType | "";
                  setActivityType(val);
                  if (val && verificationMethod === "manual") {
                    setVerificationMethod("activity_timer");
                  }
                }}
                className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <option value="">None (Standard task)</option>
                <option value="assignment">Completing Assignment</option>
                <option value="document">Creating / Submitting Document</option>
                <option value="lecture">Watching Educational Lecture</option>
                <option value="course">Watching Online Course</option>
                <option value="study_research">Studying &amp; Researching</option>
                <option value="coding">Coding &amp; Programming</option>
                <option value="project_presentation">Project &amp; Presentation</option>
                <option value="entertainment">Movie / Entertainment</option>
              </select>
            </div>
            {(activityType || verificationMethod === "activity_timer") && (
              <div>
                <label htmlFor="task-duration-min" className="mb-1 block text-sm font-semibold">
                  Target timer (minutes)
                </label>
                <input
                  id="task-duration-min"
                  type="number"
                  min={1}
                  max={300}
                  value={targetDurationMinutes}
                  onChange={(e) => setTargetDurationMinutes(Math.max(1, Number(e.target.value)))}
                  className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                />
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="task-reminder" className="mb-1 block text-sm font-semibold">
                Smart reminder
              </label>
              <select
                id="task-reminder"
                value={reminderPreset}
                onChange={(e) => setReminderPreset(e.target.value)}
                className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                {REMINDER_PRESETS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
              {reminderPreset === "custom" && (
                <div className="mt-2">
                  <label htmlFor="custom-rem-min" className="text-xs font-medium">
                    Minutes before task
                  </label>
                  <input
                    id="custom-rem-min"
                    type="number"
                    min={0}
                    max={10080}
                    value={customMinutes}
                    onChange={(e) => setCustomMinutes(Number(e.target.value))}
                    className="mt-1 min-h-[40px] w-full rounded-xl border px-3 py-1.5 text-sm"
                    style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                  />
                </div>
              )}
            </div>

            {!initialTask ? (
              <div>
                <label htmlFor="task-repeat" className="mb-1 block text-sm font-semibold">
                  Repeat schedule
                </label>
                <select
                  id="task-repeat"
                  value={repeatFreq}
                  onChange={(e) =>
                    setRepeatFreq(e.target.value as "none" | RecurrenceFrequency)
                  }
                  className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                >
                  <option value="none">Does not repeat</option>
                  <option value="daily">Every day</option>
                  <option value="weekdays">Every weekday (Mon–Fri)</option>
                  <option value="weekends">Every weekend (Sat–Sun)</option>
                  <option value="weekly">Every week</option>
                  <option value="monthly">Every month</option>
                  <option value="yearly">Every year</option>
                  <option value="custom">Custom interval (days)</option>
                </select>
              </div>
            ) : initialTask.recurringRuleId ? (
              <div>
                <label htmlFor="edit-scope" className="mb-1 block text-sm font-semibold">
                  Recurring edit scope
                </label>
                <select
                  id="edit-scope"
                  value={editScope}
                  onChange={(e) => setEditScope(e.target.value as RecurrenceEditScope)}
                  className="min-h-[44px] w-full rounded-xl border px-3 py-2 text-sm"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                >
                  <option value="this_only">Only this occurrence</option>
                  <option value="this_and_future">This and future occurrences</option>
                  <option value="entire_series">Entire recurring series</option>
                </select>
              </div>
            ) : null}
          </div>

          {!initialTask && repeatFreq !== "none" && (
            <div
              className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2"
              style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
            >
              <div>
                <label htmlFor="repeat-interval" className="mb-1 block text-xs font-semibold">
                  Repeat every (interval)
                </label>
                <input
                  id="repeat-interval"
                  type="number"
                  min={1}
                  max={90}
                  value={repeatInterval}
                  onChange={(e) => setRepeatInterval(Math.max(1, Number(e.target.value)))}
                  className="min-h-[40px] w-full rounded-lg border px-3 py-1.5 text-sm"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                />
              </div>
              <div>
                <label htmlFor="repeat-end" className="mb-1 block text-xs font-semibold">
                  End date (optional)
                </label>
                <input
                  id="repeat-end"
                  type="date"
                  value={repeatEndDate}
                  onChange={(e) => setRepeatEndDate(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border px-3 py-1.5 text-sm"
                  style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="task-desc" className="mb-1 block text-sm font-semibold">
              Description
            </label>
            <textarea
              id="task-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Helpful details or checklist steps..."
              className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            />
          </div>

          <div>
            <label htmlFor="task-notes" className="mb-1 block text-sm font-semibold">
              Personal notes
            </label>
            <textarea
              id="task-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Extra context, phone numbers, or reminders..."
              className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
              style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={isBreak}
                onChange={(e) => setIsBreak(e.target.checked)}
                className="h-4 w-4 rounded"
                style={{ accentColor: "var(--accent)" }}
              />
              Mark as Break / Rest reminder
            </label>

            <div>
              <label
                htmlFor="task-attachment"
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                {uploading ? "Uploading..." : attachmentName ? attachmentName : "Attach file (max 5MB)"}
              </label>
              <input
                id="task-attachment"
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.md"
                onChange={handleFileUpload}
                className="visually-hidden"
              />
            </div>
          </div>
        </div>

        {timeOverlaps.length > 0 && (
          <div
            role="status"
            className="mt-4 rounded-xl border px-3.5 py-2.5 text-xs font-medium"
            style={{
              backgroundColor: "var(--badge-warn-bg)",
              color: "var(--badge-warn-text)",
              borderColor: "var(--border-subtle)",
            }}
          >
            Schedule conflict notice: overlaps with{" "}
            <strong>
              {timeOverlaps.map((o) => `${o.title} (${o.startTime})`).join(", ")}
            </strong>
            . You can still save if this overlap is intentional.
          </div>
        )}

        {history.length > 0 && (
          <details className="mt-4 rounded-xl border px-3.5 py-2 text-xs" style={{ borderColor: "var(--border-subtle)" }}>
            <summary className="cursor-pointer font-semibold">
              Task history ({history.length})
            </summary>
            <ul className="mt-2 space-y-1" style={{ color: "var(--text-secondary)" }}>
              {history.slice(0, 8).map((h) => (
                <li key={h.id}>
                  <strong className="capitalize">{h.action}</strong> — {h.details || h.newDate}{" "}
                  <span style={{ color: "var(--text-muted)" }}>
                    ({new Date(h.createdAt).toLocaleString()})
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">
            {error}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-3 border-t pt-4" style={{ borderColor: "var(--border-subtle)" }}>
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
            disabled={saving || uploading}
            className="min-h-[44px] rounded-xl px-5 py-2 text-sm font-semibold disabled:opacity-60"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            {saving ? t("common.saving") : initialTask ? t("tasks.saveChangesBtn") : t("tasks.createBtn")}
          </button>
        </div>
      </form>
    </dialog>
  );
}
