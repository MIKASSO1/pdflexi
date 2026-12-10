// Right-to-left support: the locales that read right to left, the `dir` value for
// a locale, and the one place that writes it onto a root element. Everything is
// pure except `applyDirection`, which takes the target so it can be tested
// without a DOM.

import type { Direction, Locale } from "./types.ts";

export const RTL_LOCALES = ["ar"] as const satisfies readonly Locale[];

export type RtlLocale = (typeof RTL_LOCALES)[number];

export function isRtl(locale: Locale): locale is RtlLocale {
  return (RTL_LOCALES as readonly Locale[]).includes(locale);
}

export function directionOf(locale: Locale): Direction {
  return isRtl(locale) ? "rtl" : "ltr";
}

export function dirAttribute(locale: Locale): { dir: Direction; lang: Locale } {
  return { dir: directionOf(locale), lang: locale };
}

export type DirectionTarget = {
  setAttribute: (name: string, value: string) => void;
};

export function applyDirection(
  locale: Locale,
  root: DirectionTarget | null = typeof document === "undefined"
    ? null
    : document.documentElement,
): Direction {
  const direction = directionOf(locale);
  if (root) {
    root.setAttribute("dir", direction);
    root.setAttribute("lang", locale);
  }
  return direction;
}
