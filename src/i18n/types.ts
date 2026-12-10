// The shape every locale file must follow. `en` is the reference catalogue, so a
// key that exists in English and not in Arabic or French is a type error in
// tests/locales parity, not a silent blank on screen.

import type { en } from "./locales/en.ts";

export const LOCALES = ["en", "ar", "fr"] as const;

export type Locale = (typeof LOCALES)[number];

export type Direction = "ltr" | "rtl";

export type TranslationKey = keyof typeof en;

export type Messages = Record<TranslationKey, string>;

export type Vars = Record<string, string | number>;

export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === "string" && (LOCALES as readonly string[]).includes(value)
  );
}
