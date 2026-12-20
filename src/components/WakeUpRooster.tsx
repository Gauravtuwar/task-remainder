"use client";

import React, { useEffect, useState } from "react";

export type RoosterStage =
  | "sleeping"
  | "stirring"
  | "eyes_open"
  | "stretching"
  | "shaking"
  | "happy_crow"
  | "looping"
  | "dismissed"
  | "snoozed";

export function WakeUpRooster({
  status,
  reducedMotion = false,
}: {
  status: "ringing" | "dismissed" | "snoozed";
  reducedMotion?: boolean;
}) {
  const [stage, setStage] = useState<RoosterStage>(
    status === "dismissed" ? "dismissed" : status === "snoozed" ? "snoozed" : "sleeping",
  );

  useEffect(() => {
    if (status === "dismissed") {
      const t = setTimeout(() => setStage("dismissed"), 0);
      return () => clearTimeout(t);
    }
    if (status === "snoozed") {
      const t = setTimeout(() => setStage("snoozed"), 0);
      return () => clearTimeout(t);
    }

    if (reducedMotion) {
      const t = setTimeout(() => setStage("happy_crow"), 0);
      return () => clearTimeout(t);
    }

    const reset = setTimeout(() => setStage("sleeping"), 0);
    const timers: Array<ReturnType<typeof setTimeout>> = [
      reset,
      setTimeout(() => setStage("stirring"), 650),
      setTimeout(() => setStage("eyes_open"), 1350),
      setTimeout(() => setStage("stretching"), 2050),
      setTimeout(() => setStage("shaking"), 2800),
      setTimeout(() => setStage("happy_crow"), 3550),
      setTimeout(() => setStage("looping"), 4400),
    ];

    return () => {
      for (const t of timers) clearTimeout(t);
    };
  }, [status, reducedMotion]);

  const eyesClosed = stage === "sleeping" || stage === "snoozed";
  const sleepyEyes = stage === "stirring";
  const stretching = stage === "stretching";
  const shaking = stage === "shaking";
  const happyEnergetic = stage === "happy_crow" || stage === "looping";
  const dismissed = stage === "dismissed";

  return (
    <div className="relative flex flex-col items-center justify-center select-none">
      {/* Sunrise / Active Halo */}
      <div
        aria-hidden="true"
        className={`absolute h-44 w-44 rounded-full blur-xl transition-all duration-700 sm:h-52 sm:w-52 ${
          happyEnergetic && !reducedMotion ? "rooster-halo-pulse" : ""
        }`}
        style={{
          background: dismissed
            ? "radial-gradient(circle, rgba(16,185,129,0.34), transparent 72%)"
            : happyEnergetic
              ? "radial-gradient(circle, rgba(245,158,11,0.42), transparent 72%)"
              : "radial-gradient(circle, rgba(20,184,166,0.22), transparent 72%)",
        }}
      />

      {/* Original Morning Bird Illustration ("Sunny") */}
      <svg
        viewBox="0 0 220 220"
        className={`relative z-10 h-40 w-40 sm:h-48 sm:w-48 ${
          shaking && !reducedMotion
            ? "rooster-shake"
            : happyEnergetic && !reducedMotion
              ? "rooster-hop"
              : ""
        }`}
        role="img"
        aria-label={
          eyesClosed
            ? "Sleeping morning bird character"
            : dismissed
              ? "Happy awake bird giving checkmark signal"
              : "Energetic wake-up morning bird character"
        }
      >
        {/* Ground Shadow */}
        <ellipse
          cx="110"
          cy="196"
          rx={happyEnergetic ? 42 : 48}
          ry="8"
          fill="rgba(15, 23, 42, 0.14)"
        />

        {/* Tail Feathers */}
        <path
          d="M46 134 C24 114, 24 88, 44 82 C44 98, 54 112, 62 122 Z"
          fill="#0F766E"
        />
        <path
          d="M52 142 C26 132, 18 110, 34 100 C40 112, 50 124, 62 130 Z"
          fill="#14B8A6"
        />

        {/* Left Wing */}
        <g
          className={`transition-transform duration-300 ${
            stretching
              ? "-translate-x-2 -translate-y-4 -rotate-35"
              : happyEnergetic && !reducedMotion
                ? "rooster-wing-left"
                : ""
          }`}
          style={{ transformOrigin: "74px 128px" }}
        >
          <ellipse cx="64" cy="134" rx="20" ry="30" transform="rotate(18 64 134)" fill="#0D9488" />
          <ellipse cx="65" cy="136" rx="12" ry="20" transform="rotate(18 65 136)" fill="#2DD4BF" />
        </g>

        {/* Right Wing */}
        <g
          className={`transition-transform duration-300 ${
            stretching
              ? "translate-x-2 -translate-y-4 rotate-35"
              : happyEnergetic && !reducedMotion
                ? "rooster-wing-right"
                : ""
          }`}
          style={{ transformOrigin: "146px 128px" }}
        >
          <ellipse cx="156" cy="134" rx="20" ry="30" transform="rotate(-18 156 134)" fill="#0D9488" />
          <ellipse cx="155" cy="136" rx="12" ry="20" transform="rotate(-18 155 136)" fill="#2DD4BF" />
        </g>

        {/* Legs & Feet */}
        <path d="M94 172 L94 190 M84 190 L98 190" stroke="#F97316" strokeWidth="5" strokeLinecap="round" />
        <path d="M126 172 L126 190 M122 190 L136 190" stroke="#F97316" strokeWidth="5" strokeLinecap="round" />

        {/* Plump Friendly Bird Body */}
        <ellipse cx="110" cy="134" rx="46" ry="44" fill="#14B8A6" />
        {/* Warm Morning Belly Patch */}
        <ellipse cx="110" cy="142" rx="31" ry="29" fill="#FEF3C7" />

        {/* Head & Tilting Motion */}
        <g
          className="transition-transform duration-500"
          style={{
            transform:
              stage === "stirring"
                ? "rotate(-6deg)"
                : happyEnergetic
                  ? "translateY(-3px)"
                  : "none",
            transformOrigin: "110px 95px",
          }}
        >
          {/* Crest / Comb (3 Scallops) */}
          <path
            d="M92 52 C88 34, 102 30, 106 46 C110 26, 126 28, 122 48 C132 34, 144 44, 130 58 Z"
            fill={happyEnergetic ? "#EF4444" : "#F97316"}
          />

          {/* Face Circle */}
          <circle cx="110" cy="84" r="34" fill="#2DD4BF" />
          {/* Rosy Morning Cheeks */}
          <circle cx="88" cy="92" r="6" fill="#FDA4AF" opacity="0.7" />
          <circle cx="132" cy="92" r="6" fill="#FDA4AF" opacity="0.7" />

          {/* Eyes */}
          {eyesClosed ? (
            <>
              <path d="M90 80 Q97 87 104 80" fill="none" stroke="#134E4A" strokeWidth="3.5" strokeLinecap="round" />
              <path d="M116 80 Q123 87 130 80" fill="none" stroke="#134E4A" strokeWidth="3.5" strokeLinecap="round" />
            </>
          ) : sleepyEyes ? (
            <>
              <ellipse cx="97" cy="81" rx="7" ry="4" fill="#FFFFFF" />
              <circle cx="97" cy="81" r="2.6" fill="#0F172A" />
              <ellipse cx="123" cy="81" rx="7" ry="4" fill="#FFFFFF" />
              <circle cx="123" cy="81" r="2.6" fill="#0F172A" />
            </>
          ) : dismissed ? (
            <>
              <path d="M90 82 Q97 74 104 82" fill="none" stroke="#0F172A" strokeWidth="3.5" strokeLinecap="round" />
              <circle cx="123" cy="80" r="8" fill="#FFFFFF" />
              <circle cx="124" cy="79" r="4.5" fill="#0F172A" />
              <circle cx="126" cy="77" r="1.6" fill="#FFFFFF" />
            </>
          ) : (
            <>
              <circle cx="97" cy="80" r="8.5" fill="#FFFFFF" />
              <circle cx="98" cy="79" r="4.6" fill="#0F172A" />
              <circle cx="100" cy="77" r="1.7" fill="#FFFFFF" />
              <circle cx="123" cy="80" r="8.5" fill="#FFFFFF" />
              <circle cx="124" cy="79" r="4.6" fill="#0F172A" />
              <circle cx="126" cy="77" r="1.7" fill="#FFFFFF" />
            </>
          )}

          {/* Expressive Beak */}
          {happyEnergetic ? (
            <>
              <path d="M102 90 L118 90 L110 83 Z" fill="#FBBF24" />
              <path d="M103 91 L117 91 L110 104 Z" fill="#EA580C" />
              <ellipse cx="110" cy="94" rx="4" ry="3.5" fill="#991B1B" />
            </>
          ) : (
            <path d="M102 89 L118 89 L110 100 Z" fill="#F59E0B" />
          )}

          {/* Wattle */}
          <ellipse cx="110" cy="105" rx="4.5" ry="5.5" fill="#EF4444" />
        </g>

        {/* Sleeping Zzz vs Energetic Chirp Notes vs Dismissed Badge */}
        {eyesClosed && (
          <g className={reducedMotion ? "" : "rooster-float-z"}>
            <text x="150" y="54" fontSize="16" fontWeight="800" fill="#0F766E">
              Z
            </text>
            <text x="166" y="40" fontSize="12" fontWeight="700" fill="#14B8A6">
              z
            </text>
          </g>
        )}

        {happyEnergetic && (
          <g className={reducedMotion ? "" : "rooster-float-z"}>
            <text x="154" y="54" fontSize="20" fontWeight="800" fill="#F59E0B">
              ♪
            </text>
            <text x="46" y="52" fontSize="18" fontWeight="800" fill="#0D9488">
              ♫
            </text>
          </g>
        )}

        {dismissed && (
          <g>
            <circle cx="164" cy="54" r="14" fill="#10B981" />
            <path
              d="M158 54 L162 58 L171 49"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        )}
      </svg>

      {/* Stage Caption Pill */}
      <p
        className="mt-1 rounded-full border px-3 py-1 text-xs font-bold tracking-wide"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
          color: "var(--text-secondary)",
        }}
      >
        {stage === "sleeping"
          ? "Waking up..."
          : stage === "stirring"
            ? "Stretching awake..."
            : stage === "eyes_open"
              ? "Good morning!"
              : stage === "stretching"
                ? "Wings stretched!"
                : stage === "shaking"
                  ? "Ready to shine!"
                  : stage === "happy_crow" || stage === "looping"
                    ? "Rise & make today count!"
                    : stage === "snoozed"
                      ? "Snoozed — resting cleanly"
                      : "All set! Have a great day"}
      </p>
    </div>
  );
}
