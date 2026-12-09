import { useState } from "react";
import { PLAN_LABEL, planOf } from "../../../lib/accountData";
import { useAuth } from "../../auth/AuthProvider";
import type { PageProps, SettingsSection } from "../types";
import { SettingsPage } from "../components/SettingsLayout";
import { WorkspaceGeneralSection } from "./sections/WorkspaceGeneralSection";
import { WorkspaceMembersSection } from "./sections/WorkspaceMembersSection";
import { WorkspaceDefaultsSection } from "./sections/WorkspaceDefaultsSection";
import { WorkspaceFilesSection } from "./sections/WorkspaceFilesSection";
import { WorkspaceNotificationsSection } from "./sections/WorkspaceNotificationsSection";

const WORKSPACE_SECTIONS: SettingsSection[] = [
  { id: "general", label: "General", icon: "⚙️" },
  { id: "members", label: "Members", icon: "👥" },
  { id: "defaults", label: "Default Settings", icon: "🌐" },
  { id: "files", label: "File Settings", icon: "📁" },
  { id: "notifications", label: "Notifications", icon: "🔔" },
];

export function WorkspaceSettingsPage({ onBack, onNavigate }: PageProps) {
  const { profile } = useAuth();
  const [active, setActive] = useState("general");

  return (
    <SettingsPage
      title="Workspace Settings"
      subtitle="How this workspace looks, who is in it and what it defaults to."
      plan={PLAN_LABEL[planOf(profile?.plan)]}
      onBack={onBack}
      sections={WORKSPACE_SECTIONS}
      active={active}
      onSelect={setActive}
    >
      {active === "general" && <WorkspaceGeneralSection />}
      {active === "members" && (
        <WorkspaceMembersSection onNavigate={onNavigate} />
      )}
      {active === "defaults" && <WorkspaceDefaultsSection />}
      {active === "files" && (
        <WorkspaceFilesSection onOpenDefaults={() => setActive("defaults")} />
      )}
      {active === "notifications" && <WorkspaceNotificationsSection />}
    </SettingsPage>
  );
}
