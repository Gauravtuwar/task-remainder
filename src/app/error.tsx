"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";

export default function AppErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[TASKER Segment Error]", error?.digest || "unexpected-render-error");
  }, [error]);

  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4 py-12">
      <div
        role="alert"
        className="w-full max-w-md rounded-3xl border p-7 text-center shadow-lg"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
          color: "var(--text-primary)",
        }}
      >
        <div
          className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl"
          style={{ backgroundColor: "var(--badge-warn-bg)", color: "var(--badge-warn-text)" }}
        >
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
        </div>
        <h1 className="mt-4 text-xl font-extrabold">Something went wrong</h1>
        <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
          TASKER hit an unexpected display error. Your tasks, streak, and account data are safe.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Try again
          </button>
          <Link
            href="/dashboard"
            className="inline-flex min-h-[44px] items-center rounded-xl border px-4 py-2 text-sm font-semibold"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            Go to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
