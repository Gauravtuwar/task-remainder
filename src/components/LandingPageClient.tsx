"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bell,
  Calendar,
  CheckCircle2,
  Download,
  HeartHandshake,
  Repeat,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { SeasonId } from "@/types/seasona";
import { SEASON_THEMES } from "@/lib/seasons";
import { translateCategoryName, translateSeasonInfo } from "@/lib/i18n";
import { SeasonBadge, SeasonIcon } from "@/components/SeasonBadge";
import { SeasonaBrand } from "@/components/SeasonaBrand";
import { useSeasona } from "@/components/SeasonaProvider";

export function LandingPageClient() {
  const { user, activeSeason, setPreviewSeason, canInstallApp, promptInstallApp, language, t } = useSeasona();
  const seasonMeta = translateSeasonInfo(language, activeSeason);
  const seasonDescription = SEASON_THEMES[activeSeason].description;

  return (
    <div className="relative z-10 flex min-h-screen flex-col">
      {/* Header */}
      <header
        className="sticky top-0 z-30 border-b px-4 py-3.5 sm:px-8"
        style={{
          backgroundColor: "var(--bg-nav)",
          borderColor: "var(--border-subtle)",
          backdropFilter: "blur(10px)",
        }}
      >
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 sm:gap-4">
          <div className="min-w-0 flex-1">
            <SeasonaBrand href="/" />
          </div>
          <nav aria-label="Landing" className="flex shrink-0 items-center gap-2 sm:gap-3">
            {user ? (
              <Link
                href="/dashboard"
                className="inline-flex min-h-[42px] items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold shadow-sm sm:min-h-[44px] sm:gap-2 sm:px-5 sm:py-2.5 sm:text-sm"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                {t("landing.goToDashboard")}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="inline-flex min-h-[42px] items-center whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-semibold sm:min-h-[44px] sm:px-4 sm:text-sm"
                  style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface)" }}
                >
                  {t("landing.logIn")}
                </Link>
                <Link
                  href="/signup"
                  className="inline-flex min-h-[42px] items-center gap-1 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold shadow-sm sm:min-h-[44px] sm:gap-1.5 sm:px-5 sm:text-sm"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                >
                  {t("landing.getStarted")}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="flex-1">
        {/* Hero */}
        <section
          className="border-b px-4 py-14 sm:px-8 sm:py-20"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-12">
            <div
              className="rounded-3xl border p-6 sm:p-8 lg:col-span-7"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                backdropFilter: "blur(12px)",
                boxShadow: "var(--shadow-elevated)",
              }}
            >
              <SeasonBadge season={activeSeason} />
              <h1 className="mt-5 text-4xl font-extrabold tracking-tight sm:text-5xl">
                {t("landing.heroTitle")}
              </h1>
              <p className="mt-4 max-w-2xl text-lg leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                {t("landing.heroSubtitle")}
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link
                  href={user ? "/dashboard" : "/signup"}
                  className="inline-flex min-h-[50px] items-center gap-2 rounded-2xl px-7 py-3 text-base font-semibold shadow-md transition-transform hover:-translate-y-0.5"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                >
                  {user ? t("landing.goToDashboard") : t("landing.createFreeAccount")}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                {!user && (
                  <Link
                    href="/login"
                    className="inline-flex min-h-[50px] items-center rounded-2xl border px-6 py-3 text-base font-semibold"
                    style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                  >
                    {t("landing.logIn")}
                  </Link>
                )}
              </div>

              {/* Live Seasonal Preview Switcher */}
              <div className="mt-9">
                <p className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                  {t("landing.previewThemesTitle")}
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {(Object.keys(SEASON_THEMES) as SeasonId[]).map((s) => {
                    const active = activeSeason === s;
                    const sInfo = translateSeasonInfo(language, s);
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setPreviewSeason(s)}
                        aria-pressed={active}
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-all"
                        style={{
                          backgroundColor: active ? "var(--accent)" : "var(--bg-surface)",
                          color: active ? "var(--accent-contrast)" : "var(--text-primary)",
                          borderColor: active ? "var(--accent)" : "var(--border-subtle)",
                        }}
                      >
                        <SeasonIcon season={s} className="h-4 w-4" />
                        <span>{sInfo.name}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2.5 text-sm" style={{ color: "var(--text-secondary)" }}>
                  <strong>{seasonMeta.name} ({seasonMeta.indianName}):</strong>{" "}
                  {language === "en" ? seasonDescription : seasonMeta.tagline}
                </p>
              </div>
            </div>

            {/* Clean Seasonal Preview Card */}
            <div className="lg:col-span-5">
              <div
                className="rounded-3xl border p-6"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                  boxShadow: "var(--shadow-elevated)",
                }}
              >
                <div className="flex items-center justify-between border-b pb-4" style={{ borderColor: "var(--border-subtle)" }}>
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                      {t("landing.todaysRhythm")}
                    </p>
                    <h2 className="text-lg font-bold">{seasonMeta.tagline}</h2>
                  </div>
                  <span
                    className="flex h-10 w-10 items-center justify-center rounded-2xl"
                    style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                  >
                    <SeasonIcon season={activeSeason} className="h-5 w-5" />
                  </span>
                </div>

                <ul className="mt-4 space-y-3">
                  {[
                    { title: t("landing.sampleTask1"), time: "07:30", tag: "Health", done: true },
                    { title: t("landing.sampleTask2"), time: "10:00", tag: "Work", done: false },
                    { title: t("landing.sampleTask3"), time: "18:15", tag: "Family", done: false },
                  ].map((item) => (
                    <li
                      key={item.title}
                      className="flex items-center justify-between rounded-2xl border p-3.5"
                      style={{
                        backgroundColor: item.done ? "var(--bg-surface-soft)" : "var(--bg-surface)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <div className="flex items-center gap-3">
                        <CheckCircle2
                          className="h-5 w-5 shrink-0"
                          style={{ color: item.done ? "var(--accent)" : "var(--border-strong)" }}
                          aria-hidden="true"
                        />
                        <div>
                          <p className={`text-sm font-semibold ${item.done ? "line-through opacity-70" : ""}`}>
                            {item.title}
                          </p>
                          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                            {item.time} · {translateCategoryName(language, item.tag)}
                          </p>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>

                <div
                  className="mt-4 flex items-center justify-between rounded-2xl px-4 py-3 text-xs font-semibold"
                  style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                >
                  <span>{t("landing.sampleSmartReminder")}</span>
                  <span>{t("landing.sampleSnoozeHint")}</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Core Pillars */}
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-8">
          <div
            className="max-w-2xl rounded-2xl border p-5"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              backdropFilter: "blur(10px)",
            }}
          >
            <h2 className="text-3xl font-bold">{t("landing.featuresHeading")}</h2>
            <p className="mt-2 text-base" style={{ color: "var(--text-secondary)" }}>
              {t("landing.featuresSubheading")}
            </p>
          </div>

          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { icon: Sparkles, title: t("landing.feat1Title"), body: t("landing.feat1Body") },
              { icon: Bell, title: t("landing.feat2Title"), body: t("landing.feat2Body") },
              { icon: Calendar, title: t("landing.feat3Title"), body: t("landing.feat3Body") },
              { icon: Repeat, title: t("landing.feat4Title"), body: t("landing.feat4Body") },
              { icon: HeartHandshake, title: t("landing.feat5Title"), body: t("landing.feat5Body") },
              { icon: ShieldCheck, title: t("landing.feat6Title"), body: t("landing.feat6Body") },
            ].map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="rounded-2xl border p-6"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                    boxShadow: "var(--shadow-card)",
                  }}
                >
                  <div
                    className="flex h-11 w-11 items-center justify-center rounded-xl"
                    style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 text-lg font-bold">{feat.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                    {feat.body}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer
        className="border-t px-4 py-8 sm:px-8"
        style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 text-sm">
          <div>
            <p className="font-bold">
              {t("common.appName")} — {t("common.tagline")}
            </p>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              {t("landing.footerPwaHint")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5 font-medium" style={{ color: "var(--text-secondary)" }}>
            {canInstallApp && (
              <button
                type="button"
                onClick={() => void promptInstallApp()}
                className="inline-flex items-center gap-1.5 font-semibold hover:underline"
                style={{ color: "var(--accent)" }}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {t("common.installBtn")}
              </button>
            )}
            <Link href="/privacy" className="hover:underline">
              {t("landing.privacyFooter")}
            </Link>
            <Link href="/terms" className="hover:underline">
              {t("landing.termsFooter")}
            </Link>
            <Link href="/login" className="hover:underline">
              {t("landing.logIn")}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
