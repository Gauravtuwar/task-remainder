"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { BarChart3 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useSeasona } from "@/components/SeasonaProvider";
import { formatLocalizedNumber, translateCategoryName } from "@/lib/i18n";

const SocialLeaderboardSection = dynamic(
  () => import("@/components/SocialLeaderboardSection").then((m) => m.SocialLeaderboardSection),
  {
    ssr: false,
    loading: () => (
      <div className="h-64 animate-pulse rounded-2xl border" style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }} />
    ),
  },
);
const WeeklyReportSection = dynamic(
  () => import("@/components/WeeklyReportSection").then((m) => m.WeeklyReportSection),
  {
    ssr: false,
    loading: () => (
      <div className="h-64 animate-pulse rounded-2xl border" style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }} />
    ),
  },
);

interface InsightsData {
  todayTotal: number;
  completedToday: number;
  pendingTotal: number;
  overdueTotal: number;
  weeklyCompletionRate: number;
  mostProductiveDay: { date: string; label: string; completed: number; total: number } | null;
  last7Days: Array<{ date: string; label: string; total: number; completed: number; rate: number }>;
  byCategory: Record<string, { total: number; completed: number }>;
}

export default function InsightsPage() {
  const router = useRouter();
  const { language, t } = useSeasona();
  const [insights, setInsights] = useState<InsightsData | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "leaderboard" | "reports">("overview");

  useEffect(() => {
    const tabParam = new URLSearchParams(window.location.search).get("tab");
    if (tabParam === "leaderboard" || tabParam === "reports") {
      const timer = setTimeout(() => setActiveTab(tabParam), 0);
      return () => clearTimeout(timer);
    }
  }, []);

  useEffect(() => {
    const loadInsights = () => {
      fetch("/api/insights", { cache: "no-store" })
        .then(async (res) => {
          if (res.status === 401) {
            router.push("/login");
            return;
          }
          if (res.ok) {
            const d = (await res.json()) as { insights: InsightsData };
            setInsights(d.insights);
          }
        })
        .catch(() => undefined);
    };
    loadInsights();
    window.addEventListener("tasker:reconnected", loadInsights);
    return () => window.removeEventListener("tasker:reconnected", loadInsights);
  }, [router]);

  const maxDayCount = Math.max(
    1,
    ...(insights?.last7Days.map((d) => Math.max(d.total, d.completed)) || [1]),
  );

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold sm:text-3xl">
              <BarChart3 className="h-7 w-7" style={{ color: "var(--accent)" }} aria-hidden="true" />
              {t("insights.pageTitle")}
            </h1>
            <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
              {t("insights.pageSubtitle")}
            </p>
          </div>

          <div className="flex flex-wrap gap-2" role="tablist" aria-label={t("insights.pageTitle")}>
            {(
              [
                { id: "overview", key: "insights.tabOverview" },
                { id: "leaderboard", key: "insights.tabLeaderboard" },
                { id: "reports", key: "insights.tabReports" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className="min-h-[40px] rounded-xl border px-3.5 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor:
                    activeTab === tab.id ? "var(--accent)" : "var(--bg-surface)",
                  color:
                    activeTab === tab.id ? "var(--accent-contrast)" : "var(--text-secondary)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                {t(tab.key)}
              </button>
            ))}
          </div>
        </div>

        {activeTab === "leaderboard" ? (
          <SocialLeaderboardSection />
        ) : activeTab === "reports" ? (
          <WeeklyReportSection />
        ) : !insights ? (
          <div className="space-y-6" aria-hidden="true">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-[104px] animate-pulse rounded-2xl border"
                  style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
                />
              ))}
            </div>
            <div
              className="h-[296px] animate-pulse rounded-2xl border"
              style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
            />
            <div
              className="h-[180px] animate-pulse rounded-2xl border"
              style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
            />
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  label: t("insights.completedToday"),
                  value: `${formatLocalizedNumber(language, insights.completedToday)} / ${formatLocalizedNumber(language, insights.todayTotal)}`,
                },
                {
                  label: t("insights.weeklyRate"),
                  value: `${formatLocalizedNumber(language, insights.weeklyCompletionRate)}%`,
                },
                {
                  label: t("insights.mostProductiveDay"),
                  value: insights.mostProductiveDay
                    ? `${insights.mostProductiveDay.label} (${formatLocalizedNumber(language, insights.mostProductiveDay.completed)})`
                    : "—",
                },
                {
                  label: t("insights.pendingTasks"),
                  value: formatLocalizedNumber(language, insights.pendingTotal),
                },
              ].map((card) => (
                <div
                  key={card.label}
                  className="rounded-2xl border p-5"
                  style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", boxShadow: "var(--shadow-card)" }}
                >
                  <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                    {card.label}
                  </p>
                  <p className="mt-1.5 text-2xl font-extrabold tabular-nums" style={{ fontFamily: "var(--font-mono)" }}>
                    {card.value}
                  </p>
                </div>
              ))}
            </div>

            {/* 7-day Visual Chart + Accessible Data Table */}
            <section
              className="rounded-2xl border p-6"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", boxShadow: "var(--shadow-card)" }}
            >
              <h2 className="text-lg font-bold">{t("insights.trendTitle")}</h2>
              <div className="mt-6 grid grid-cols-7 items-end gap-3 h-44">
                {insights.last7Days.map((day) => {
                  const totalH = Math.round((day.total / maxDayCount) * 100);
                  const doneH = Math.round((day.completed / maxDayCount) * 100);
                  return (
                    <div key={day.date} className="flex h-full flex-col items-center justify-end gap-1.5">
                      <div className="relative flex h-full w-full max-w-[44px] items-end justify-center rounded-xl p-1" style={{ backgroundColor: "var(--bg-surface-soft)" }}>
                        <div
                          className="w-full rounded-lg opacity-35"
                          style={{ height: `${totalH}%`, backgroundColor: "var(--accent)" }}
                        />
                        <div
                          className="absolute bottom-1 w-[calc(100%-8px)] rounded-lg"
                          style={{ height: `${doneH}%`, backgroundColor: "var(--accent)" }}
                        />
                      </div>
                      <span className="text-xs font-bold">{day.label}</span>
                      <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                        {formatLocalizedNumber(language, day.completed)}/{formatLocalizedNumber(language, day.total)}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="mt-6 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <caption className="visually-hidden">{t("insights.trendTitle")}</caption>
                  <thead>
                    <tr className="border-b" style={{ borderColor: "var(--border-subtle)" }}>
                      <th scope="col" className="py-2 font-bold">{t("insights.tableDate")}</th>
                      <th scope="col" className="py-2 font-bold">{t("insights.tableTotal")}</th>
                      <th scope="col" className="py-2 font-bold">{t("insights.tableCompleted")}</th>
                      <th scope="col" className="py-2 font-bold">{t("insights.tableRate")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {insights.last7Days.map((d) => (
                      <tr key={d.date} className="border-b" style={{ borderColor: "var(--border-subtle)" }}>
                        <td className="py-2 font-medium">{d.date} ({d.label})</td>
                        <td className="py-2">{formatLocalizedNumber(language, d.total)}</td>
                        <td className="py-2">{formatLocalizedNumber(language, d.completed)}</td>
                        <td className="py-2 font-semibold">{formatLocalizedNumber(language, d.rate)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Category Breakdown */}
            <section
              className="rounded-2xl border p-6"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              <h2 className="text-lg font-bold">{t("insights.byCategory")}</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {Object.entries(insights.byCategory).map(([cat, counts]) => (
                  <div
                    key={cat}
                    className="rounded-xl border p-3.5"
                    style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
                  >
                    <p className="text-sm font-bold">{translateCategoryName(language, cat)}</p>
                    <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                      {t("insights.categoryProgress", {
                        completed: formatLocalizedNumber(language, counts.completed),
                        total: formatLocalizedNumber(language, counts.total),
                      })}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}
