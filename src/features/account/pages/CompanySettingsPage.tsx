import { useState } from "react";
import { PLAN_LABEL, planOf } from "../../../lib/accountData";
import { useAuth } from "../../auth/AuthProvider";
import type { PageProps, SettingsSection } from "../types";
import { Card } from "../components/AccountCard";
import { ApiKeysPanel } from "../components/ApiKeysPanel";
import { SectionHeading, SettingsPage } from "../components/SettingsLayout";
import { MUTED } from "../components/accountStyles";
import { CompanyProfileSection } from "./sections/CompanyProfileSection";
import { CompanyTeamSection } from "./sections/CompanyTeamSection";
import { CompanyBillingSection } from "./sections/CompanyBillingSection";
import { CompanySecuritySection } from "./sections/CompanySecuritySection";
import { CompanyUsageSection } from "./sections/CompanyUsageSection";

const COMPANY_SECTIONS: SettingsSection[] = [
  { id: "profile", label: "Company Profile", icon: "🏢" },
  { id: "team", label: "Team Members", icon: "👥" },
  { id: "billing", label: "Billing & Subscription", icon: "💳" },
  { id: "security", label: "Security", icon: "🔒" },
  { id: "api", label: "API & Integrations", icon: "🔌" },
  { id: "usage", label: "Usage & Limits", icon: "📊" },
];

export function CompanySettingsPage({ onBack, onNavigate }: PageProps) {
  const { profile } = useAuth();
  const [active, setActive] = useState("profile");

  return (
    <SettingsPage
      title="Company Settings"
      subtitle="Your company identity, people, billing and access."
      plan={PLAN_LABEL[planOf(profile?.plan)]}
      onBack={onBack}
      sections={COMPANY_SECTIONS}
      active={active}
      onSelect={setActive}
    >
      {active === "profile" && <CompanyProfileSection />}
      {active === "team" && <CompanyTeamSection />}
      {active === "billing" && (
        <CompanyBillingSection onNavigate={onNavigate} />
      )}
      {active === "security" && (
        <CompanySecuritySection
          onNavigate={onNavigate}
          onOpenTeam={() => setActive("team")}
        />
      )}
      {active === "api" && (
        <>
          <ApiKeysPanel />
          <Card>
            <SectionHeading
              title="Integrations"
              hint="Connect outside tools to this workspace."
            />
            <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>
              No integrations are connected for this company yet.
            </p>
          </Card>
        </>
      )}
      {active === "usage" && <CompanyUsageSection />}
    </SettingsPage>
  );
}
