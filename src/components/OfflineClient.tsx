"use client";

import React from "react";
import Link from "next/link";
import { useSeasona } from "@/components/SeasonaProvider";

export function OfflineClient() {
  const { t } = useSeasona();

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
          {t("common.offlineBadge")}
        </p>
        <h1 className="mt-2 text-2xl font-extrabold">{t("common.offlineTitle")}</h1>
        <p className="mt-3 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          {t("common.offlineDesc")}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/dashboard"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl px-5 py-2.5 text-sm font-semibold shadow-sm"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            {t("common.tryAgain")}
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border px-4 py-2.5 text-sm font-semibold"
            style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface)" }}
          >
            {t("common.returnHome").replace("← ", "")}
          </Link>
        </div>
      </main>
    </div>
  );
}
