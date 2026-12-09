import { useEffect, useState } from "react";
import { useAuth } from "../../../auth/AuthProvider";
import { Card } from "../../components/AccountCard";
import {
  SaveBar,
  SectionHeading,
  settingsError,
} from "../../components/SettingsLayout";
import { ACCENT, BORDER, MUTED } from "../../components/accountStyles";

function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: "16px",
        padding: "14px 0",
        borderBottom: `1px solid ${BORDER}`,
      }}
    >
      <div style={{ display: "grid", gap: "3px" }}>
        <span style={{ fontSize: "13.5px", fontWeight: 600 }}>{label}</span>
        <span style={{ fontSize: "12.5px", color: MUTED }}>{description}</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        style={{
          flex: "0 0 auto",
          width: "42px",
          height: "24px",
          borderRadius: "999px",
          border: `1px solid ${checked ? ACCENT : BORDER}`,
          background: checked ? ACCENT : "#1A1A22",
          cursor: "pointer",
          padding: "2px",
          display: "flex",
          justifyContent: checked ? "flex-end" : "flex-start",
          transition: "background 120ms ease",
        }}
      >
        <span
          style={{
            width: "18px",
            height: "18px",
            borderRadius: "50%",
            background: "#FFFFFF",
          }}
        />
      </button>
    </div>
  );
}

export function WorkspaceNotificationsSection() {
  const { profile, updateProfileFields } = useAuth();
  const [email, setEmail] = useState(profile?.notify_email ?? true);
  const [inApp, setInApp] = useState(profile?.notify_inapp ?? true);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEmail(profile?.notify_email ?? true);
    setInApp(profile?.notify_inapp ?? true);
  }, [profile?.id, profile?.notify_email, profile?.notify_inapp]);

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await updateProfileFields({ notify_email: email, notify_inapp: inApp });
      setSaved(true);
    } catch (err) {
      setError(settingsError(err));
    }
    setBusy(false);
  };

  return (
    <Card>
      <SectionHeading
        title="Workspace notifications"
        hint="Where this account hears about file and workspace activity."
      />
      <div style={{ display: "grid", gap: "2px" }}>
        <Toggle
          checked={email}
          onChange={(next) => {
            setEmail(next);
            setSaved(false);
          }}
          label="Email notifications"
          description="Invites, billing and security messages."
        />
        <Toggle
          checked={inApp}
          onChange={(next) => {
            setInApp(next);
            setSaved(false);
          }}
          label="In-app notifications"
          description="The bell in the top bar."
        />
      </div>
      <div style={{ marginTop: "14px" }}>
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
