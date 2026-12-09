import React, { createContext, useContext, useState } from "react";

export type AccountTypeValue = "personal" | "professional" | "company";

export type PlanState = {
  isProPlan: boolean;
  accountType: AccountTypeValue;
  setAccountType: (value: AccountTypeValue) => void;
};

const PlanContext = createContext<PlanState | null>(null);

export function PlanProvider({ children }: { children: React.ReactNode }) {
  // BILLING: no subscription backend yet, so every visitor is on the free plan.
  // Wire this to the account session (or plans checkout) to unlock Cloud/Local modes.
  const isProPlan = false;
  // PREPARATION ONLY — Account organization preview. No real backend yet. When real auth/DB is built, this state becomes the real account type.
  const [accountType, setAccountType] = useState<
    "personal" | "professional" | "company"
  >("personal");
  return (
    <PlanContext.Provider value={{ isProPlan, accountType, setAccountType }}>
      {children}
    </PlanContext.Provider>
  );
}

export function usePlan(): PlanState {
  const value = useContext(PlanContext);
  if (!value) throw new Error("usePlan must be used inside PlanProvider");
  return value;
}
