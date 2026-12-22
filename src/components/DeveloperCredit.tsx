"use client";

import React, { useEffect, useState } from "react";

export function formatDeveloperCredit(year: number = new Date().getFullYear()): string {
  return `Developed by Gaurav Tuwar © ${year}`;
}

export function DeveloperCredit({ initialYear }: { initialYear?: number }) {
  const [year, setYear] = useState<number>(() => initialYear ?? new Date().getFullYear());

  useEffect(() => {
    const syncYear = () => {
      const current = new Date().getFullYear();
      setYear((prev) => (prev === current ? prev : current));
    };
    syncYear();
  }, []);

  return (
    <div
      data-developer-credit="true"
      className="developer-credit-bar relative z-10 order-[99999] mt-auto w-full border-t px-4 py-3 text-center text-[11px] leading-relaxed"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
        color: "var(--text-muted)",
        backdropFilter: "blur(8px)",
      }}
    >
      <p className="mx-auto max-w-6xl" suppressHydrationWarning>
        {formatDeveloperCredit(year)}
      </p>
    </div>
  );
}
