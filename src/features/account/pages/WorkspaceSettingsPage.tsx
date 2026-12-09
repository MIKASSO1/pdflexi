import { useEffect, useState } from "react";
import type { ViewName } from "../../../app/router";
import {
  MAX_FILE_BYTES,
  MAX_FILES,
  allowedExtensions,
} from "../../../lib/files.mjs";
import {
  PLAN_LABEL,
  formatBytes,
  loadWorkspaceMembers,
  planOf,
  type WorkspaceMemberRow,
} from "../../../lib/accountData";
import { supabase } from "../../../lib/supabaseClient";
import { useAuth } from "../../auth/AuthProvider";
import type { PageProps, SettingsSection } from "../types";
import { Card } from "../components/AccountCard";
import { Field } from "../components/AccountField";
import { Notice } from "../components/AccountNotice";
import { Row } from "../components/AccountStats";
import {
  SaveBar,
  SectionHeading,
  SettingsPage,
  settingsError,
} from "../components/SettingsLayout";
import {
  ACCENT,
  BORDER,
  ghostButtonStyle,
  inputStyle,
  MUTED,
} from "../components/accountStyles";

const WORKSPACE_SECTIONS: SettingsSection[] = [
  { id: "general", label: "General", icon: "⚙️" },
  { id: "members", label: "Members", icon: "👥" },
  { id: "defaults", label: "Default Settings", icon: "🌐" },
  { id: "files", label: "File Settings", icon: "📁" },
  { id: "notifications", label: "Notifications", icon: "🔔" },
];

const WORKSPACE_COLORS = [
  "#7C3AED",
  "#2563EB",
  "#0EA5E9",
  "#10B981",
  "#F59E0B",
  "#EF4444",
];
const WORKSPACE_ICONS = ["🏢", "📁", "📄", "⚖️", "💼", "🚀", "✨", "🌍"];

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

