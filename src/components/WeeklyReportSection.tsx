"use client";

import React, { useEffect, useState } from "react";
import { Mail, Send } from "lucide-react";
import type { WeeklyProductivityReport } from "@/types/seasona";
import { formatLocalizedNumber } from "@/lib/i18n";
import { useSeasona } from "./SeasonaProvider";

export function WeeklyReportSection() {
  const { showToast, language, t } = useSeasona();
  const [report, setReport] = useState<WeeklyProductivityReport | null>(null);
  const [history, setHistory] = useState<WeeklyProductivityReport[]>([]);
  const [registeredEmail, setRegisteredEmail] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/reports/weekly", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          d: {
            currentReport: WeeklyProductivityReport;
            history: WeeklyProductivityReport[];
            registeredEmail: string;
          } | null,
        ) => {
          if (!active || !d) return;
          setReport(d.currentReport);
          setHistory(d.history || []);
          setRegisteredEmail(d.registeredEmail || "");
        },
      )
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const handleSendNow = async () => {
    if (sending) return;
    setSending(true);
    try {
      const res = await fetch("/api/reports/weekly", { method: "POST" });
      const d = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
        history?: WeeklyProductivityReport[];
      };
      if (!res.ok) {
        showToast(d.error || d.message || t("weeklyReport.sendErrorToast"));
        return;
      }
      showToast(d.message || t("weeklyReport.processedToast"));
      if (d.history) setHistory(d.history);
    } finally {
      setSending(false);
    }
  };

  if (!report) {
    return <div className="h-40 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-surface-soft)" }} />;
  }

  return (
    <div className="space-y-6">
      <div
        className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <Mail className="h-5 w-5" style={{ color: "var(--accent)" }} aria-hidden="true" />
            {t("weeklyReport.title")} ({report.weekKey})
          </h2>
          <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
            {report.rangeStart} – {report.rangeEnd} · {registeredEmail}
          </p>
        </div>
        <button
          type="button"
          disabled={sending}
          onClick={handleSendNow}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
          style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          {sending ? t("weeklyReport.sendingBtn") : t("weeklyReport.emailReportBtn")}
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: t("weeklyReport.tasksCompletedLabel"),
            value: `${formatLocalizedNumber(language, report.tasksCompleted)} (${formatLocalizedNumber(language, report.weeklyProductivityPct)}%)`,
          },
          {
            label: t("weeklyReport.remainingTasksLabel"),
            value: formatLocalizedNumber(language, report.tasksRemaining),
          },
          {
            label: t("weeklyReport.gemsEarnedSpentLabel"),
            value: `+${formatLocalizedNumber(language, report.gemsEarned)} / -${formatLocalizedNumber(language, report.gemsSpent)}`,
          },
          {
            label: t("weeklyReport.streakCurrentBestLabel"),
            value: `${formatLocalizedNumber(language, report.currentStreak)} / ${formatLocalizedNumber(language, report.longestStreak)}`,
          },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-2xl border p-4"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <p className="text-xs font-semibold uppercase" style={{ color: "var(--text-muted)" }}>
              {item.label}
            </p>
            <p className="mt-1 text-xl font-extrabold">{item.value}</p>
          </div>
        ))}
      </div>

      <section
        className="rounded-2xl border p-5"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <h3 className="text-base font-bold">
          {t("weeklyReport.habitsSummary", {
            completed: formatLocalizedNumber(language, report.habitsCompleted),
            pct: formatLocalizedNumber(language, report.habitConsistencyPct),
          })}
        </h3>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm" style={{ color: "var(--text-secondary)" }}>
          {report.suggestions.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ul>
      </section>

      {history.length > 0 && (
        <section
          className="rounded-2xl border p-5"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <h3 className="text-sm font-bold">{t("weeklyReport.sentReportLog")}</h3>
          <ul className="mt-2.5 space-y-2 text-xs">
            {history.map((h) => (
              <li
                key={h.weekKey}
                className="flex items-center justify-between rounded-xl border px-3 py-2"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <span>
                  {h.weekKey} ({h.rangeStart} – {h.rangeEnd})
                </span>
                <span className="font-semibold capitalize">{h.deliveryStatus}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
