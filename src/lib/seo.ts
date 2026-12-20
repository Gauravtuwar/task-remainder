import type { Metadata } from "next";

export const DEFAULT_PRODUCTION_URL = "https://task-remainder-puce.vercel.app";
export const SITE_NAME = "TASKER";
export const SITE_TAGLINE = "Plan with purpose. Stay in sync. Make every day count.";
export const SITE_DEFAULT_TITLE = `${SITE_NAME} — ${SITE_TAGLINE}`;
export const SITE_DESCRIPTION =
  "TASKER is a calm, adaptive seasonal daily planner and productivity platform with smart reminders, calendar sync, habits, and streak rewards—designed for desktop, laptop, and Android.";

export function getSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL
    ?.replace(/[\uFEFF\u200B\r\n]/g, "")
    .trim();
  if (configured && /^https?:\/\//i.test(configured) && !configured.includes("localhost")) {
    return configured.replace(/\/+$/, "");
  }
  return DEFAULT_PRODUCTION_URL;
}

export const PUBLIC_INDEXABLE_ROUTES = ["/", "/privacy", "/terms"] as const;

export const PRIVATE_APP_ROUTES = [
  "/dashboard",
  "/today",
  "/upcoming",
  "/tasks",
  "/calendar",
  "/routines",
  "/notes",
  "/insights",
  "/notifications",
  "/alarms",
  "/settings",
  "/profile",
  "/habits",
  "/widget",
] as const;

export const AUTH_UTILITY_ROUTES = [
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/offline",
] as const;

export const NOINDEX_ROBOTS: Metadata["robots"] = {
  index: false,
  follow: false,
  nocache: true,
  googleBot: {
    index: false,
    follow: false,
    noimageindex: true,
  },
};

export function matchesRoutePrefix(pathname: string, prefixes: readonly string[]): boolean {
  return prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function sanitizePostLoginRedirect(raw: string | null | undefined): string {
  if (!raw) return "/dashboard";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return "/dashboard";
  }
  if (matchesRoutePrefix(trimmed, AUTH_UTILITY_ROUTES) || trimmed.startsWith("/api/")) {
    return "/dashboard";
  }
  return trimmed;
}
