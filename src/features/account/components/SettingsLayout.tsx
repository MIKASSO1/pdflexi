import type { SettingsSection } from "../types";
import { Notice } from "./AccountNotice";
import {
  ACCENT,
  BORDER,
  buttonStyle,
  MUTED,
  PAGE,
  TEXT,
} from "./accountStyles";

export function SettingsPage({
  title,
  subtitle,
  plan,
  onBack,
  sections,
  active,
  onSelect,
  children,
}: {
  title: string;
  subtitle: string;
  plan?: string;
  onBack: () => void;
  sections: SettingsSection[];
  active: string;
  onSelect: (id: string) => void;
  children: React.ReactNode;
}) {
  const prefix = title.toLowerCase().replace(/[^a-z]+/g, "-");
  const activeLabel =
    sections.find((section) => section.id === active)?.label ?? title;
  return (
    <main
      style={{
        minHeight: "100vh",
        background: PAGE,
        color: TEXT,
        fontFamily: "Inter, system-ui, sans-serif",
        padding: "28px 20px 64px",
      }}
    >
      <div style={{ maxWidth: "980px", margin: "0 auto" }}>
        <button
          type="button"
          onClick={onBack}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            background: "none",
            border: "none",
            color: MUTED,
            fontSize: "13px",
            cursor: "pointer",
            padding: "4px 0",
            fontFamily: "inherit",
          }}
        >
          ← Back to site
        </button>
        <header
          style={{
            marginTop: "12px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "16px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "grid", gap: "4px" }}>
            <h1
              style={{
                fontSize: "24px",
                fontWeight: 700,
                margin: 0,
                letterSpacing: "-0.01em",
              }}
            >
              {title}
            </h1>
            <p style={{ margin: 0, color: MUTED, fontSize: "13.5px" }}>
              {subtitle}
            </p>
          </div>
          {plan && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                border: `1px solid ${BORDER}`,
                color: MUTED,
                borderRadius: "999px",
                padding: "5px 11px",
                fontSize: "11.5px",
                fontWeight: 600,
                letterSpacing: "0.02em",
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: "6px",
                  height: "6px",
                  borderRadius: "50%",
                  background: ACCENT,
                }}
              />
              {plan} plan
            </span>
          )}
        </header>

        <nav
          role="tablist"
          aria-label={`${title} sections`}
          style={{
            display: "flex",
            gap: "2px",
            marginTop: "18px",
            borderBottom: `1px solid ${BORDER}`,
            overflowX: "auto",
          }}
        >
          {sections.map((section) => {
            const selected = section.id === active;
            return (
              <button
                key={section.id}
                type="button"
                role="tab"
                id={`${prefix}-tab-${section.id}`}
                aria-selected={selected}
                aria-controls={`${prefix}-panel-${section.id}`}
                onClick={() => onSelect(section.id)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "7px",
                  flex: "0 0 auto",
                  background: "none",
                  border: "none",
                  borderBottom: `2px solid ${selected ? ACCENT : "transparent"}`,
                  color: selected ? TEXT : MUTED,
                  cursor: "pointer",
                  fontFamily: "inherit",
                  fontSize: "13px",
                  fontWeight: selected ? 600 : 500,
                  padding: "10px 12px",
                  marginBottom: "-1px",
                  whiteSpace: "nowrap",
                }}
              >
                <span aria-hidden="true">{section.icon}</span>
                {section.label}
              </button>
            );
          })}
        </nav>

        <div
          role="tabpanel"
          id={`${prefix}-panel-${active}`}
          aria-labelledby={`${prefix}-tab-${active}`}
          aria-label={activeLabel}
          style={{
            marginTop: "18px",
            display: "grid",
            gridTemplateColumns: "minmax(0, 1fr)",
            gap: "14px",
          }}
        >
          {children}
        </div>
      </div>
    </main>
  );
}

export function SectionHeading({
  title,
  hint,
  action,
}: {
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-start",
        gap: "12px",
        flexWrap: "wrap",
        marginBottom: "14px",
      }}
    >
      <div style={{ display: "grid", gap: "3px" }}>
        <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 650 }}>
          {title}
        </h2>
        {hint && (
          <p style={{ margin: 0, fontSize: "12.5px", color: MUTED }}>{hint}</p>
        )}
      </div>
      {action}
    </div>
  );
}

export function SaveBar({
  busy,
  saved,
  error,
  onSave,
  label = "Save changes",
  disabled,
}: {
  busy: boolean;
  saved: boolean;
  error: string | null;
  onSave: () => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <div
      style={{
        display: "flex",
        gap: "10px",
        alignItems: "center",
        flexWrap: "wrap",
      }}
    >
      <button
        type="button"
        onClick={onSave}
        disabled={busy || disabled}
        style={{ ...buttonStyle, opacity: busy || disabled ? 0.6 : 1 }}
      >
        {busy ? "Saving…" : label}
      </button>
      {saved && <Notice tone="ok">Saved.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

export function settingsError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/bucket not found/i.test(message))
    return "Logo storage is not set up yet. Run supabase/migrations/0019_company_workspace_settings.sql.";
  if (/column .* does not exist|schema cache/i.test(message))
    return "New settings columns are not installed yet. Run supabase/migrations/0019_company_workspace_settings.sql.";
  return message;
}
