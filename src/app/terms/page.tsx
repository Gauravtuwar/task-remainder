import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { SeasonaBrand } from "@/components/SeasonaBrand";

export const metadata: Metadata = {
  title: "Terms & Conditions",
  description:
    "Review TASKER terms of service, account responsibility, Web Push notification behavior, and account deletion rights.",
  alternates: {
    canonical: "/terms",
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: "Terms & Conditions | TASKER",
    description:
      "Review TASKER terms of service, account responsibility, Web Push notification behavior, and account deletion rights.",
    url: "/terms",
    siteName: "TASKER",
    type: "website",
  },
};

export default function TermsPage() {
  return (
    <div className="relative z-10 min-h-screen px-4 py-10 sm:px-8">
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-3xl">
        <SeasonaBrand href="/" />
        <article
          className="mt-6 space-y-5 rounded-3xl border p-8"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
        >
          <h1 className="text-3xl font-bold">Terms and Conditions</h1>
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            Last updated: December 2026
          </p>
          <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            Welcome to TASKER. By creating an account or using TASKER, you agree to use the service lawfully and responsibly for personal or household planning.
          </p>
          <section className="space-y-2">
            <h2 className="text-lg font-bold">1. Account Responsibility</h2>
            <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              You are responsible for keeping your password confidential and maintaining accurate account recovery details.
            </p>
          </section>
          <section className="space-y-2">
            <h2 className="text-lg font-bold">2. Notifications &amp; Platform Limitations</h2>
            <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              Desktop and mobile Web Push notifications depend on your browser permissions, operating system notification settings, network availability, and supported PWA platform capabilities.
            </p>
          </section>
          <section className="space-y-2">
            <h2 className="text-lg font-bold">3. Termination</h2>
            <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
              You may stop using TASKER and delete your account whenever you choose via the Settings page.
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
