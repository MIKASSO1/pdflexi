// The translation entry point. `t(key)` answers in the active locale, falls back
// to English when a locale is missing a value, and to the key itself when nothing
// carries it — so a half-translated catalogue never renders an empty label.
//
// Remaining inline strings will be migrated progressively.
// Use t() for all new strings added from this commit forward.

import { useSyncExternalStore } from "react";
import { ar } from "./locales/ar.ts";
import { en } from "./locales/en.ts";
import { fr } from "./locales/fr.ts";
import { applyDirection, directionOf, isRtl } from "./rtl.ts";
import {
  isLocale,
  LOCALES,
  type Direction,
  type Locale,
  type Messages,
  type TranslationKey,
  type Vars,
} from "./types.ts";

export const DEFAULT_LOCALE: Locale = "en";

const CATALOGUES: Record<Locale, Messages> = { en, ar, fr };

let activeLocale: Locale = DEFAULT_LOCALE;

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

export function getLocale(): Locale {
  return activeLocale;
}

export function setLocale(next: Locale): Locale {
  if (!isLocale(next) || next === activeLocale) return activeLocale;
  activeLocale = next;
  notify();
  return activeLocale;
}

export function resolveLocale(value: string | null | undefined): Locale {
  return isLocale(value) ? value : activeLocale;
}

export function messagesFor(locale: Locale): Messages {
  return CATALOGUES[locale] ?? CATALOGUES[DEFAULT_LOCALE];
}

function interpolate(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}

export function t(
  key: TranslationKey,
  locale: Locale = activeLocale,
  vars?: Vars,
): string {
  const value = messagesFor(locale)[key] ?? messagesFor(DEFAULT_LOCALE)[key];
  return interpolate(value ?? key, vars);
}

export function hasKey(key: string): key is TranslationKey {
  return Object.prototype.hasOwnProperty.call(en, key);
}

export function translationKeys(): TranslationKey[] {
  return Object.keys(en) as TranslationKey[];
}

export type Translation = {
  t: (key: TranslationKey, vars?: Vars) => string;
  locale: Locale;
  setLocale: (next: Locale) => Locale;
  direction: Direction;
  isRtl: boolean;
  availableLocales: readonly Locale[];
};

// The React binding. Components read the active locale through this hook so a
// language switch re-renders them; no context is needed because there is one
// catalogue set for the whole app.
export function useTranslation(): Translation {
  const locale = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getLocale,
    () => DEFAULT_LOCALE,
  );
  return {
    t: (key, vars) => t(key, locale, vars),
    locale,
    setLocale,
    direction: directionOf(locale),
    isRtl: isRtl(locale),
    availableLocales: LOCALES,
  };
}

export { applyDirection, directionOf, isRtl };
export { LOCALES };
export type { Locale, Messages, TranslationKey, Vars };
