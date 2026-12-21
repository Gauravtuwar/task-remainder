"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Pause, Play, VideoOff } from "lucide-react";
import type { SeasonId } from "@/types/seasona";
import { SEASON_THEMES } from "@/lib/seasons";

import { useSeasona } from "./SeasonaProvider";

export function BackgroundVideo({
  season,
  reducedMotion,
}: {
  season: SeasonId;
  reducedMotion: boolean;
}) {
  const pathname = usePathname();
  const { t } = useSeasona();
  const [paused, setPaused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [prefersReduced, setPrefersReduced] = useState(false);
  const [embedReady, setEmbedReady] = useState(false);

  const isAuthOrLanding =
    pathname === "/" ||
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/forgot-password") ||
    pathname.startsWith("/reset-password") ||
    pathname.startsWith("/verify-email");

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setPrefersReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);

    let idleId: number | null = null;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const isNarrow = window.innerWidth < 768;
    if (typeof win.requestIdleCallback === "function") {
      idleId = win.requestIdleCallback(() => setEmbedReady(true), { timeout: isNarrow ? 1800 : 1200 });
    } else {
      fallbackTimer = setTimeout(() => setEmbedReady(true), isNarrow ? 1400 : 850);
    }

    return () => {
      mq.removeEventListener("change", sync);
      if (idleId !== null && typeof win.cancelIdleCallback === "function") {
        win.cancelIdleCallback(idleId);
      }
      if (fallbackTimer !== null) clearTimeout(fallbackTimer);
    };
  }, []);

  const videoId = SEASON_THEMES[season].youtubeVideoId;
  const disabled = reducedMotion || prefersReduced || hidden;

  // YouTube embed with HD quality hint, muted autoplay, and seamless loop per active season
  const embedSrc = `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&mute=1&loop=1&playlist=${videoId}&controls=0&showinfo=0&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1&vq=hd1080&hd=1&enablejsapi=1`;

  return (
    <>
      {!disabled && !paused && embedReady && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        >
          <iframe
            key={videoId}
            title={`Ambient ${SEASON_THEMES[season].name} background video`}
            src={embedSrc}
            loading="lazy"
            allow="autoplay; encrypted-media; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            tabIndex={-1}
            className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 border-0"
            style={{
              width: "max(100vw, 177.78vh)",
              height: "max(100vh, 56.25vw)",
            }}
          />
          {/* Light seasonal tint over the video so the footage stays vivid and clear */}
          <div
            className="absolute inset-0 transition-colors duration-500"
            style={{
              backgroundColor: "var(--bg-canvas)",
              opacity: 0.18,
            }}
          />
        </div>
      )}

      {/* Accessible Pause/Hide control for auto-playing background video (WCAG 2.2.2) */}
      {!reducedMotion && !prefersReduced && (
        <div
          className={
            isAuthOrLanding
              ? "relative z-20 order-last mx-auto flex flex-wrap items-center justify-center gap-1.5 px-4 pb-6 sm:fixed sm:bottom-4 sm:left-4 sm:z-40 sm:m-0 sm:p-0"
              : "relative z-10 order-last mx-auto flex flex-wrap items-center justify-center gap-1.5 px-4 pb-24 lg:fixed lg:bottom-4 lg:left-4 lg:z-40 lg:m-0 lg:p-0"
          }
        >
          {!hidden && (
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? t("common.playVideo") : t("common.pauseVideo")}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm backdrop-blur-md"
              style={{
                backgroundColor: "var(--bg-nav)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            >
              {paused ? (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("common.playVideo")}
                </>
              ) : (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("common.pauseVideo")}
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setHidden((h) => !h)}
            aria-label={hidden ? t("common.showVideo") : t("common.hide")}
            className="inline-flex min-h-[36px] items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs font-semibold shadow-sm backdrop-blur-md"
            style={{
              backgroundColor: "var(--bg-nav)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <VideoOff className="h-3.5 w-3.5" aria-hidden="true" />
            {hidden ? t("common.showVideo") : t("common.hide")}
          </button>
        </div>
      )}
    </>
  );
}
