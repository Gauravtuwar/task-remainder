"use client";

import React from "react";
import { Repeat } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { HabitTrackerSection } from "@/components/HabitTrackerSection";

export default function HabitsPage() {
  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold sm:text-3xl">
            <Repeat className="h-7 w-7" style={{ color: "var(--accent)" }} aria-hidden="true" />
            Smart Habit Tracker
          </h1>
          <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
            Build consistent daily and weekly habits with streak tracking and reminders.
          </p>
        </div>
        <HabitTrackerSection />
      </div>
    </AppShell>
  );
}
