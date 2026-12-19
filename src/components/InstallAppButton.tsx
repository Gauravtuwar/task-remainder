"use client";

import React from "react";
import { CheckCircle2, Download, Smartphone } from "lucide-react";
import { useSeasona } from "./SeasonaProvider";

export function InstallAppButton() {
  const { canInstallApp, isAppInstalled, promptInstallApp } = useSeasona();

  if (isAppInstalled) {
    return (
      <div
        className="flex items-center justify-between gap-3 rounded-xl border p-4"
        style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
      >
        <div>
          <p className="text-sm font-bold">TASKER App Installed</p>
          <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
            Running in standalone app mode on this device.
          </p>
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold"
          style={{ backgroundColor: "var(--badge-success-bg)", color: "var(--badge-success-text)" }}
        >
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          Installed
        </span>
      </div>
    );
  }

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
      style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}
    >
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-sm font-bold">
          <Smartphone className="h-4 w-4 shrink-0" style={{ color: "var(--accent)" }} aria-hidden="true" />
          Install TASKER on This Device
        </p>
        <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
          {canInstallApp
            ? "Install TASKER as a fast standalone desktop or Android app window."
            : "In Chrome or Edge on laptop/Android, use the address-bar Install icon or browser menu (Install TASKER / Add to Home screen). On Safari macOS/iOS, choose Share -> Add to Dock or Home Screen."}
        </p>
      </div>
      {canInstallApp && (
        <button
          type="button"
          onClick={() => void promptInstallApp()}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold shadow-sm"
          style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Install TASKER
        </button>
      )}
    </div>
  );
}
