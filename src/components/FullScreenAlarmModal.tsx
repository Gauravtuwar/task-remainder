"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlarmClock,
  Check,
  Clock,
  ExternalLink,
  Maximize2,
  Vibrate,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { AlarmRecord } from "@/types/seasona";
import { alarmAudioPlayer } from "@/lib/alarm-audio";
import {
  isVibrationSupported,
  startAlarmVibration,
  stopAlarmVibration,
  triggerDismissHaptic,
  triggerSnoozeHaptic,
} from "@/lib/haptics";
import { useSeasona } from "./SeasonaProvider";
import { WakeUpRooster } from "./WakeUpRooster";

export function FullScreenAlarmModal({
  alarm,
  reducedMotion = false,
  onSnooze,
  onDismiss,
  onCloseComplete,
}: {
  alarm: AlarmRecord;
  reducedMotion?: boolean;
  onSnooze: (minutes: 5 | 10) => Promise<void> | void;
  onDismiss: () => Promise<void> | void;
  onCloseComplete: () => void;
}) {
  const { locale, t } = useSeasona();
  const [clockNow, setClockNow] = useState<Date>(() => new Date());
  const [modalStatus, setModalStatus] = useState<"ringing" | "dismissed" | "snoozed">(
    "ringing",
  );
  const [busy, setBusy] = useState(false);
  const [isAudioLoading, setIsAudioLoading] = useState(true);
  const [audioMutedByPolicy, setAudioMutedByPolicy] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioErrorMessage, setAudioErrorMessage] = useState<string | null>(null);
  const [vibratingActive, setVibratingActive] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const modalRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = modalRef.current;
    if (!container) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    container.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    container.addEventListener("keydown", handleKeyDown);
    return () => {
      container.removeEventListener("keydown", handleKeyDown);
      prevFocused?.focus?.();
    };
  }, []);

  // Live clock tick
  useEffect(() => {
    const t = setInterval(() => setClockNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // Attempt browser Fullscreen API safely + start ringtone & vibration on mount
  useEffect(() => {
    let mounted = true;
    const enterFullscreenSafely = async () => {
      try {
        if (
          typeof document !== "undefined" &&
          document.documentElement.requestFullscreen &&
          !document.fullscreenElement
        ) {
          await document.documentElement.requestFullscreen();
          if (mounted) setIsFullscreen(true);
        }
      } catch {
        // Browsers often require a recent click gesture for Fullscreen API; full-viewport fixed overlay remains active.
      }
    };
    void enterFullscreenSafely();

    void alarmAudioPlayer
      .play({
        ringtone: alarm.ringtone,
        customRingtoneUrl: alarm.customRingtoneUrl,
        loop: true,
        onError: (msg) => {
          if (!mounted) return;
          setIsAudioLoading(false);
          setIsPlayingAudio(false);
          setAudioMutedByPolicy(false);
          setAudioErrorMessage(msg);
        },
      })
      .then((res) => {
        if (!mounted) return;
        setIsAudioLoading(false);
        setIsPlayingAudio(res.playing);
        setAudioMutedByPolicy(res.blockedByAutoplay);
        setAudioErrorMessage(res.errorMessage || null);
      });

    const vibStarted = startAlarmVibration(alarm.vibrationEnabled);
    const vibInitTimer = setTimeout(() => {
      if (mounted) setVibratingActive(vibStarted);
    }, 0);

    return () => {
      mounted = false;
      clearTimeout(vibInitTimer);
      alarmAudioPlayer.stop();
      stopAlarmVibration();
      if (typeof document !== "undefined" && document.fullscreenElement) {
        void document.exitFullscreen().catch(() => undefined);
      }
    };
  }, [alarm.id, alarm.ringtone, alarm.customRingtoneUrl, alarm.vibrationEnabled]);

  const handleManualUnmute = async () => {
    setIsAudioLoading(true);
    setAudioErrorMessage(null);
    alarmAudioPlayer.unlock();
    const res = await alarmAudioPlayer.play({
      ringtone: alarm.ringtone,
      customRingtoneUrl: alarm.customRingtoneUrl,
      loop: true,
      onError: (msg) => {
        setIsAudioLoading(false);
        setIsPlayingAudio(false);
        setAudioMutedByPolicy(false);
        setAudioErrorMessage(msg);
      },
    });
    setIsAudioLoading(false);
    setIsPlayingAudio(res.playing);
    setAudioMutedByPolicy(res.blockedByAutoplay);
    setAudioErrorMessage(res.errorMessage || null);
  };

  const handleToggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      }
    } catch {
      // ignore unsupported fullscreen rejection
    }
  };

  const handleSnoozeClick = async (minutes: 5 | 10) => {
    if (busy) return;
    setBusy(true);
    alarmAudioPlayer.stop();
    triggerSnoozeHaptic(alarm.vibrationEnabled);
    setVibratingActive(false);
    setIsAudioLoading(false);
    setIsPlayingAudio(false);
    setAudioMutedByPolicy(false);
    setModalStatus("snoozed");
    try {
      await onSnooze(minutes);
      setTimeout(onCloseComplete, 650);
    } finally {
      setBusy(false);
    }
  };

  const handleDismissClick = async () => {
    if (busy) return;
    setBusy(true);
    alarmAudioPlayer.stop();
    triggerDismissHaptic(alarm.vibrationEnabled);
    setVibratingActive(false);
    setIsAudioLoading(false);
    setIsPlayingAudio(false);
    setAudioMutedByPolicy(false);
    setModalStatus("dismissed");
    try {
      await onDismiss();
      setTimeout(onCloseComplete, 650);
    } finally {
      setBusy(false);
    }
  };

  const timeFormatted = new Intl.DateTimeFormat(locale, {
    timeZone: alarm.timezone || undefined,
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(clockNow);
  const secondsStr = String(clockNow.getSeconds()).padStart(2, "0");
  const dateFormatted = new Intl.DateTimeFormat(locale, {
    timeZone: alarm.timezone || undefined,
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(clockNow);

  return (
    <div
      ref={modalRef}
      tabIndex={-1}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="fullscreen-alarm-title"
      className="fixed inset-0 z-[120] flex min-h-dvh w-screen flex-col justify-between overflow-y-auto px-4 py-5 sm:px-8 sm:py-8"
      style={{
        background:
          "radial-gradient(circle at 50% 25%, var(--accent-soft) 0%, var(--bg-canvas) 62%)",
        color: "var(--text-primary)",
      }}
    >
      {/* Top Status Bar */}
      <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <AlarmClock className="h-4 w-4" style={{ color: "var(--accent)" }} aria-hidden="true" />
          <span>{t("alarms.modalBrandBadge")}</span>
          {alarm.vibrationEnabled && isVibrationSupported() && vibratingActive && (
            <span className="inline-flex items-center gap-1 text-[11px]" style={{ color: "var(--accent)" }}>
              <Vibrate className="h-3.5 w-3.5" aria-hidden="true" />
              {t("alarms.vibrating")}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {audioMutedByPolicy ? (
            <button
              type="button"
              onClick={handleManualUnmute}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-xs font-bold shadow-sm"
              style={{ backgroundColor: "var(--accent)", color: "var(--accent-contrast)" }}
            >
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              {t("alarms.tapToPlaySound")}
            </button>
          ) : audioErrorMessage ? (
            <button
              type="button"
              onClick={handleManualUnmute}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3 text-xs font-bold"
              style={{
                backgroundColor: "var(--badge-warn-bg)",
                borderColor: "var(--danger)",
                color: "var(--danger)",
              }}
            >
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              {t("alarms.audioFailedRetry")}
            </button>
          ) : (
            <span
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold"
              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
            >
              {isPlayingAudio ? (
                <Volume2 className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} aria-hidden="true" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {isAudioLoading
                ? t("alarms.loadingAudio")
                : isPlayingAudio
                  ? alarm.ringtone === "custom" && alarm.customRingtoneName
                    ? t("alarms.playingCustom", { name: alarm.customRingtoneName })
                    : t("alarms.ringtoneActive")
                  : t("alarms.soundStopped")}
            </span>
          )}

          <button
            type="button"
            onClick={handleToggleFullscreen}
            aria-label={isFullscreen ? t("alarms.exitFullscreen") : t("alarms.enterFullscreen")}
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full border"
            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)" }}
          >
            <Maximize2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Main Wake-Up Clock & Animated Bird Centerpiece */}
      <div className="mx-auto my-auto flex w-full max-w-2xl flex-col items-center py-4 text-center">
        <WakeUpRooster status={modalStatus} reducedMotion={reducedMotion} />

        <p
          className="mt-4 text-xs font-bold uppercase tracking-widest sm:text-sm"
          style={{ color: "var(--text-muted)" }}
        >
          {dateFormatted}
        </p>

        <div
          className="mt-1 flex items-baseline justify-center gap-2 tabular-nums"
          style={{ fontFamily: "var(--font-display)" }}
        >
          <span className="text-5xl font-extrabold tracking-tight sm:text-7xl">
            {timeFormatted}
          </span>
          <span className="text-lg font-bold sm:text-2xl" style={{ color: "var(--text-muted)" }}>
            :{secondsStr}
          </span>
        </div>

        <h2
          id="fullscreen-alarm-title"
          className="mt-3 max-w-xl break-words text-2xl font-extrabold sm:text-3xl"
        >
          {alarm.title}
        </h2>

        {alarm.description && (
          <p
            className="mt-1.5 max-w-md text-sm sm:text-base"
            style={{ color: "var(--text-secondary)" }}
          >
            {alarm.description}
          </p>
        )}

        {modalStatus === "ringing" && audioMutedByPolicy && (
          <div
            role="status"
            className="mt-3 max-w-md rounded-xl border px-4 py-2.5 text-xs font-medium sm:text-sm"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--accent)",
              color: "var(--text-primary)",
            }}
          >
            {t("alarms.autoplayBlockedPrefix")}{" "}
            <button
              type="button"
              onClick={handleManualUnmute}
              className="font-extrabold underline"
              style={{ color: "var(--accent)" }}
            >
              {t("alarms.autoplayBlockedAction")}
            </button>
            .
          </div>
        )}

        {modalStatus === "ringing" && !audioMutedByPolicy && audioErrorMessage && (
          <div
            role="alert"
            className="mt-3 max-w-md rounded-xl border px-4 py-2.5 text-xs font-medium sm:text-sm"
            style={{
              backgroundColor: "var(--badge-warn-bg)",
              borderColor: "var(--danger)",
              color: "var(--danger)",
            }}
          >
            <p>{audioErrorMessage}</p>
            <button
              type="button"
              onClick={handleManualUnmute}
              className="mt-1.5 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--danger)",
                color: "var(--danger)",
              }}
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t("alarms.retryUploadedAudio")}
            </button>
          </div>
        )}

        {alarm.associatedTaskId && alarm.associatedTaskTitle && (
          <Link
            href="/tasks"
            onClick={() => {
              alarmAudioPlayer.stop();
              stopAlarmVibration();
            }}
            className="mt-4 inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold shadow-sm hover:opacity-90 sm:text-sm"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-strong)",
              color: "var(--accent)",
            }}
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            {t("alarms.openTask", { title: alarm.associatedTaskTitle })}
          </Link>
        )}
      </div>

      {/* Prominent Touch-Friendly Alarm Controls */}
      <div className="mx-auto w-full max-w-xl pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-2 gap-3">
          <button
            type="button"
            disabled={busy || modalStatus !== "ringing"}
            onClick={() => handleSnoozeClick(5)}
            className="flex min-h-[54px] items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-sm font-bold shadow-sm disabled:opacity-60 sm:text-base"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-strong)",
            }}
          >
            <Clock className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
            {t("alarms.snooze5")}
          </button>

          <button
            type="button"
            disabled={busy || modalStatus !== "ringing"}
            onClick={() => handleSnoozeClick(10)}
            className="flex min-h-[54px] items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-sm font-bold shadow-sm disabled:opacity-60 sm:text-base"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-strong)",
            }}
          >
            <Clock className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
            {t("alarms.snooze10")}
          </button>
        </div>

        <button
          type="button"
          disabled={busy || modalStatus !== "ringing"}
          onClick={handleDismissClick}
          className="mt-3 flex min-h-[58px] w-full items-center justify-center gap-2 rounded-2xl px-6 py-4 text-base font-extrabold shadow-lg disabled:opacity-60 sm:text-lg"
          style={{
            backgroundColor: "var(--accent)",
            color: "var(--accent-contrast)",
          }}
        >
          <Check className="h-5 w-5 sm:h-6 sm:w-6" aria-hidden="true" />
          {t("alarms.dismissAlarm")}
        </button>
      </div>
    </div>
  );
}
