import React, { createContext, useContext, useEffect, useState } from "react";
import { applyDirection, useTranslation } from "../i18n/index.ts";
import { getPalette } from "./theme";

export type ThemeState = {
  theme: "light" | "dark";
  setTheme: (value: "light" | "dark") => void;
  palette: ReturnType<typeof getPalette>;
};

const ThemeContext = createContext<ThemeState | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const { locale } = useTranslation();
  const palette = getPalette(theme === "light" ? "light" : "dark");

  // The document direction follows the locale, in one place: `dir` decides the
  // reading order of every panel, and flipping it here keeps RTL out of components.
  useEffect(() => {
    applyDirection(locale);
  }, [locale]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, palette }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeState {
  const value = useContext(ThemeContext);
  if (!value) throw new Error("useTheme must be used inside ThemeProvider");
  return value;
}
