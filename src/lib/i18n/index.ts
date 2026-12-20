import type { SeasonId, TaskPriority } from "../../types/seasona";
import { SEASON_THEMES } from "../seasons";
import { en, type TranslationDictionary } from "./en";
import { hi } from "./hi";
import { mr } from "./mr";
import {
  getLocaleTag,
  LANGUAGE_OPTIONS,
  LANGUAGE_STORAGE_KEY,
  normalizeAppLanguage,
  type AppLanguage,
} from "./types";

export {
  getLocaleTag,
  LANGUAGE_OPTIONS,
  LANGUAGE_STORAGE_KEY,
  normalizeAppLanguage,
};
export type { AppLanguage, TranslationDictionary };

const DICTIONARIES: Record<AppLanguage, TranslationDictionary> = {
  en,
  hi,
  mr,
};

type NestedKeyOf<T> = {
  [K in keyof T & string]: T[K] extends Record<string, string>
    ? `${K}.${keyof T[K] & string}`
    : K;
}[keyof T & string];

export type TranslationKey = NestedKeyOf<TranslationDictionary>;

export function getDictionary(language: AppLanguage): TranslationDictionary {
  return DICTIONARIES[language] || en;
}

export function translate(
  language: AppLanguage,
  key: TranslationKey | string,
  vars?: Record<string, string | number>,
): string {
  const dict = getDictionary(language);
  const [section, item] = key.split(".");
  let raw: string | undefined;

  if (section && item && section in dict) {
    const group = (dict as unknown as Record<string, Record<string, string>>)[section];
    raw = group?.[item];
  }
  if (!raw && section && item && section in en) {
    const fallbackGroup = (en as unknown as Record<string, Record<string, string>>)[section];
    raw = fallbackGroup?.[item];
  }
  let result = raw ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      result = result.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
    }
  }
  return result;
}

export function translateCategoryName(language: AppLanguage, categoryName: string): string {
  const systemKeys = en.categories as Record<string, string>;
  if (Object.prototype.hasOwnProperty.call(systemKeys, categoryName)) {
    return translate(language, `categories.${categoryName}`);
  }
  // Preserve user-created custom category names untouched
  return categoryName;
}

export function translatePriorityLabel(language: AppLanguage, priority: TaskPriority | string): string {
  const key = priority in en.priorities ? priority : "normal";
  return translate(language, `priorities.${key}`);
}

export function translateSeasonInfo(
  language: AppLanguage,
  season: SeasonId,
): { name: string; indianName: string; tagline: string } {
  if (language === "en") {
    return {
      name: SEASON_THEMES[season].name,
      indianName: SEASON_THEMES[season].indianName,
      tagline: SEASON_THEMES[season].tagline,
    };
  }
  return {
    name: translate(language, `seasons.${season}Name`),
    indianName: translate(language, `seasons.${season}Indian`),
    tagline: translate(language, `seasons.${season}Tagline`),
  };
}

export function translateDayName(language: AppLanguage, dayIndex: number, short = false): string {
  const fullKeys = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
  ] as const;
  const shortKeys = [
    "sunShort",
    "monShort",
    "tueShort",
    "wedShort",
    "thuShort",
    "friShort",
    "satShort",
  ] as const;
  const safeIdx = ((dayIndex % 7) + 7) % 7;
  return translate(language, `days.${short ? shortKeys[safeIdx] : fullKeys[safeIdx]}`);
}

export function formatLocalizedDate(
  language: AppLanguage,
  dateInput: Date | string | number,
  options?: Intl.DateTimeFormatOptions,
  timezone?: string,
): string {
  const dt = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(dt.getTime())) return String(dateInput);
  const locale = getLocaleTag(language);
  try {
    return new Intl.DateTimeFormat(locale, {
      ...(timezone ? { timeZone: timezone } : {}),
      ...options,
    }).format(dt);
  } catch {
    return dt.toLocaleDateString(locale);
  }
}

export function formatLocalizedNumber(language: AppLanguage, value: number): string {
  try {
    return new Intl.NumberFormat(getLocaleTag(language)).format(value);
  } catch {
    return String(value);
  }
}
