"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Globe, Mail, Settings } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { SeasonBadge } from "@/components/SeasonBadge";
import { useSeasona } from "@/components/SeasonaProvider";
import { LANGUAGE_OPTIONS } from "@/lib/i18n";
import { readResponseJson } from "@/lib/http";

export default function ProfilePage() {
  const router = useRouter();
  const { user, activeSeason, language, t } = useSeasona();

  useEffect(() => {
    if (!user) {
      fetch("/api/auth/me", { cache: "no-store" })
        .then(async (r) => {
          const d = await readResponseJson<{ user: unknown }>(r);
          if (!r.ok || !d?.user) router.push("/login");
        })
        .catch(() => router.push("/login"));
    }
  }, [user, router]);

  if (!user) {
    return (
      <AppShell>
        <div className="space-y-6" aria-hidden="true">
          <div className="flex items-center justify-between">
            <div className="h-9 w-40 animate-pulse rounded-xl" style={{ backgroundColor: "var(--bg-surface-soft)" }} />
            <div className="h-11 w-36 animate-pulse rounded-xl" style={{ backgroundColor: "var(--bg-surface-soft)" }} />
          </div>
          <div className="h-52 animate-pulse rounded-3xl border" style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }} />
        </div>
      </AppShell>
    );
  }

  const initials = user.profile.fullName
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const currentLangLabel =
    LANGUAGE_OPTIONS.find((l) => l.id === language)?.displayLabel || "English";

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl font-extrabold sm:text-3xl">{t("profile.pageTitle")}</h1>
          <Link
            href="/settings"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            {t("profile.editInSettings")}
          </Link>
        </div>

        <section
          className="rounded-3xl border p-7"
          style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex flex-wrap items-center gap-5">
            {user.profile.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={user.profile.avatarUrl}
                alt={`${user.profile.fullName} profile photo`}
                referrerPolicy="no-referrer"
                className="h-20 w-20 rounded-3xl object-cover"
              />
            ) : (
              <div
                className="flex h-20 w-20 items-center justify-center rounded-3xl text-2xl font-extrabold"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                {initials}
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-2xl font-bold">{user.profile.fullName}</h2>
                <SeasonBadge season={activeSeason} />
                <span
                  className="rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize"
                  style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
                >
                  {t("profile.authLabel", { provider: user.authProvider })}
                </span>
              </div>
              <p className="mt-1 flex items-center gap-1.5 text-sm" style={{ color: "var(--text-secondary)" }}>
                <Mail className="h-4 w-4" aria-hidden="true" />
                {user.email}
                {user.emailVerified && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-800">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    {t("common.verified")}
                  </span>
                )}
              </p>
              <p className="mt-1 flex items-center gap-1.5 text-xs" style={{ color: "var(--text-muted)" }}>
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                {t("profile.timezonePrefix", { tz: user.profile.timezone })}
                {user.profile.locationLabel ? ` · ${user.profile.locationLabel}` : ""}
                {" · "}
                {t("profile.languageLabel", { language: currentLangLabel })}
              </p>
            </div>
          </div>

          {user.profile.bio && (
            <p className="mt-5 rounded-2xl border p-4 text-sm" style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}>
              {user.profile.bio}
            </p>
          )}
        </section>
      </div>
    </AppShell>
  );
}
