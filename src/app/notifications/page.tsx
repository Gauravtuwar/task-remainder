"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlarmClock, Bell, CalendarClock, Check, CheckCheck, Clock, SkipForward } from "lucide-react";
import type { TaskRecord } from "@/types/seasona";
import { AppShell } from "@/components/AppShell";
import { RescheduleModal } from "@/components/RescheduleModal";
import { useSeasona } from "@/components/SeasonaProvider";
import { formatLocalizedDate, formatLocalizedNumber } from "@/lib/i18n";

interface UpcomingReminderItem {
  id: string;
  taskId: string;
  triggerAt: string;
  offsetMinutes: number;
  status: string;
  taskTitle: string;
  scheduledDate: string;
  startTime: string | null;
  categoryName: string;
}

export default function NotificationsPage() {
  const router = useRouter();
  const {
    notifications,
    unreadCount,
    refreshNotifications,
    markNotificationReadLocal,
    markAllReadLocal,
    showToast,
    language,
    locale,
    t,
  } = useSeasona();

  const [upcoming, setUpcoming] = useState<UpcomingReminderItem[]>([]);
  const [missed, setMissed] = useState<TaskRecord[]>([]);
  const [permState, setPermState] = useState<string>("default");
  const [rescheduleTarget, setRescheduleTarget] = useState<{
    task: Pick<TaskRecord, "id" | "title" | "scheduledDate" | "startTime" | "endTime">;
    notificationId?: string;
  } | null>(null);

  const loadFull = useCallback(async () => {
    const res = await fetch("/api/notifications", { cache: "no-store" });
    if (res.status === 401) {
      router.push("/login");
      return;
    }
    if (res.ok) {
      const d = (await res.json()) as {
        upcomingReminders: UpcomingReminderItem[];
        missedTasks: TaskRecord[];
      };
      setUpcoming(d.upcomingReminders || []);
      setMissed(d.missedTasks || []);
    }
  }, [router]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (typeof Notification !== "undefined") {
        setPermState(Notification.permission);
      }
      void loadFull();
      void refreshNotifications();
    }, 0);
    return () => clearTimeout(t);
  }, [loadFull, refreshNotifications]);

  const requestDesktopPermission = async () => {
    if (typeof Notification === "undefined") {
      showToast(t("notifications.desktopUnsupported"));
      return;
    }
    const perm = await Notification.requestPermission();
    setPermState(perm);
    if (perm === "granted") {
      showToast(t("notifications.desktopEnabledToast"));
    } else {
      showToast(t("notifications.permissionNotGranted"));
    }
  };

  const [actionBusy, setActionBusy] = useState(false);
  const [visibleNotifCount, setVisibleNotifCount] = useState(30);

  const handleTaskAction = async (
    taskId: string,
    action: "complete" | "snooze_5" | "snooze_15" | "snooze_30" | "tomorrow" | "skip",
    notificationId?: string,
  ) => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const q = notificationId ? `?notificationId=${encodeURIComponent(notificationId)}` : "";
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/action${q}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (res.ok) {
        showToast(t("notifications.updatedReminderToast"));
        await refreshNotifications();
        await loadFull();
      } else {
        showToast(d.error || t("notifications.updateErrorToast"));
      }
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <AppShell onTaskMutated={loadFull}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold sm:text-3xl">
              <Bell className="h-7 w-7" style={{ color: "var(--accent)" }} aria-hidden="true" />
              {t("notifications.pageTitle")}
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              {t("notifications.pageSubtitle")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/alarms"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-strong)" }}
            >
              <AlarmClock className="h-4 w-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
              {t("notifications.openAlarms")}
            </Link>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllReadLocal}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                <CheckCheck className="h-4 w-4" aria-hidden="true" />
                {t("notifications.markAllRead")} ({unreadCount})
              </button>
            )}
          </div>
        </div>

        {/* Permission & Platform Transparency Banner */}
        <section
          className="rounded-2xl border p-5"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold">{t("notifications.upcomingReminders")}</h2>
              <p className="mt-1 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                {permState === "granted" ? t("notifications.desktopEnabled") : permState}
              </p>
            </div>
            {permState === "default" && (
              <button
                type="button"
                onClick={requestDesktopPermission}
                className="min-h-[44px] rounded-xl px-4 py-2 text-xs font-semibold"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                {t("notifications.enableDesktop")}
              </button>
            )}
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Notification History */}
          <section className="space-y-3 lg:col-span-7">
            <h2 className="text-lg font-bold">{t("notifications.recentHistory")}</h2>
            {notifications.length === 0 ? (
              <div
                className="rounded-2xl border p-8 text-center"
                style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
              >
                <p className="text-sm font-semibold">{t("common.allCaughtUp")}</p>
                <p className="mt-1 text-xs" style={{ color: "var(--text-muted)" }}>
                  {t("notifications.noNotificationsDesc")}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {notifications.slice(0, visibleNotifCount).map((n) => (
                  <article
                    key={n.id}
                    className="rounded-2xl border p-4"
                    style={{
                      backgroundColor: n.isRead ? "var(--bg-surface)" : "var(--bg-surface-soft)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold">{n.title}</p>
                        <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                          {n.body}
                        </p>
                        <p className="mt-1 text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {new Date(n.createdAt).toLocaleString(locale)}
                        </p>
                      </div>
                      {!n.isRead && (
                        <button
                          type="button"
                          onClick={() => markNotificationReadLocal(n.id)}
                          className="rounded-lg px-2.5 py-1 text-xs font-semibold underline"
                          style={{ color: "var(--accent)" }}
                        >
                          {t("notifications.markRead")}
                        </button>
                      )}
                    </div>

                    {n.task && n.task.status === "pending" && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleTaskAction(n.task!.id, "complete", n.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold"
                          style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          {t("notifications.completeNow")}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTaskAction(n.task!.id, "snooze_5", n.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium"
                          style={{ borderColor: "var(--border-subtle)" }}
                        >
                          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                          5m
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTaskAction(n.task!.id, "snooze_15", n.id)}
                          className="min-h-[36px] rounded-xl border px-2.5 py-1.5 text-xs font-medium"
                          style={{ borderColor: "var(--border-subtle)" }}
                        >
                          15m
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTaskAction(n.task!.id, "snooze_30", n.id)}
                          className="min-h-[36px] rounded-xl border px-2.5 py-1.5 text-xs font-medium"
                          style={{ borderColor: "var(--border-subtle)" }}
                        >
                          30m
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTaskAction(n.task!.id, "tomorrow", n.id)}
                          className="min-h-[36px] rounded-xl border px-2.5 py-1.5 text-xs font-medium"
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
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium"
                          style={{ borderColor: "var(--border-subtle)" }}
                        >
                          <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                          {t("tasks.reschedule")}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTaskAction(n.task!.id, "skip", n.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium"
                          style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
                        >
                          <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                          {t("tasks.skip")}
                        </button>
                      </div>
                    )}
                  </article>
                ))}
                {notifications.length > visibleNotifCount && (
                  <div className="pt-1 text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleNotifCount((c) => c + 30)}
                      className="inline-flex min-h-[40px] items-center rounded-xl border px-4 text-xs font-semibold"
                      style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                    >
                      {t("common.showMore", { count: notifications.length - visibleNotifCount })}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Upcoming Scheduled Reminders & Missed Tasks */}
          <aside className="space-y-5 lg:col-span-5">
            <div
              className="rounded-2xl border p-5"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <h2 className="text-base font-bold">{t("notifications.upcomingReminders")}</h2>
              {upcoming.length === 0 ? (
                <p className="mt-3 text-xs" style={{ color: "var(--text-muted)" }}>
                  {t("notifications.noNotificationsDesc")}
                </p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {upcoming.map((r) => (
                    <li
                      key={r.id}
                      className="rounded-xl border p-3 text-xs"
                      style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
                    >
                      <p className="font-bold">{r.taskTitle}</p>
                      <p className="mt-0.5" style={{ color: "var(--text-secondary)" }}>
                        {formatLocalizedDate(language, r.triggerAt, { dateStyle: "short", timeStyle: "short" })} ({r.status})
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div
              className="rounded-2xl border p-5"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <h2 className="text-base font-bold">
                {t("notifications.missedTasks")} ({formatLocalizedNumber(language, missed.length)})
              </h2>
              {missed.length === 0 ? (
                <p className="mt-3 text-xs" style={{ color: "var(--text-muted)" }}>
                  {t("common.allCaughtUp")}
                </p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {missed.map((m) => (
                    <li
                      key={m.id}
                      className="rounded-xl border p-3 text-xs"
                      style={{ borderColor: "#f5c2c0", backgroundColor: "#fff8f6" }}
                    >
                      <p className="font-bold text-red-900">{m.title}</p>
                      <p className="mt-0.5 text-red-700">
                        {t("notifications.wasScheduled", {
                          date: `${formatLocalizedDate(language, m.scheduledDate, { dateStyle: "medium" })} ${m.startTime || ""}`.trim(),
                        })}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => handleTaskAction(m.id, "complete")}
                          className="rounded-lg bg-red-700 px-2.5 py-1 font-semibold text-white disabled:opacity-60"
                        >
                          {t("notifications.completeNow")}
                        </button>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => handleTaskAction(m.id, "tomorrow")}
                          className="rounded-lg border border-red-300 bg-white px-2.5 py-1 font-semibold text-red-900 disabled:opacity-60"
                        >
                          {t("common.tomorrow")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setRescheduleTarget({ task: m })}
                          className="rounded-lg border border-red-300 bg-white px-2.5 py-1 font-semibold text-red-900"
                        >
                          {t("tasks.reschedule")}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        </div>
      </div>

      {rescheduleTarget && (
        <RescheduleModal
          open={Boolean(rescheduleTarget)}
          task={rescheduleTarget.task}
          notificationId={rescheduleTarget.notificationId}
          onClose={() => setRescheduleTarget(null)}
          onSaved={() => {
            setRescheduleTarget(null);
            refreshNotifications();
            loadFull();
          }}
        />
      )}
    </AppShell>
  );
}