function WorkspaceGeneralSection() {
  const { profile, updateProfileFields } = useAuth();
  const [name, setName] = useState(profile?.workspace_name ?? "");
  const [description, setDescription] = useState(
    profile?.workspace_description ?? "",
  );
  const [icon, setIcon] = useState(profile?.workspace_icon ?? "🏢");
  const [color, setColor] = useState(
    profile?.workspace_color ?? WORKSPACE_COLORS[0],
  );
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(profile?.workspace_name ?? "");
    setDescription(profile?.workspace_description ?? "");
    setIcon(profile?.workspace_icon ?? "🏢");
    setColor(profile?.workspace_color ?? WORKSPACE_COLORS[0]);
  }, [
    profile?.id,
    profile?.workspace_name,
    profile?.workspace_description,
    profile?.workspace_icon,
    profile?.workspace_color,
  ]);

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await updateProfileFields({
        workspace_name: name.trim() || null,
        workspace_description: description.trim() || null,
        workspace_icon: icon.trim() || null,
        workspace_color: color || null,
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
        title="Workspace identity"
        hint="The name, icon and colour used across this workspace."
      />
      <div style={{ display: "grid", gap: "16px" }}>
        <div
          style={{
            display: "flex",
            gap: "14px",
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <span
            style={{
              width: "56px",
              height: "56px",
              borderRadius: "14px",
              border: `1px solid ${BORDER}`,
              background: "#0F0F14",
              display: "grid",
              placeItems: "center",
              fontSize: "26px",
              boxShadow: `inset 0 0 0 2px ${color}33`,
            }}
          >
            <span aria-hidden="true">{icon || "🏢"}</span>
          </span>
          <span style={{ fontSize: "12px", color: MUTED }}>Preview</span>
        </div>

        <div
          style={{
            display: "grid",
            gap: "14px",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
          }}
        >
          <Field label="Workspace name">
            <input
              style={inputStyle}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setSaved(false);
              }}
              placeholder="Acme Legal"
            />
          </Field>
          <Field label="Description">
            <input
              style={inputStyle}
              value={description}
              onChange={(event) => {
                setDescription(event.target.value);
                setSaved(false);
              }}
              placeholder="Contracts and invoices for the legal team"
            />
          </Field>
        </div>

        <Field label="Icon">
          <div
            style={{
              display: "flex",
              gap: "8px",
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            {WORKSPACE_ICONS.map((option) => (
              <button
                key={option}
                type="button"
                aria-label={`Icon ${option}`}
                aria-pressed={icon === option}
                onClick={() => {
                  setIcon(option);
                  setSaved(false);
                }}
                style={{
                  width: "34px",
                  height: "34px",
                  borderRadius: "9px",
                  border: `1px solid ${icon === option ? ACCENT : BORDER}`,
                  background: icon === option ? "#1B1626" : "transparent",
                  cursor: "pointer",
                  fontSize: "16px",
                }}
              >
                {option}
              </button>
            ))}
            <input
              aria-label="Custom icon"
              style={{ ...inputStyle, width: "110px" }}
              value={icon}
              maxLength={4}
              onChange={(event) => {
                setIcon(event.target.value);
                setSaved(false);
              }}
              placeholder="Emoji"
            />
          </div>
        </Field>

        <Field label="Colour">
          <div
            style={{
              display: "flex",
              gap: "8px",
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            {WORKSPACE_COLORS.map((option) => (
              <button
                key={option}
                type="button"
                aria-label={`Colour ${option}`}
                aria-pressed={color === option}
                onClick={() => {
                  setColor(option);
                  setSaved(false);
                }}
                style={{
                  width: "28px",
                  height: "28px",
                  borderRadius: "50%",
                  border: `2px solid ${color === option ? "#FFFFFF" : "transparent"}`,
                  background: option,
                  cursor: "pointer",
                }}
              />
            ))}
            <input
              aria-label="Custom colour"
              type="color"
              value={color}
              onChange={(event) => {
                setColor(event.target.value);
                setSaved(false);
              }}
              style={{
                width: "34px",
                height: "30px",
                background: "transparent",
                border: `1px solid ${BORDER}`,
                borderRadius: "8px",
                padding: "2px",
                cursor: "pointer",
              }}
            />
          </div>
        </Field>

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

function WorkspaceMembersSection({
  onNavigate,
}: {
  onNavigate: (view: ViewName) => void;
}) {
  const { session, profile } = useAuth();
  const [rows, setRows] = useState<WorkspaceMemberRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const reload = async () => {
    if (!supabase || !session) {
      setRows([]);
      return;
    }
    try {
      setRows(await loadWorkspaceMembers(supabase, session.user.id));
    } catch (err) {
      setRows([]);
      setError(settingsError(err));
    }
  };

  useEffect(() => {
    void reload();
  }, [session?.user.id]);

  const choose = async (
    row: WorkspaceMemberRow,
    permission: "edit" | "view" | "comment",
  ) => {
    if (!supabase) return;
    setPendingId(row.id);
    setError(null);
    setNotice(null);
    try {
      const { error: updateError } = await supabase
        .from("workspace_members")
        .update({ permission })
        .eq("id", row.id);
      if (updateError) throw updateError;
      setNotice(
        `${row.email}: ${permission === "edit" ? "can edit" : permission === "comment" ? "can comment" : "can view"}.`,
      );
      await reload();
    } catch (err) {
      setError(settingsError(err));
    }
    setPendingId(null);
  };

  const members = (rows ?? []).filter((row) => row.status !== "removed");

  return (
    <Card>
      <SectionHeading
        title="Workspace members"
        hint="Company members with access to this workspace, and what they can do."
      />
      {notice && <Notice tone="ok">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      <div
        style={{
          display: "grid",
          gap: "8px",
          marginTop: notice || error ? "12px" : 0,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            padding: "10px 0",
            borderBottom: `1px solid ${BORDER}`,
          }}
        >
          <div style={{ display: "grid", gap: "2px" }}>
            <span style={{ fontSize: "13px", fontWeight: 600 }}>
              {profile?.full_name || "Workspace owner"}
            </span>
            <span style={{ fontSize: "12px", color: MUTED }}>
              {profile?.email || session?.user.email || "—"}
            </span>
          </div>
          <span
            style={{
              fontSize: "12px",
              color: MUTED,
              border: `1px solid ${BORDER}`,
              borderRadius: "999px",
              padding: "4px 10px",
            }}
          >
            Owner · Can Edit
          </span>
        </div>

        {members.map((row) => (
          <div
            key={row.id}
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "12px",
              padding: "10px 0",
              borderBottom: `1px solid ${BORDER}`,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "grid", gap: "2px", minWidth: "180px" }}>
              <span style={{ fontSize: "13px", fontWeight: 600 }}>
                {row.full_name || row.email}
              </span>
              <span style={{ fontSize: "12px", color: MUTED }}>
                {row.email} · {row.role === "admin" ? "Admin" : "Member"}
              </span>
            </div>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "12px",
                color: MUTED,
              }}
            >
              Access
              <select
                aria-label={`Permission for ${row.email}`}
                value={row.permission ?? "view"}
                disabled={pendingId === row.id}
                onChange={(event) =>
                  void choose(
                    row,
                    event.target.value as "edit" | "view" | "comment",
                  )
                }
                style={{
                  ...inputStyle,
                  width: "auto",
                  padding: "6px 9px",
                  fontSize: "12px",
                }}
              >
                <option value="edit">Can Edit</option>
                <option value="view">Can View</option>
                <option value="comment">Can Comment</option>
              </select>
            </label>
          </div>
        ))}
      </div>

      {members.length === 0 && rows !== null && (
        <div style={{ display: "grid", gap: "10px", marginTop: "14px" }}>
          <p style={{ margin: 0, fontSize: "12.5px", color: MUTED }}>
            Nobody else has access yet. Invite teammates first, then set what
            they can do here.
          </p>
          <button
            type="button"
            onClick={() => onNavigate("company-settings")}
            style={ghostButtonStyle}
          >
            Invite from Company Settings
          </button>
        </div>
      )}
    </Card>
  );
}

function WorkspaceDefaultsSection() {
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

function WorkspaceFilesSection({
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

function WorkspaceNotificationsSection() {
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
