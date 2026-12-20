import type { AppLanguage } from "../../types/seasona";

export type { AppLanguage };

export interface LanguageOption {
  id: AppLanguage;
  label: string;
  nativeLabel: string;
  displayLabel: string;
  localeTag: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  {
    id: "en",
    label: "English",
    nativeLabel: "English",
    displayLabel: "English",
    localeTag: "en-US",
  },
  {
    id: "hi",
    label: "Hindi",
    nativeLabel: "हिन्दी",
    displayLabel: "हिन्दी (Hindi)",
    localeTag: "hi-IN",
  },
  {
    id: "mr",
    label: "Marathi",
    nativeLabel: "मराठी",
    displayLabel: "मराठी (Marathi)",
    localeTag: "mr-IN",
  },
];

export const LANGUAGE_STORAGE_KEY = "tasker_language";

export function normalizeAppLanguage(raw: unknown): AppLanguage {
  const val = String(raw || "en").trim().toLowerCase();
  if (val === "hi" || val === "mr") return val;
  return "en";
}

export function getLocaleTag(language: AppLanguage): string {
  return LANGUAGE_OPTIONS.find((l) => l.id === language)?.localeTag || "en-US";
}
