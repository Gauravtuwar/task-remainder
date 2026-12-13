import type { SeasonCalendar, SeasonId } from "@/types/seasona";

export interface SeasonThemeMeta {
  id: SeasonId;
  name: string;
  indianName: string;
  tagline: string;
  greeting: string;
  description: string;
  accentHex: string;
  accentSoftHex: string;
  surfaceTint: string;
  youtubeVideoId: string;
  particleType: "sunbeams" | "raindrops" | "snowflakes" | "petals";
  badgeLabel: string;
}

export const SEASON_THEMES: Record<SeasonId, SeasonThemeMeta> = {
  summer: {
    id: "summer",
    name: "Summer",
    indianName: "Grishma",
    tagline: "Warm Sunlight & Fresh Energy",
    greeting: "Bright skies and warm focus await you today.",
    description:
      "Warm sunlight-inspired cream, peach, golden yellow, and amber tones crafted for energetic days.",
    accentHex: "#D96B27",
    accentSoftHex: "#FFF1DF",
    surfaceTint: "#FFFBF5",
    youtubeVideoId: "u_gD5ErXOvc",
    particleType: "sunbeams",
    badgeLabel: "Sunlit Rhythm",
  },
  monsoon: {
    id: "monsoon",
    name: "Monsoon",
    indianName: "Varsha",
    tagline: "Calm Rain & Quiet Clarity",
    greeting: "A peaceful, refreshing pace for steady progress.",
    description:
      "Soft slate blue, muted sage, cool mist, and aqua tones with subtle raindrops for calm focus.",
    accentHex: "#1E6F78",
    accentSoftHex: "#E3F3F5",
    surfaceTint: "#F4F9FA",
    youtubeVideoId: "bh8DnWarjR4",
    particleType: "raindrops",
    badgeLabel: "Rainy Calm",
  },
  winter: {
    id: "winter",
    name: "Winter",
    indianName: "Shishira",
    tagline: "Crisp Snow & Cozy Stillness",
    greeting: "Crisp, cozy mornings built for clear, unhurried days.",
    description:
      "Snow white, icy blue, soft lavender, and slate tones with gentle snowfall for serene clarity.",
    accentHex: "#3559B8",
    accentSoftHex: "#EAEFFF",
    surfaceTint: "#F7F9FF",
    youtubeVideoId: "nz7UGgr5epQ",
    particleType: "snowflakes",
    badgeLabel: "Cozy Frost",
  },
  spring: {
    id: "spring",
    name: "Spring",
    indianName: "Vasant",
    tagline: "Fresh Blossoms & Gentle Renewal",
    greeting: "Fresh momentum and gentle clarity to start anew.",
    description:
      "Pastel sage green, floral rose, soft cream, and lavender tones celebrating fresh beginnings.",
    accentHex: "#2F7D5B",
    accentSoftHex: "#E7F6EE",
    surfaceTint: "#F9FCF9",
    youtubeVideoId: "iKbrOiZJyH0",
    particleType: "petals",
    badgeLabel: "Fresh Bloom",
  },
};

export function resolveSeasonCalendar(
  calendar: SeasonCalendar,
  timezone?: string,
): Exclude<SeasonCalendar, "auto"> {
  if (calendar !== "auto") return calendar;
  if (timezone && (timezone.startsWith("Asia/Kolkata") || timezone.startsWith("Asia/Calcutta") || timezone.startsWith("Asia/Colombo") || timezone.startsWith("Asia/Kathmandu"))) {
    return "indian";
  }
  return "indian";
}

export function detectSeasonForDate(
  date: Date = new Date(),
  calendar: SeasonCalendar = "auto",
  timezone?: string,
): SeasonId {
  const effectiveCalendar =
    calendar === "auto"
      ? timezone && !timezone.startsWith("Asia/")
        ? timezone.startsWith("Australia/") || timezone.startsWith("Pacific/Auckland")
          ? "southern"
          : "northern"
        : "indian"
      : calendar;

  let month = date.getMonth() + 1;
  let day = date.getDate();

  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        month: "numeric",
        day: "numeric",
      }).formatToParts(date);
      const mPart = parts.find((p) => p.type === "month")?.value;
      const dPart = parts.find((p) => p.type === "day")?.value;
      if (mPart) month = Number(mPart);
      if (dPart) day = Number(dPart);
    } catch {
      // fall back to local Date
    }
  }

  if (effectiveCalendar === "indian") {
    if (month === 2 || month === 3) return "spring";
    if (month === 4 || month === 5 || (month === 6 && day <= 15)) return "summer";
    if ((month === 6 && day >= 16) || month === 7 || month === 8 || month === 9) {
      return "monsoon";
    }
    return "winter";
  }

  if (effectiveCalendar === "southern") {
    if (month === 12 || month === 1 || month === 2) return "summer";
    if (month >= 3 && month <= 5) return "monsoon";
    if (month >= 6 && month <= 8) return "winter";
    return "spring";
  }

  if ((month === 3 && day >= 20) || month === 4 || month === 5 || (month === 6 && day <= 20)) {
    return "spring";
  }
  if ((month === 6 && day >= 21) || month === 7 || month === 8 || (month === 9 && day <= 21)) {
    return "summer";
  }
  if ((month === 9 && day >= 22) || month === 10 || month === 11) {
    return "monsoon";
  }
  return "winter";
}
