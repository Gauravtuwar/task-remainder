"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Copy, Flame, Gem, Lock, Trophy, UserPlus, Users } from "lucide-react";
import type { FriendGroupRecord, FriendLeaderboardEntry } from "@/types/seasona";
import { formatLocalizedNumber } from "@/lib/i18n";
import { useSeasona } from "./SeasonaProvider";

export function SocialLeaderboardSection() {
  const { showToast, language, t } = useSeasona();
  const [referralCode, setReferralCode] = useState("");
  const [groups, setGroups] = useState<FriendGroupRecord[]>([]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [period, setPeriod] = useState<"daily" | "weekly" | "monthly">("weekly");
  const [entries, setEntries] = useState<FriendLeaderboardEntry[]>([]);
  const [newGroupName, setNewGroupName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [privacyBusy, setPrivacyBusy] = useState(false);

  const loadGroups = useCallback(async (preserveSelection = true) => {
    try {
      const res = await fetch("/api/social/groups", { cache: "no-store" });
      if (res.ok) {
        const d = (await res.json()) as {
          referralCode: string;
          groups: FriendGroupRecord[];
        };
        setReferralCode(d.referralCode || "");
        setGroups(d.groups || []);
        if (d.groups?.length > 0) {
          setSelectedGroupId((prev) => (preserveSelection && prev ? prev : d.groups[0].id));
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const loadLeaderboard = useCallback(async (groupId: string, p: "daily" | "weekly" | "monthly") => {
    if (!groupId) return;
    const res = await fetch(
      `/api/social/groups/${encodeURIComponent(groupId)}?period=${p}`,
      { cache: "no-store" },
    );
    if (res.ok) {
      const d = (await res.json()) as { entries: FriendLeaderboardEntry[] };
      setEntries(d.entries || []);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/social/groups", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((d: { referralCode: string; groups: FriendGroupRecord[] } | null) => {
        if (!active || !d) return;
        setReferralCode(d.referralCode || "");
        setGroups(d.groups || []);
        if (d.groups?.length > 0) {
          setSelectedGroupId((prev) => prev || d.groups[0].id);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedGroupId) return;
    let active = true;
    fetch(`/api/social/groups/${encodeURIComponent(selectedGroupId)}?period=${period}`, {
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((d: { entries: FriendLeaderboardEntry[] } | null) => {
        if (active && d) setEntries(d.entries || []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [selectedGroupId, period]);

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !newGroupName.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/social/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newGroupName.trim() }),
      });
      const d = (await res.json().catch(() => ({}))) as {
        group?: FriendGroupRecord;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        showToast(d.error || t("social.createErrorToast"));
        return;
      }
      setNewGroupName("");
      showToast(d.message || t("social.groupCreatedToast"));
      if (d.group) setSelectedGroupId(d.group.id);
      await loadGroups();
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoinGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !joinCode.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/social/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "join", code: joinCode.trim() }),
      });
      const d = (await res.json().catch(() => ({}))) as {
        group?: FriendGroupRecord;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        showToast(d.error || t("social.invalidCodeToast"));
        return;
      }
      setJoinCode("");
      showToast(d.message || t("social.groupJoinedToast"));
      if (d.group) setSelectedGroupId(d.group.id);
      await loadGroups();
    } finally {
      setSubmitting(false);
    }
  };

  const selectedGroup = groups.find((g) => g.id === selectedGroupId) || null;

  const togglePrivacy = async () => {
    if (!selectedGroup || privacyBusy) return;
    setPrivacyBusy(true);
    try {
      const res = await fetch(`/api/social/groups/${encodeURIComponent(selectedGroup.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareStats: !selectedGroup.myShareStats }),
      });
      if (!res.ok) {
        showToast(t("social.privacyErrorToast"));
        return;
      }
      showToast(
        !selectedGroup.myShareStats
          ? t("social.scoresVisible")
          : t("social.scoresPrivate"),
      );
      await loadGroups();
      await loadLeaderboard(selectedGroup.id, period);
    } finally {
      setPrivacyBusy(false);
    }
  };

  const copyText = async (val: string, label: string) => {
    try {
      await navigator.clipboard?.writeText(val);
      showToast(t("common.copied", { label }));
    } catch {
      showToast(t("common.loadErrorToast"));
    }
  };

    return (
      <div className="space-y-6">
        {/* Referral & Group Invite Controls */}
        <div className="grid gap-4 lg:grid-cols-3">
          <div
            className="rounded-2xl border p-4"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <p className="text-xs font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              {t("social.referralLabel")}
            </p>
            <div className="mt-2 flex items-center justify-between gap-2">
              <code className="rounded-lg px-2.5 py-1 text-sm font-bold" style={{ backgroundColor: "var(--bg-surface-soft)" }}>
                {referralCode || "—"}
              </code>
              {referralCode && (
                <button
                  type="button"
                  onClick={() => copyText(referralCode, t("social.referralLabel"))}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border px-3 text-xs font-semibold"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("common.copy")}
                </button>
              )}
            </div>
            <p className="mt-2 text-[11px]" style={{ color: "var(--text-muted)" }}>
              {t("social.referralHint")}
            </p>
          </div>

          <form
            onSubmit={handleCreateGroup}
            className="rounded-2xl border p-4"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <label htmlFor="new-group-name" className="text-xs font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              {t("social.createGroupLabel")}
            </label>
            <div className="mt-2 flex min-w-0 gap-2">
              <input
                id="new-group-name"
                type="text"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder={t("social.createGroupPlaceholder")}
                className="min-h-[40px] min-w-0 flex-1 rounded-xl border px-3 text-sm"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
              <button
                type="submit"
                disabled={submitting || !newGroupName.trim()}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl px-3.5 text-xs font-semibold disabled:opacity-50"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                <Users className="h-3.5 w-3.5" aria-hidden="true" />
                {t("common.create")}
              </button>
            </div>
          </form>

          <form
            onSubmit={handleJoinGroup}
            className="rounded-2xl border p-4"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <label htmlFor="join-group-code" className="text-xs font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              {t("social.joinGroupLabel")}
            </label>
            <div className="mt-2 flex min-w-0 gap-2">
              <input
                id="join-group-code"
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value)}
                placeholder={t("social.joinGroupPlaceholder")}
                className="min-h-[40px] min-w-0 flex-1 rounded-xl border px-3 text-sm uppercase"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
              <button
                type="submit"
                disabled={submitting || !joinCode.trim()}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border px-3.5 text-xs font-semibold disabled:opacity-50"
                style={{ borderColor: "var(--border-strong)" }}
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                {t("common.join")}
              </button>
            </div>
          </form>
        </div>

        {/* Group Selector + Leaderboard */}
        {loading ? (
          <div className="h-40 animate-pulse rounded-2xl" style={{ backgroundColor: "var(--bg-surface-soft)" }} />
        ) : groups.length === 0 ? (
          <div
            className="rounded-2xl border p-8 text-center"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <Trophy className="mx-auto h-8 w-8" style={{ color: "var(--accent)" }} aria-hidden="true" />
            <p className="mt-3 text-base font-bold">{t("social.noGroupsTitle")}</p>
            <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
              {t("social.noGroupsDesc")}
            </p>
          </div>
        ) : (
          <section
            className="rounded-2xl border p-5"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4" style={{ borderColor: "var(--border-subtle)" }}>
              <div className="flex flex-wrap items-center gap-2">
                {groups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setSelectedGroupId(g.id)}
                    className="min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-semibold"
                    style={{
                      backgroundColor:
                        g.id === selectedGroupId ? "var(--accent)" : "var(--bg-surface-soft)",
                      color:
                        g.id === selectedGroupId ? "var(--accent-contrast)" : "var(--text-secondary)",
                    }}
                  >
                    {g.name} ({formatLocalizedNumber(language, g.memberCount)})
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(["daily", "weekly", "monthly"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPeriod(p)}
                    className="min-h-[36px] rounded-lg border px-3 text-xs font-semibold capitalize"
                    style={{
                      backgroundColor: period === p ? "var(--accent-soft)" : "transparent",
                      borderColor: "var(--border-subtle)",
                      color: period === p ? "var(--accent)" : "var(--text-secondary)",
                    }}
                  >
                    {p === "daily"
                      ? t("social.periodDaily")
                      : p === "weekly"
                        ? t("social.periodWeekly")
                        : t("social.periodMonthly")}
                  </button>
                ))}
              </div>
            </div>

            {selectedGroup && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <span style={{ color: "var(--text-muted)" }}>{t("social.inviteCode")}:</span>
                  <code className="rounded px-2 py-0.5 font-bold" style={{ backgroundColor: "var(--bg-surface-soft)" }}>
                    {selectedGroup.inviteCode}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyText(selectedGroup.inviteCode, t("social.inviteCode"))}
                    className="font-semibold underline"
                    style={{ color: "var(--accent)" }}
                  >
                    {t("common.copy")}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={togglePrivacy}
                  className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold"
                  style={{ borderColor: "var(--border-subtle)" }}
                >
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  {selectedGroup.myShareStats ? t("social.scoresVisible") : t("social.scoresPrivate")}
                </button>
              </div>
            )}

            <div className="mt-4 space-y-2.5">
              {entries.map((entry) => (
                <div
                  key={entry.userId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5"
                  style={{
                    backgroundColor: entry.isCurrentUser ? "var(--accent-soft)" : "var(--bg-surface-soft)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="flex h-8 w-8 items-center justify-center rounded-full text-sm font-extrabold"
                      style={{ backgroundColor: "var(--bg-surface)", color: "var(--accent)" }}
                    >
                      #{formatLocalizedNumber(language, entry.rank)}
                    </span>
                    <div>
                      <p className="text-sm font-bold">
                        {entry.fullName} {entry.isCurrentUser ? "*" : ""}
                      </p>
                      <div className="mt-0.5 flex flex-wrap gap-1.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                        {entry.achievements.map((a) => (
                          <span
                            key={a}
                            className="rounded-full border px-2 py-0.5 font-medium"
                            style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-surface)" }}
                          >
                            {a}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-xs font-semibold">
                    <span>
                      {formatLocalizedNumber(language, entry.tasksCompleted)} {t("social.completedCol")}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Gem className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} aria-hidden="true" />
                      {formatLocalizedNumber(language, entry.gemsEarned)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Flame className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} aria-hidden="true" />
                      {formatLocalizedNumber(language, entry.currentStreak)}
                    </span>
                    <span className="rounded-lg px-2.5 py-1 font-extrabold" style={{ backgroundColor: "var(--bg-surface)" }}>
                      {formatLocalizedNumber(language, entry.score)} {t("social.scoreCol")}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    );
}
