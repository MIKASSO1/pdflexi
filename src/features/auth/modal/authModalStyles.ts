import type { Screen } from "./types";

// The sheet width per screen; the values are unchanged from the single-file modal.
export function sheetClassName(screen: Screen): string {
  return screen === "checkEmail"
    ? "authSheet authSheet--dense"
    : screen === "providers"
      ? "authSheet authSheet--split"
      : "authSheet authSheet--dense authSheet--split";
}

// Inline spacing used by the onboarding steps.
export const stepActionStyle = { marginTop: 18 };
export const stepRowStyle = { display: "flex", gap: 10, marginTop: 18 };
