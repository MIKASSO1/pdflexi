import { useEffect, useState } from "react";
import { useAuth } from "../../../auth/AuthProvider";
import { Card } from "../../components/AccountCard";
import { Field } from "../../components/AccountField";
import {
  SaveBar,
  SectionHeading,
  settingsError,
} from "../../components/SettingsLayout";
import { inputStyle } from "../../components/accountStyles";

export function WorkspaceDefaultsSection() {
  const { profile, updateProfileFields } = useAuth();
  const [language, setLanguage] = useState(profile?.locale ?? "en");
  const [exportFormat, setExportFormat] = useState(
    profile?.default_export ?? "pdf",
  );
  const [ocr, setOcr] = useState(profile?.ocr_quality ?? "standard");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLanguage(profile?.locale ?? "en");
    setExportFormat(profile?.default_export ?? "pdf");
    setOcr(profile?.ocr_quality ?? "standard");
  }, [
    profile?.id,
    profile?.locale,
    profile?.default_export,
    profile?.ocr_quality,
  ]);

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await updateProfileFields({
        locale: language,
        default_export: exportFormat,
        ocr_quality: ocr,
      });
      setSaved(true);
    } catch (err) {
      setError(settingsError(err));
    }
    setBusy(false);
  };

  return (
    <Card>
      <SectionHeading
        title="Defaults"
        hint="Used for new tasks unless you change them in the task."
      />
      <div style={{ display: "grid", gap: "14px" }}>
        <div
          style={{
            display: "grid",
            gap: "14px",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          }}
        >
          <Field label="Default language">
            <select
              style={inputStyle}
              value={language}
              onChange={(event) => {
                setLanguage(event.target.value);
                setSaved(false);
              }}
            >
              <option value="ar">Arabic</option>
              <option value="en">English</option>
              <option value="fr">French</option>
            </select>
          </Field>
          <Field label="Default export">
            <select
              style={inputStyle}
              value={exportFormat}
              onChange={(event) => {
                setExportFormat(event.target.value);
                setSaved(false);
              }}
            >
              <option value="pdf">PDF</option>
              <option value="word">Word</option>
              <option value="excel">Excel</option>
            </select>
          </Field>
          <Field label="OCR quality">
            <select
              style={inputStyle}
              value={ocr}
              onChange={(event) => {
                setOcr(event.target.value);
                setSaved(false);
              }}
            >
              <option value="standard">Standard</option>
              <option value="high">High</option>
            </select>
          </Field>
        </div>
        <SaveBar
          busy={busy}
          saved={saved}
          error={error}
          onSave={() => void save()}
        />
      </div>
    </Card>
  );
}
