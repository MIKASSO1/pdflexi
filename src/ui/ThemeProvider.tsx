import React, { createContext, useContext, useState } from "react";
import { getPalette } from "./theme";

export type ThemeState = {
  theme: "light" | "dark";
  setTheme: (value: "light" | "dark") => void;
  palette: ReturnType<typeof getPalette>;
};

const ThemeContext = createContext<ThemeState | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const palette = getPalette(theme === "light" ? "light" : "dark");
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
