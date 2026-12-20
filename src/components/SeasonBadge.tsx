"use client";

"use client";

import React from "react";
import { CloudRain, Flower2, Snowflake, Sun } from "lucide-react";
import type { SeasonId } from "@/types/seasona";
import { translateSeasonInfo } from "@/lib/i18n";
import { useSeasona } from "./SeasonaProvider";

export function SeasonIcon({
  season,
  className = "h-4 w-4",
}: {
  season: SeasonId;
  className?: string;
}) {
  switch (season) {
    case "summer":
      return <Sun className={className} aria-hidden="true" />;
    case "monsoon":
      return <CloudRain className={className} aria-hidden="true" />;
    case "winter":
      return <Snowflake className={className} aria-hidden="true" />;
    case "spring":
      return <Flower2 className={className} aria-hidden="true" />;
  }
}

export function SeasonBadge({ season }: { season: SeasonId }) {
  const { language } = useSeasona();
  const meta = translateSeasonInfo(language, season);
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold"
      style={{
        backgroundColor: "var(--accent-soft)",
        borderColor: "var(--border-subtle)",
        color: "var(--accent)",
      }}
    >
      <SeasonIcon season={season} className="h-3.5 w-3.5" />
      <span>
        {meta.name} · {meta.indianName}
      </span>
    </span>
  );
}
