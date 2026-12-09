import type { PageProps } from "../types";
import { Card } from "../components/AccountCard";
import { Shell } from "../components/AccountShell";
import { MUTED } from "../components/accountStyles";

export function WorkspaceAdminOnlyPage({ onBack }: PageProps) {
  return (
    <Shell
      title="Workspace"
      subtitle="This area is for Enterprise workspace admins."
      onBack={onBack}
    >
      <Card>
        <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>
          Upgrade to Enterprise, or ask your workspace admin for access.
        </p>
      </Card>
    </Shell>
  );
}
