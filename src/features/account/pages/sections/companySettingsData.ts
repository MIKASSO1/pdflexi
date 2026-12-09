import type { SettingsSection } from "../../types";

export const COMPANY_SECTIONS: SettingsSection[] = [
  { id: "profile", label: "Company Profile", icon: "🏢" },
  { id: "team", label: "Team Members", icon: "👥" },
  { id: "billing", label: "Billing & Subscription", icon: "💳" },
  { id: "security", label: "Security", icon: "🔒" },
  { id: "api", label: "API & Integrations", icon: "🔌" },
  { id: "usage", label: "Usage & Limits", icon: "📊" },
];

/** Seats included in each plan; the counter on Team Members reads from this. */
export const PLAN_SEATS: Record<string, number> = {
  free: 1,
  core: 3,
  professional: 5,
  enterprise: 10,
};
