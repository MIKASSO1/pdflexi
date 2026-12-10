// One palette for the whole shell. Components read from here instead of
// recreating light/dark colours inline, so a future redesign touches one file.
//
// `colors` holds the structural colours that appear all over the app: the brand
// purple, the hairline border, the card surface, the near-black text, the blue
// action and white. They are the same values the palette already uses, named once.

export type ThemeVariant = "light" | "dark";

export const colors = {
  brand: "#7C3AED",
  brandSoft: "#F5F3FF",
  blue: "#2563EB",
  border: "#E5E7EB",
  surface: "#F3F4F6",
  surfaceAlt: "#F5F5F7",
  text: "#111111",
  muted: "#6B7280",
  dark: "#0F0F14",
  white: "#FFFFFF",
  danger: "#DC2626",
  success: "#15803D",
} as const;

export type ColorToken = keyof typeof colors;

export function tokenColor(token: ColorToken): string {
  return colors[token];
}

export function getPalette(theme: ThemeVariant) {
  const sun = theme === "light";
  // The two themes are exact opposites:
  //   Sun  — dark header and page frame, light side rails and light workspace.
  //   Moon — light header and page frame, dark side rails and dark workspace.
  const isCanvasSun = sun;
  return {
    isSun: sun,
    isCanvasSun,
    headerBg: sun ? colors.dark : colors.white,
    headerBorder: sun ? "rgba(255,255,255,0.10)" : colors.border,
    outerBg: sun ? colors.dark : colors.white,
    sideBg: sun ? colors.white : colors.dark,
    sideBorder: sun ? colors.border : "rgba(255,255,255,0.10)",
    sideText: sun ? colors.text : colors.white,
    sideMuted: sun ? "#374151" : "#9CA3AF",
    sideFaint: sun ? "#4B5563" : "#9CA3AF",
    sideCard: sun ? colors.surface : "rgba(255,255,255,0.06)",
    sideCardBorder: sun ? colors.border : "rgba(255,255,255,0.12)",
    middleBg: sun ? colors.white : colors.dark,
    middleText: sun ? colors.text : "white",
    middleMuted: sun ? "#374151" : "rgba(255,255,255,0.6)",
    middleCard: sun ? "#E9EBEE" : "#18181E",
    middleCardBorder: sun ? colors.border : "rgba(255,255,255,0.06)",
    middleFaint: sun ? "#4B5563" : "rgba(255,255,255,0.45)",
  };
}
