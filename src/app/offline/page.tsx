import type { Metadata } from "next";
import Link from "next/link";
import { NOINDEX_ROBOTS } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Offline",
  description: "TASKER is currently offline. Reconnect to sync your tasks and schedule securely.",
  robots: NOINDEX_ROBOTS,
};

export default function OfflinePage() {
  return (
    <div className="relative z-10 flex min-h-screen flex-col items-center justify-center px-4 py-12">
      <main
        id="main-content"
        tabIndex={-1}
        className="w-full max-w-md rounded-3xl border p-8 text-center shadow-lg"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
          boxShadow: "var(--shadow-elevated)",
        }}
      >
        <p className="text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
          Offline Mode
        </p>
        <h1 className="mt-2 text-2xl font-extrabold">You&apos;re currently offline</h1>
        <p className="mt-3 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          Your personal tasks, notes, and account records stay private and are not cached offline on
          shared browsers. Reconnect to the internet to continue syncing with TASKER.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl px-5 py-2.5 text-sm font-semibold shadow-sm"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            Try Again
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border px-4 py-2.5 text-sm font-semibold"
            style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface)" }}
          >
            Home
          </Link>
        </div>
      </main>
    </div>
  );
}
