import { useEffect, useState } from "react";
import { useAuth } from "../../../auth/AuthProvider";
import { Card } from "../../components/AccountCard";
import { Field } from "../../components/AccountField";
import {
  SaveBar,
  SectionHeading,
  settingsError,
} from "../../components/SettingsLayout";
import {
  ACCENT,
  BORDER,
  inputStyle,
  MUTED,
} from "../../components/accountStyles";

const WORKSPACE_COLORS = [
  "#7C3AED",
  "#2563EB",
  "#0EA5E9",
  "#10B981",
  "#F59E0B",
  "#EF4444",
];
const WORKSPACE_ICONS = ["🏢", "📁", "📄", "⚖️", "💼", "🚀", "✨", "🌍"];

export function WorkspaceGeneralSection() {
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
