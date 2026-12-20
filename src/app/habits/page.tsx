"use client";

import React from "react";
import { Repeat } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { HabitTrackerSection } from "@/components/HabitTrackerSection";
import { useSeasona } from "@/components/SeasonaProvider";

export default function HabitsPage() {
  const { t } = useSeasona();
  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold sm:text-3xl">
            <Repeat className="h-7 w-7" style={{ color: "var(--accent)" }} aria-hidden="true" />
            {t("habits.pageTitle")}
          </h1>
          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
            {t("habits.pageSubtitle")}
          </p>
        </div>
        <HabitTrackerSection />
      </div>
    </AppShell>
  );
}
