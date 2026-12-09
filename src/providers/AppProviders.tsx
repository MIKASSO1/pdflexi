import React from "react";
import { ThemeProvider } from "../ui/ThemeProvider";
import { PlanProvider } from "../features/billing/PlanProvider";

// Shell-wide providers: theme (palette + toggle) and plan (account type + PRO gate).
// Anything mounted under them reads the same state the shell used to hold directly.
export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <PlanProvider>{children}</PlanProvider>
    </ThemeProvider>
  );
}
