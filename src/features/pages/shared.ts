import React from "react";
import "../../styles/mobile-workspace.css";

export const PRICING = {
  pro: { monthly: 12, yearlyMonthly: 9.6 },
  teams: { tiers: { 1000: 20, 2500: 45, 5000: 80, 10000: 150 } as Record<number, number> },
  enterprise: { tiers: { 20000: 280, 50000: 600, 100000: 1000 } as Record<number, number> },
  yearlyDiscount: 0.2,
};

export const usd = (amount: number) =>
  `$${amount.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;

const teamTiers = Object.entries(PRICING.teams.tiers)
  .map(([credits, monthly]) => ({ credits: Number(credits), monthly }))
  .sort((a, b) => a.credits - b.credits);

// Price for an arbitrary credit count, read off the existing team tiers: exact at
// every published tier, linear between tiers, and extended at the edge rates.
export const creditsPrice = (credits: number) => {
  const first = teamTiers[0];
  const last = teamTiers[teamTiers.length - 1];
  if (credits <= first.credits) return Math.round((credits * first.monthly) / first.credits);
  if (credits >= last.credits) {
    const prev = teamTiers[teamTiers.length - 2];
    const perCredit = (last.monthly - prev.monthly) / (last.credits - prev.credits);
    return Math.round(last.monthly + (credits - last.credits) * perCredit);
  }
  for (let i = 1; i < teamTiers.length; i += 1) {
    const hi = teamTiers[i];
    if (credits <= hi.credits) {
      const lo = teamTiers[i - 1];
      return Math.round(lo.monthly + ((credits - lo.credits) * (hi.monthly - lo.monthly)) / (hi.credits - lo.credits));
    }
  }
  return last.monthly;
};
export const perYear = (monthly: number) => Math.round(monthly * (1 - PRICING.yearlyDiscount));
export const tierExamples = (tiers: Record<number, number>) =>
  Object.entries(tiers)
    .map(([credits, monthly]) => `${Number(credits).toLocaleString("en-US")} credits is ${usd(monthly)} / month, or ${usd(perYear(monthly))} / month billed ${usd(perYear(monthly) * 12)} / year`)
    .join("; ");

export interface StaticPageProps {
  view: 'homepage' | 'workspace' | 'how' | 'plans' | 'privacy' | 'terms' | 'why-private'
    | 'profile' | 'account-settings' | 'billing' | 'notifications' | 'recent-files' | 'company-settings' | 'download-app'
    | 'workspace-settings' | 'team-members' | 'developer-api' | 'admin-blocked';
  isSun: boolean;
  outerBg: string;
  middleBg: string;
  middleText: string;
  middleMuted: string;
  middleCard: string;
  middleCardBorder: string;
  sideBg: string;
  header: React.ReactNode;
  sidebarContent: React.ReactNode;
  rightBar: React.ReactNode;
  userMenu: React.ReactNode;
  leftSidebarStyle: React.CSSProperties;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (v: boolean) => void;
  navTo: (v: 'homepage' | 'how' | 'plans' | 'privacy' | 'terms' | 'why-private') => void;
  setRightActive: (v: string | null) => void;
  setShowHelpPopup: (v: boolean) => void;
  onClosePlans?: () => void;
}
