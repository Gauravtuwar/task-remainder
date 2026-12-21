"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Flame, Gem } from "lucide-react";
import { useSeasona } from "@/components/SeasonaProvider";
import { formatLocalizedDate, formatLocalizedNumber } from "@/lib/i18n";
import { formatTimeDisplay } from "@/lib/dates";

interface WidgetSummary {
  today: string;
  remainingToday: number;
  completedToday: number;
  totalToday: number;
  dailyProgressPct: number;
  currentStreak: number;
  isFrozen: boolean;
  gemsBalance: number;
  upcomingImportant: Array<{
    id: string;
    title: string;
    scheduledDate: string;
    startTime: string | null;
    priority: string;
    categoryName: string;
  }>;
}

export default function SmartWidgetPage() {
  const { language, locale, t } = useSeasona();
  const [data, setData] = useState<WidgetSummary | null>(null);
  const [unauthenticated, setUnauthenticated] = useState(false);

  useEffect(() => {
    fetch("/api/widget", { cache: "no-store" })
      .then(async (res) => {
        if (res.status === 401) {
          setUnauthenticated(true);
          return;
        }
        if (res.ok) {
          setData((await res.json()) as WidgetSummary);
        }
      })
      .catch(() => undefined);
  }, []);

  if (unauthenticated) {
    return (
      <main className="mx-auto flex min-h-screen max-w-sm items-center justify-center p-4">
        <div
          className="w-full rounded-3xl border p-6 text-center shadow-lg"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <p className="text-base font-extrabold">{t("widget.title")}</p>
          <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
            {t("widget.signInPrompt")}
          </p>
          <Link
            href="/login"
            className="mt-4 inline-flex min-h-[42px] items-center justify-center rounded-xl px-5 text-xs font-bold"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            {t("common.signIn")}
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-md p-4">
      <div
        className="rounded-3xl border p-5 shadow-lg"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center justify-between">
          <Link href="/dashboard" className="text-sm font-extrabold tracking-tight hover:underline">
            {t("common.appName")}
          </Link>
          <Link
            href="/today"
            className="inline-flex items-center gap-1 text-xs font-semibold hover:underline"
            style={{ color: "var(--accent)" }}
          >
            {t("widget.openToday")}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        {!data ? (
          <div className="mt-4 h-36 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-surface-soft)" }} />
        ) : (
          <div className="mt-4 space-y-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <Link
                href="/today"
                className="rounded-2xl border p-3 hover:opacity-90"
                style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
              >
                <p className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                  {t("widget.remaining")}
                </p>
                <p className="mt-0.5 text-2xl font-extrabold">
                  {formatLocalizedNumber(language, data.remainingToday)}
                </p>
              </Link>
              <Link
                href="/dashboard"
                className="rounded-2xl border p-3 hover:opacity-90"
                style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
              >
                <p className="flex items-center justify-center gap-1 text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                  <Flame className="h-3 w-3" style={{ color: "var(--accent)" }} aria-hidden="true" />
                  {t("widget.streak")}
                </p>
                <p className="mt-0.5 text-2xl font-extrabold">
                  {formatLocalizedNumber(language, data.currentStreak)}
                </p>
              </Link>
              <Link
                href="/dashboard"
                className="rounded-2xl border p-3 hover:opacity-90"
                style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
              >
                <p className="flex items-center justify-center gap-1 text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
                  <Gem className="h-3 w-3" style={{ color: "var(--accent)" }} aria-hidden="true" />
                  {t("widget.gems")}
                </p>
                <p className="mt-0.5 text-2xl font-extrabold">
                  {formatLocalizedNumber(language, data.gemsBalance)}
                </p>
              </Link>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} aria-hidden="true" />
                  {t("widget.dailyProgress", {
                    done: formatLocalizedNumber(language, data.completedToday),
                    total: formatLocalizedNumber(language, data.totalToday),
                  })}
                </span>
                <span>{formatLocalizedNumber(language, data.dailyProgressPct)}%</span>
              </div>
              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: "var(--bg-surface-soft)" }}>
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${data.dailyProgressPct}%`, backgroundColor: "var(--accent)" }}
                />
              </div>
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                {t("widget.upcomingImportant")}
              </p>
              {data.upcomingImportant.length === 0 ? (
                <p className="mt-1.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                  {t("widget.allCaughtUpToday")}
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {data.upcomingImportant.map((task) => (
                    <li key={task.id}>
                      <Link
                        href="/tasks"
                        className="flex items-center justify-between rounded-xl border px-3 py-2 text-xs hover:opacity-90"
                        style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
                      >
                        <span className="truncate font-semibold">{task.title}</span>
                        <span className="shrink-0 pl-2 text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {task.startTime
                            ? formatTimeDisplay(task.startTime, locale)
                            : formatLocalizedDate(language, task.scheduledDate, { dateStyle: "short" })}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
