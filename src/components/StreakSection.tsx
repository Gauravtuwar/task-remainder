"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Flame, Gem, RotateCcw, ShieldCheck, Snowflake, X } from "lucide-react";
import type {
  GemTransactionRecord,
  UserGemsRecord,
  UserStreakRecord,
} from "@/types/seasona";
import { resolveDeviceTimeZone } from "@/lib/dates";
import { formatLocalizedNumber } from "@/lib/i18n";
import { playStreakCelebrationSound } from "@/lib/sound";
import { useSeasona } from "./SeasonaProvider";

export interface InitialStreakPayload {
  streak: UserStreakRecord;
  gems?: UserGemsRecord;
  gemTransactions?: GemTransactionRecord[];
  streakFreezeCost?: number;
  razorpayConfigured: boolean;
  localUnfreezeAllowed?: boolean;
}

export function StreakSection({
  refreshKey,
  initialData,
}: {
  refreshKey: number;
  initialData?: InitialStreakPayload | null;
}) {
  const { user, showToast, language, t } = useSeasona();
  const tz = resolveDeviceTimeZone(user?.profile.timezone);
  const [streak, setStreak] = useState<UserStreakRecord | null>(
    () => initialData?.streak ?? null,
  );
  const [gems, setGems] = useState<UserGemsRecord | null>(
    () => initialData?.gems ?? null,
  );
  const [gemTransactions, setGemTransactions] = useState<GemTransactionRecord[]>(
    () => initialData?.gemTransactions ?? [],
  );
  const [streakFreezeCost, setStreakFreezeCost] = useState(
    () => initialData?.streakFreezeCost ?? 10,
  );
  const [razorpayConfigured, setRazorpayConfigured] = useState(
    () => Boolean(initialData?.razorpayConfigured),
  );
  const [localUnfreezeAllowed, setLocalUnfreezeAllowed] = useState(
    () => Boolean(initialData?.localUnfreezeAllowed),
  );
  const [busy, setBusy] = useState(false);
  const [celebrationLabel, setCelebrationLabel] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const gemsDialogRef = useRef<HTMLDialogElement | null>(null);
  const prevDoneRef = useRef<boolean | null>(
    initialData ? initialData.streak.completedTodayCount >= 1 : null,
  );
  const prevStreakRef = useRef<number | null>(
    initialData ? initialData.streak.currentStreak : null,
  );
  const celebrateTimerRef = useRef<number | null>(null);
  const skippedInitialFetchRef = useRef<boolean>(Boolean(initialData));

  const triggerStreakCelebration = useCallback(
    (label: string) => {
      if (celebrateTimerRef.current) {
        window.clearTimeout(celebrateTimerRef.current);
      }
      setCelebrationLabel(label);
      celebrateTimerRef.current = window.setTimeout(() => {
        setCelebrationLabel(null);
      }, 2200);
      if (user?.preferences.soundEnabled ?? true) {
        playStreakCelebrationSound(user?.preferences.soundVolume ?? 70);
      }
    },
    [user?.preferences.soundEnabled, user?.preferences.soundVolume],
  );

  useEffect(() => {
    return () => {
      if (celebrateTimerRef.current) {
        window.clearTimeout(celebrateTimerRef.current);
      }
    };
  }, []);

  const loadStreak = useCallback(async () => {
    try {
      const res = await fetch(`/api/streak?tz=${encodeURIComponent(tz)}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        streak: UserStreakRecord;
        gems?: UserGemsRecord;
        gemTransactions?: GemTransactionRecord[];
        streakFreezeCost?: number;
        razorpayConfigured: boolean;
        localUnfreezeAllowed?: boolean;
      };
      const nextDoneToday = data.streak.completedTodayCount >= 1;
      const gainedTodayGoal =
        prevDoneRef.current === false && nextDoneToday && !data.streak.isFrozen;
      const gainedStreakCount =
        prevStreakRef.current !== null &&
        data.streak.currentStreak > prevStreakRef.current &&
        !data.streak.isFrozen;

      if (gainedTodayGoal || gainedStreakCount) {
        triggerStreakCelebration(
          data.streak.currentStreak > 0
            ? t("streak.streakCelebrationDay", {
                count: formatLocalizedNumber(language, data.streak.currentStreak),
              })
            : t("streak.streakCelebrationOne"),
        );
      }

      prevDoneRef.current = nextDoneToday;
      prevStreakRef.current = data.streak.currentStreak;

      setStreak(data.streak);
      if (data.gems) setGems(data.gems);
      if (data.gemTransactions) setGemTransactions(data.gemTransactions);
      if (data.streakFreezeCost) setStreakFreezeCost(data.streakFreezeCost);
      setRazorpayConfigured(Boolean(data.razorpayConfigured));
      setLocalUnfreezeAllowed(Boolean(data.localUnfreezeAllowed));
    } catch {
      // ignore offline
    }
  }, [tz, triggerStreakCelebration, language, t]);

  useEffect(() => {
    if (skippedInitialFetchRef.current && refreshKey === 0) {
      skippedInitialFetchRef.current = false;
      return;
    }
    const t = setTimeout(() => {
      void loadStreak();
    }, 0);
    return () => clearTimeout(t);
  }, [loadStreak, refreshKey]);

  const handleUnfreeze = async (paymentMethod?: "gems" | "local_dev") => {
    setBusy(true);
    try {
      const res = await fetch("/api/streak/unfreeze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "unfreeze",
          timezone: tz,
          ...(paymentMethod ? { paymentMethod } : {}),
        }),
      });
      const data = (await res.json()) as {
        message?: string;
        error?: string;
        streak?: UserStreakRecord;
      };
      if (!res.ok) {
        showToast(data.error || "Unable to unfreeze streak.");
        return;
      }
      if (data.streak) {
        prevDoneRef.current = data.streak.completedTodayCount >= 1;
        prevStreakRef.current = data.streak.currentStreak;
        setStreak(data.streak);
      }
      dialogRef.current?.close();
      triggerStreakCelebration("Streak Unfrozen!");
      showToast(data.message || "Streak unfrozen!");
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/streak/unfreeze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset", timezone: tz }),
      });
      const data = (await res.json()) as {
        message?: string;
        streak?: UserStreakRecord;
      };
      if (res.ok && data.streak) {
        setStreak(data.streak);
        dialogRef.current?.close();
        showToast(data.message || "Streak reset to 0.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleBuyFreeze = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/gems", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "buy_streak_freeze" }),
      });
      const data = (await res.json()) as {
        message?: string;
        error?: string;
        gems?: UserGemsRecord;
        streak?: UserStreakRecord;
        transactions?: GemTransactionRecord[];
      };
      if (!res.ok) {
        showToast(data.error || "Unable to purchase Streak Freeze.");
        return;
      }
      if (data.gems) setGems(data.gems);
      if (data.streak) setStreak(data.streak);
      if (data.transactions) setGemTransactions(data.transactions);
      showToast(data.message || "Streak Freeze purchased!");
    } finally {
      setBusy(false);
    }
  };

  if (!streak) {
    return (
      <section
        aria-hidden="true"
        className="min-h-[148px] animate-pulse rounded-2xl border p-5"
        style={{
          backgroundColor: "var(--bg-surface-soft)",
          borderColor: "var(--border-subtle)",
        }}
      />
    );
  }

  const isFrozen = streak.isFrozen;
  const doneToday = streak.completedTodayCount >= 1;

  return (
    <section
      aria-label="Daily Fire Streak"
      className="rounded-2xl border p-5"
      style={{
        backgroundColor: isFrozen ? "#f0f7ff" : "var(--bg-surface)",
        borderColor: isFrozen ? "#60a5fa" : "var(--border-subtle)",
        boxShadow: "var(--shadow-card)",
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div
            className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
              celebrationLabel
                ? "streak-flame-celebrate"
                : doneToday && !isFrozen
                  ? "streak-flame-active"
                  : ""
            }`}
            style={{
              backgroundColor: isFrozen ? "#dbeafe" : "var(--accent-soft)",
              color: isFrozen ? "#1d4ed8" : "var(--accent)",
            }}
          >
            {celebrationLabel && (
              <span
                role="status"
                className="streak-pop-badge pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-extrabold shadow-sm"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-contrast)",
                }}
              >
                {celebrationLabel}
              </span>
            )}
            {isFrozen ? (
              <Snowflake className="h-6 w-6" aria-hidden="true" />
            ) : (
              <Flame className="h-6 w-6" aria-hidden="true" />
            )}
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold">
                {isFrozen
                  ? t("streak.frozenTitle", {
                      count: formatLocalizedNumber(language, streak.currentStreak),
                    })
                  : t("streak.fireStreakLabel", {
                      count: formatLocalizedNumber(language, streak.currentStreak),
                    })}
              </h2>
              <span
                className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                style={{
                  backgroundColor: isFrozen
                    ? "#dbeafe"
                    : doneToday
                      ? "var(--badge-success-bg)"
                      : "var(--badge-warn-bg)",
                  color: isFrozen
                    ? "#1e40af"
                    : doneToday
                      ? "var(--badge-success-text)"
                      : "var(--badge-warn-text)",
                }}
              >
                {isFrozen
                  ? t("streak.frozenBadge", { date: streak.frozenDate || "" })
                  : doneToday
                    ? t("streak.doneTasksFraction", {
                        count: formatLocalizedNumber(language, streak.completedTodayCount),
                      })
                    : t("streak.zeroTasksFraction")}
              </span>
            </div>

            <p className="mt-1 text-xs sm:text-sm" style={{ color: "var(--text-secondary)" }}>
              {isFrozen
                ? t("streak.frozenDesc", {
                    date: streak.frozenDate || "",
                    fine: streak.fineAmountInr,
                    count: formatLocalizedNumber(language, streak.currentStreak),
                  })
                : doneToday
                  ? t("streak.doneTodayGoal")
                  : t("streak.completeOnePrompt")}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {gems && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => gemsDialogRef.current?.showModal()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold"
                style={{
                  backgroundColor: "var(--bg-surface-soft)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
                title={t("streak.gemsModalTitle")}
              >
                <Gem className="h-4 w-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
                <span>
                  {t("streak.gemsLabel", {
                    count: formatLocalizedNumber(language, gems.balance),
                  })}
                </span>
                {streak.streakFreezesOwned > 0 && (
                  <span
                    className="inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px]"
                    style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                  >
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                    {formatLocalizedNumber(language, streak.streakFreezesOwned)}
                  </span>
                )}
              </button>
              <button
                type="button"
                disabled={busy || gems.balance < streakFreezeCost}
                onClick={handleBuyFreeze}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
                style={{ borderColor: "var(--border-subtle)" }}
                title={t("streak.protectionFreezesHint", { cost: streakFreezeCost })}
              >
                <Snowflake className="h-3.5 w-3.5" aria-hidden="true" />
                {t("streak.buyFreezeBtn", { cost: streakFreezeCost })}
              </button>
            </div>
          )}

          <div className="text-right text-xs">
            <p className="font-semibold" style={{ color: "var(--text-primary)" }}>
              {t("streak.bestDays", {
                count: formatLocalizedNumber(language, streak.longestStreak),
              })}
            </p>
            <p style={{ color: "var(--text-muted)" }}>
              {t("streak.finesRecorded", { amount: streak.totalFinesPaidInr })}
            </p>
          </div>

          {isFrozen && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => dialogRef.current?.showModal()}
                className="min-h-[42px] rounded-xl px-4 py-2 text-xs font-bold shadow-sm"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
              >
                {t("streak.unfreezeAction", { fine: streak.fineAmountInr })}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleReset}
                className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border px-3 py-2 text-xs font-semibold"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                {t("streak.resetStreak")}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Unfreeze ₹5 Fine Confirmation Dialog */}
      <dialog
        ref={dialogRef}
        aria-labelledby="unfreeze-dialog-title"
        className="m-auto w-[min(92vw,440px)] rounded-2xl border p-6 shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
          color: "var(--text-primary)",
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
            >
              <Flame className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="unfreeze-dialog-title" className="text-lg font-bold">
                {t("streak.unfreezeDialogTitle", { fine: streak.fineAmountInr })}
              </h2>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                {t("streak.unfreezeDialogSub", {
                  count: formatLocalizedNumber(language, streak.currentStreak),
                })}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={t("common.close")}
            className="rounded-lg p-1.5"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          {t("streak.frozenDesc", {
            date: streak.frozenDate || "",
            fine: streak.fineAmountInr,
            count: formatLocalizedNumber(language, streak.currentStreak),
          })}
        </p>

        <div className="mt-6 flex flex-wrap justify-end gap-2.5">
          <button
            type="button"
            autoFocus
            onClick={() => dialogRef.current?.close()}
            className="min-h-[42px] rounded-xl border px-4 text-sm font-semibold"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            {t("common.cancel")}
          </button>
          {!razorpayConfigured && (
            <button
              type="button"
              disabled={busy || (gems?.balance ?? 0) < streakFreezeCost}
              onClick={() => handleUnfreeze("gems")}
              className="min-h-[42px] rounded-xl px-4 text-sm font-semibold disabled:opacity-50"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
            >
              {busy
                ? t("streak.unfreezing")
                : t("streak.payWithGems", { cost: streakFreezeCost })}
            </button>
          )}
          {!razorpayConfigured && localUnfreezeAllowed && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleUnfreeze("local_dev")}
              className="min-h-[42px] rounded-xl border px-4 text-sm font-semibold"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              {busy
                ? t("streak.unfreezing")
                : t("streak.payLocalDev", { fine: streak.fineAmountInr })}
            </button>
          )}
        </div>
      </dialog>
      {/* Gems Balance & Transaction History Dialog */}
      <dialog
        ref={gemsDialogRef}
        aria-labelledby="gems-dialog-title"
        className="m-auto w-[min(92vw,480px)] rounded-2xl border p-6 shadow-2xl"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
          color: "var(--text-primary)",
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
            >
              <Gem className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="gems-dialog-title" className="text-lg font-bold">
                {t("streak.gemsModalTitle")}
              </h2>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                {t("streak.gemsWalletRates")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => gemsDialogRef.current?.close()}
            aria-label={t("common.close")}
            className="rounded-lg p-1.5"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {gems && (
          <div className="mt-4 grid grid-cols-3 gap-2.5 text-center text-xs">
            <div className="rounded-xl border p-2.5" style={{ borderColor: "var(--border-subtle)" }}>
              <p style={{ color: "var(--text-muted)" }}>{t("streak.gemsBalanceLabel")}</p>
              <p className="mt-0.5 text-lg font-extrabold">{formatLocalizedNumber(language, gems.balance)}</p>
            </div>
            <div className="rounded-xl border p-2.5" style={{ borderColor: "var(--border-subtle)" }}>
              <p style={{ color: "var(--text-muted)" }}>{t("streak.gemsEarnedLabel")}</p>
              <p className="mt-0.5 text-lg font-extrabold text-green-700">+{formatLocalizedNumber(language, gems.totalEarned)}</p>
            </div>
            <div className="rounded-xl border p-2.5" style={{ borderColor: "var(--border-subtle)" }}>
              <p style={{ color: "var(--text-muted)" }}>{t("streak.gemsSpentLabel")}</p>
              <p className="mt-0.5 text-lg font-extrabold">-{formatLocalizedNumber(language, gems.totalSpent)}</p>
            </div>
          </div>
        )}

        <div className="mt-4 flex items-center justify-between rounded-xl border p-3 text-xs" style={{ backgroundColor: "var(--bg-surface-soft)", borderColor: "var(--border-subtle)" }}>
          <div>
            <p className="font-bold">
              {t("streak.protectionFreezesTitle", {
                count: formatLocalizedNumber(language, streak.streakFreezesOwned),
              })}
            </p>
            <p style={{ color: "var(--text-muted)" }}>
              {t("streak.protectionFreezesHint", { cost: streakFreezeCost })}
            </p>
          </div>
          <button
            type="button"
            disabled={busy || !gems || gems.balance < streakFreezeCost}
            onClick={handleBuyFreeze}
            className="shrink-0 rounded-xl px-3 py-2 text-xs font-bold disabled:opacity-50"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
          >
            {t("streak.buyShortBtn", { cost: streakFreezeCost })}
          </button>
        </div>

        <h2 className="mt-4 text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
          {t("streak.recentTransactions")}
        </h2>
        {gemTransactions.length === 0 ? (
          <p className="mt-2 text-xs" style={{ color: "var(--text-muted)" }}>
            {t("streak.noTransactions")}
          </p>
        ) : (
          <ul className="mt-2 max-h-52 space-y-2 overflow-y-auto text-xs">
            {gemTransactions.map((tx) => (
              <li
                key={tx.id}
                className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <span className="truncate">{tx.description}</span>
                <span
                  className={`shrink-0 font-bold ${tx.delta >= 0 ? "text-green-700" : "text-amber-700"}`}
                >
                  {tx.delta >= 0 ? `+${tx.delta}` : tx.delta}
                </span>
              </li>
            ))}
          </ul>
        )}
      </dialog>
    </section>
  );
}
