"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, CalendarClock, Check, CheckCheck, Clock, SkipForward } from "lucide-react";
import { useSeasona } from "./SeasonaProvider";
import { formatLocalizedNumber } from "@/lib/i18n";
import { RescheduleModal } from "./RescheduleModal";
import type { TaskRecord } from "@/types/seasona";

export function NotificationBellPanel({ onTaskMutated }: { onTaskMutated?: () => void }) {
  const {
    notifications,
    unreadCount,
    bellRinging,
    refreshNotifications,
    markNotificationReadLocal,
    markAllReadLocal,
    showToast,
    language,
    t,
  } = useSeasona();
  const [open, setOpen] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState<{
    task: Pick<TaskRecord, "id" | "title" | "scheduledDate" | "startTime" | "endTime">;
    notificationId?: string;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const busyActionRef = useRef(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("keydown", onKeyDown);
      document.addEventListener("mousedown", onClickOutside);
    }
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onClickOutside);
    };
  }, [open]);

  const handleAction = async (
    taskId: string,
    notificationId: string,
    action: "complete" | "snooze_5" | "snooze_15" | "snooze_30" | "tomorrow" | "skip",
  ) => {
    if (busyActionRef.current) return;
    busyActionRef.current = true;
    try {
      const res = await fetch(
        `/api/tasks/${encodeURIComponent(taskId)}/action?notificationId=${encodeURIComponent(notificationId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        },
      );
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) {
        const label =
          action === "complete"
            ? t("common.completed")
            : action === "tomorrow"
              ? t("tasks.movedTomorrowToast")
              : action === "skip"
                ? t("tasks.skippedToast")
                : t("tasks.snoozedToast");
        showToast(label);
        await refreshNotifications();
        onTaskMutated?.();
      } else if (d.error) {
        showToast(d.error);
      }
    } finally {
      busyActionRef.current = false;
    }
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label={t("notifications.unreadCount", {
          count: formatLocalizedNumber(language, unreadCount),
        })}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-colors hover:opacity-90 sm:min-h-[44px] sm:min-w-[44px]"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
          color: "var(--text-primary)",
        }}
      >
        <Bell className={`h-4 w-4 sm:h-5 sm:w-5 ${bellRinging ? "bell-ringing" : ""}`} aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            className="absolute -top-1.5 -right-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[11px] font-bold"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-contrast)",
            }}
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="region"
          aria-label={t("notifications.panelAria")}
          className="fixed inset-x-3 top-16 z-50 overflow-hidden rounded-2xl border shadow-xl sm:inset-x-auto sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-[390px]"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
            boxShadow: "var(--shadow-elevated)",
          }}
        >
          <div
            className="flex items-center justify-between border-b px-4 py-3"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div>
              <h2 className="text-sm font-bold">{t("notifications.panelTitle")}</h2>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                {t("notifications.unreadCount", {
                  count: formatLocalizedNumber(language, unreadCount),
                })}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllReadLocal}
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    color: "var(--accent)",
                  }}
                >
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("notifications.markAllRead")}
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[420px] overflow-y-auto divide-y" style={{ borderColor: "var(--border-subtle)" }}>
            {notifications.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <p className="text-sm font-medium">{t("common.allCaughtUp")}</p>
                <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
                  {t("notifications.noNotificationsDesc")}
                </p>
              </div>
            ) : (
              notifications.slice(0, 12).map((n) => (
                <div
                  key={n.id}
                  className="px-4 py-3 transition-colors"
                  style={{
                    backgroundColor: n.isRead ? "transparent" : "var(--bg-surface-soft)",
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold leading-snug">{n.title}</p>
                      <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                        {n.body}
                      </p>
                    </div>
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => markNotificationReadLocal(n.id)}
                        className="shrink-0 rounded-md px-2 py-1 text-[11px] font-medium underline"
                        style={{ color: "var(--accent)" }}
                      >
                        {t("notifications.readShort")}
                      </button>
                    )}
                  </div>

                  {n.task && n.task.status === "pending" && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleAction(n.task!.id, n.id, "complete")}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold"
                        style={{
                          backgroundColor: "var(--accent)",
                          color: "var(--accent-contrast)",
                        }}
                      >
                        <Check className="h-3 w-3" aria-hidden="true" />
                        {t("notifications.completeNow")}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAction(n.task!.id, n.id, "snooze_15")}
                        className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        15m
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAction(n.task!.id, n.id, "snooze_30")}
                        className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        30m
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAction(n.task!.id, n.id, "tomorrow")}
                        className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        {t("common.tomorrow")}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setRescheduleTarget({
                            task: {
                              id: n.task!.id,
                              title: n.task!.title,
                              scheduledDate: n.task!.scheduledDate,
                              startTime: n.task!.startTime,
                              endTime: null,
                            },
                            notificationId: n.id,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium"
                        style={{ borderColor: "var(--border-subtle)" }}
                      >
                        <CalendarClock className="h-3 w-3" aria-hidden="true" />
                        {t("tasks.reschedule")}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAction(n.task!.id, n.id, "skip")}
                        className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium"
                        style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
                      >
                        <SkipForward className="h-3 w-3" aria-hidden="true" />
                        {t("tasks.skip")}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div
            className="border-t px-4 py-2.5 text-center"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <Link
              href="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-semibold hover:underline"
              style={{ color: "var(--accent)" }}
            >
              {t("notifications.viewFullHistory")}
            </Link>
          </div>
        </div>
      )}

      {rescheduleTarget && (
        <RescheduleModal
          open={Boolean(rescheduleTarget)}
          task={rescheduleTarget.task}
          notificationId={rescheduleTarget.notificationId}
          onClose={() => setRescheduleTarget(null)}
          onSaved={() => {
            setRescheduleTarget(null);
            refreshNotifications();
            onTaskMutated?.();
          }}
        />
      )}
    </div>
  );
}
