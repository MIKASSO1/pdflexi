import type { PageProps } from "../types";
import { ApiKeysPanel } from "../components/ApiKeysPanel";
import { Shell } from "../components/AccountShell";

export function DeveloperApiPage({ onBack }: PageProps) {
  return (
    <Shell
      title="Developer API"
      subtitle="Keys that let your own systems call the workspace."
      onBack={onBack}
    >
      <ApiKeysPanel />
    </Shell>
  );
}
