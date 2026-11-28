// One palette for the whole shell. Components read from here instead of
// recreating light/dark colours inline, so a future redesign touches one file.

export type ThemeVariant = "light" | "dark";

export function getPalette(theme: ThemeVariant) {
  const sun = theme === "light";
  // The two themes are exact opposites:
  //   Sun  — dark header and page frame, light side rails and light workspace.
  //   Moon — light header and page frame, dark side rails and dark workspace.
  const isCanvasSun = sun;
  return {
    isSun: sun,
    isCanvasSun,
    headerBg: sun ? "#0F0F14" : "#FFFFFF",
    headerBorder: sun ? "rgba(255,255,255,0.10)" : "#E5E7EB",
    outerBg: sun ? "#0F0F14" : "#FFFFFF",
    sideBg: sun ? "#FFFFFF" : "#0F0F14",
    sideBorder: sun ? "#E5E7EB" : "rgba(255,255,255,0.10)",
    sideText: sun ? "#111111" : "#FFFFFF",
    sideMuted: sun ? "#374151" : "#9CA3AF",
    sideFaint: sun ? "#4B5563" : "#9CA3AF",
    sideCard: sun ? "#F3F4F6" : "rgba(255,255,255,0.06)",
    sideCardBorder: sun ? "#E5E7EB" : "rgba(255,255,255,0.12)",
    middleBg: sun ? "#FFFFFF" : "#0F0F14",
    middleText: sun ? "#111111" : "white",
    middleMuted: sun ? "#374151" : "rgba(255,255,255,0.6)",
    middleCard: sun ? "#E9EBEE" : "#18181E",
    middleCardBorder: sun ? "#E5E7EB" : "rgba(255,255,255,0.06)",
    middleFaint: sun ? "#4B5563" : "rgba(255,255,255,0.45)",
  };
}
