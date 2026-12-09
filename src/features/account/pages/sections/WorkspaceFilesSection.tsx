import {
  MAX_FILE_BYTES,
  MAX_FILES,
  allowedExtensions,
} from "../../../../lib/files.mjs";
import { formatBytes } from "../../../../lib/accountData";
import { Card } from "../../components/AccountCard";
import { Row } from "../../components/AccountStats";
import { SectionHeading } from "../../components/SettingsLayout";
import { ghostButtonStyle } from "../../components/accountStyles";

export function WorkspaceFilesSection({
  onOpenDefaults,
}: {
  onOpenDefaults: () => void;
}) {
  return (
    <Card>
      <SectionHeading
        title="File settings"
        hint="Limits and formats applied to every file uploaded here."
        action={
          <button
            type="button"
            onClick={onOpenDefaults}
            style={ghostButtonStyle}
          >
            Open Default Settings
          </button>
        }
      />
      <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
        <Row label="Files per task" value={String(MAX_FILES)} />
        <Row label="Maximum file size" value={formatBytes(MAX_FILE_BYTES)} />
        <Row
          label="Accepted formats"
          value={[...allowedExtensions]
            .map((ext) => ext.toUpperCase())
            .join(", ")}
        />
        <Row
          label="Privacy"
          value="Files are processed in your browser and never leave your device"
        />
      </div>
    </Card>
  );
}
