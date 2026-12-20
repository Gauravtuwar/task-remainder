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
import { SeasonBadge, SeasonIcon } from "@/components/SeasonBadge";
import { SeasonaBrand } from "@/components/SeasonaBrand";
import { useSeasona } from "@/components/SeasonaProvider";

export function LandingPageClient() {
  const { user, activeSeason, setPreviewSeason, canInstallApp, promptInstallApp } = useSeasona();
  const seasonMeta = SEASON_THEMES[activeSeason];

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
                Open Dashboard
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="inline-flex min-h-[42px] items-center whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-semibold sm:min-h-[44px] sm:px-4 sm:text-sm"
                  style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface)" }}
                >
                  Log in
                </Link>
                <Link
                  href="/signup"
                  className="inline-flex min-h-[42px] items-center gap-1 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold shadow-sm sm:min-h-[44px] sm:gap-1.5 sm:px-5 sm:text-sm"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                >
                  Get Started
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
                Plan with purpose. Stay in sync. Make every day count.
              </h1>
              <p className="mt-4 max-w-2xl text-lg leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                TASKER is a calm, thoughtful daily task and schedule manager that naturally shifts with the seasons—from warm summer mornings to quiet monsoon evenings, crisp winter clarity, and fresh spring starts. Built to be effortless for students, professionals, parents, and seniors alike.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Link
                  href={user ? "/dashboard" : "/signup"}
                  className="inline-flex min-h-[50px] items-center gap-2 rounded-2xl px-7 py-3 text-base font-semibold shadow-md transition-transform hover:-translate-y-0.5"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
                >
                  {user ? "Go to My Dashboard" : "Create Free Account"}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                {!user && (
                  <Link
                    href="/login"
                    className="inline-flex min-h-[50px] items-center rounded-2xl border px-6 py-3 text-base font-semibold"
                    style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
                  >
                    Sign In
                  </Link>
                )}
              </div>

              {/* Live Seasonal Preview Switcher */}
              <div className="mt-9">
                <p className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                  Preview Seasonal Themes Live
                </p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {(Object.keys(SEASON_THEMES) as SeasonId[]).map((s) => {
                    const active = activeSeason === s;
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
                        <span>{SEASON_THEMES[s].name}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2.5 text-sm" style={{ color: "var(--text-secondary)" }}>
                  <strong>{seasonMeta.name} ({seasonMeta.indianName}):</strong> {seasonMeta.description}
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
                      Today&apos;s Rhythm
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
                    { title: "Morning walk & sunlight", time: "07:30 AM", tag: "Health", done: true },
                    { title: "Prepare weekly project notes", time: "10:00 AM", tag: "Work", done: false },
                    { title: "Call family & check groceries", time: "06:15 PM", tag: "Family", done: false },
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
                            {item.time} · {item.tag}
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
                  <span>Smart reminder · 10 min before</span>
                  <span>Snooze or Reschedule anytime</span>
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
            <h2 className="text-3xl font-bold">Simple to use. Reliable every day.</h2>
            <p className="mt-2 text-base" style={{ color: "var(--text-secondary)" }}>
              Designed without clutter so children, students, professionals, parents, and seniors can manage every task with confidence.
            </p>
          </div>

          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                icon: Sparkles,
                title: "Automatic Seasonal Identity",
                body: "Adapts naturally to Summer, Monsoon, Winter, and Spring—including Indian seasonal calendars—or lets you pick your favorite season manually.",
              },
              {
                icon: Bell,
                title: "Gentle Smart Reminders",
                body: "Pleasant bell tones, backend scheduled reminders, Web Push support, and stress-free snooze or one-click reschedule options.",
              },
              {
                icon: Calendar,
                title: "Interactive Calendar & Sync",
                body: "Switch effortlessly between Monthly, Weekly, Daily, and Agenda views, drag to reschedule, export .ics, or connect Google & Apple Calendar.",
              },
              {
                icon: Repeat,
                title: "Flexible Recurring Habits",
                body: "Repeat tasks daily, on weekdays, weekends, monthly, or custom intervals, and edit single occurrences or an entire series cleanly.",
              },
              {
                icon: HeartHandshake,
                title: "Easy Mode for Every Age",
                body: "One-tap Easy Mode increases text size, enlarges touch targets, simplifies navigation, and keeps everyday essentials front and center.",
              },
              {
                icon: ShieldCheck,
                title: "Private & Portable Data",
                body: "Your tasks belong to you. Export anytime in CSV, JSON, or ICS format, or delete your account cleanly with full data removal.",
              },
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
            <p className="font-bold">TASKER — Plan with purpose. Stay in sync. Make every day count.</p>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Installable Progressive Web App for Windows, macOS, iOS, and Android.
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
                Install TASKER
              </button>
            )}
            <Link href="/privacy" className="hover:underline">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:underline">
              Terms & Conditions
            </Link>
            <Link href="/login" className="hover:underline">
              Sign In
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
