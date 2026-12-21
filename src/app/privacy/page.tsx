import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { SeasonaBrand } from "@/components/SeasonaBrand";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "Learn how TASKER protects your tasks, account credentials, calendar integrations, and export or deletion rights.",
  alternates: {
    canonical: "/privacy",
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "Privacy Policy | TASKER",
    description:
      "Learn how TASKER protects your tasks, account credentials, calendar integrations, and export or deletion rights.",
    url: "/privacy",
    siteName: "TASKER",
    type: "website",
  },
};

export default function PrivacyPolicyPage() {
  return (
    <div className="relative z-10 min-h-screen px-4 py-10 sm:px-8">
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl">
        <SeasonaBrand href="/" />
        <article
          className="mt-6 space-y-5 rounded-3xl border p-8"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <h1 className="text-3xl font-bold">Privacy Policy</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Last updated: December 2026
          </p>
          <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            TASKER is designed with strict data privacy. Your tasks, schedules, notes, routines, and preferences belong exclusively to your personal account and are protected by authenticated ownership checks and Row Level Security when connected to PostgreSQL/Supabase.
          </p>
          <section className="space-y-2">
            <h2 className="text-lg font-bold">1. Information We Store</h2>
            <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              We store only the information required to run your planner: your name, email address, securely hashed password (never stored in plain text), time zone, tasks, reminders, alarms, habits, streaks, Gems, routines, notes, and accessibility or language preferences. Operational diagnostics scrub personal emails, tokens, and credentials, and TASKER does not run third-party advertising trackers.
            </p>
          </section>
          <section className="space-y-2">
            <h2 className="text-lg font-bold">2. Notifications, Weather &amp; Calendar Integrations</h2>
            <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              Browser notifications, Push subscriptions, location-based weather, and Google/Apple Calendar connections are strictly opt-in. OAuth tokens are encrypted at rest and never exposed to client code.
            </p>
          </section>
          <section className="space-y-2">
            <h2 className="text-lg font-bold">3. Your Control: Export &amp; Deletion</h2>
            <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              You may export your entire schedule at any time in JSON, CSV, or ICS format, or permanently delete your account and all associated records from Settings.
            </p>
          </section>
          <div className="pt-4">
            <Link href="/" className="inline-flex min-h-[44px] items-center text-sm font-bold underline" style={{ color: "var(--accent)" }}>
              &larr; Return to TASKER
            </Link>
          </div>
        </article>
      </main>
    </div>
  );
}
