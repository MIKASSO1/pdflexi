import { useEffect, useState } from "react";
import {
  PLAN_LABEL,
  deleteAccount,
  formatDate,
  loadUserFiles,
  planOf,
} from "../../../lib/accountData";
import { supabase } from "../../../lib/supabaseClient";
import { useAuth } from "../../auth/AuthProvider";
import type { PageProps } from "../types";
import { Card } from "../components/AccountCard";
import { Scrim } from "../components/AccountDialog";
import { Field } from "../components/AccountField";
import { Notice } from "../components/AccountNotice";
import { Shell } from "../components/AccountShell";
import { Metric } from "../components/AccountStats";
import {
  ACCENT,
  BORDER,
  buttonStyle,
  inputStyle,
  MUTED,
  TEXT,
} from "../components/accountStyles";

const TIMEZONES = [
  "UTC",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Africa/Cairo",
  "Africa/Casablanca",
  "Asia/Dubai",
  "Asia/Riyadh",
  "Asia/Kolkata",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
  "Australia/Sydney",
];

export function ProfilePage({ onBack, onNavigate }: PageProps) {
  const { session, profile, displayName, updateProfileFields } = useAuth();
  const accountType = profile?.account_type ?? null;
  const plan = planOf(profile?.plan);
  const [name, setName] = useState(profile?.full_name ?? displayName ?? "");
  const [locale, setLocale] = useState(profile?.locale ?? "en");
  const [timezone, setTimezone] = useState(profile?.timezone ?? "UTC");
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);

  // Delete-account confirmation: requires typing DELETE.
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteWord, setDeleteWord] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Real usage numbers from the signed-in user's own tables.
  const [fileCount, setFileCount] = useState<number | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);

  useEffect(() => {
    setName(profile?.full_name ?? displayName ?? "");
    setLocale(profile?.locale ?? "en");
    setTimezone(profile?.timezone ?? "UTC");
  }, [profile?.full_name, profile?.locale, profile?.timezone, displayName]);

  useEffect(() => {
    if (!supabase || !session) return;
    let alive = true;
    loadUserFiles(supabase, session.user.id)
      .then((rows) => {
        if (alive) setFileCount(rows.length);
      })
      .catch((err: unknown) => {
        if (alive)
          setStatsError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, [session?.user.id]);

  const save = async () => {
    setState("saving");
    setError(null);
    try {
      await updateProfileFields({
        full_name: name.trim() || null,
        locale,
        timezone,
      });
      setState("saved");
    } catch (err) {
      setState("idle");
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const runDelete = async () => {
    if (!supabase || deleteWord !== "DELETE") return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await deleteAccount(supabase);
      await supabase.auth.signOut();
      window.location.assign("/");
    } catch (err) {
      setDeleteBusy(false);
      setDeleteError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Shell
      title="My Profile"
      subtitle="The details on your account."
      onBack={onBack}
    >
      <Card>
        <div
          style={{
            display: "flex",
            gap: "14px",
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <div
            aria-hidden="true"
            style={{
              width: "52px",
              height: "52px",
              borderRadius: "50%",
              background: ACCENT,
              color: "#FFFFFF",
              display: "grid",
              placeItems: "center",
              fontSize: "20px",
              fontWeight: 700,
            }}
          >
            {(name || displayName || session?.user.email || "?")
              .trim()
              .charAt(0)
              .toUpperCase()}
          </div>
          <div style={{ display: "grid", gap: "3px" }}>
            <strong style={{ fontSize: "16px" }}>
              {name || displayName || "Signed in"}
            </strong>
            <span style={{ fontSize: "12.5px", color: MUTED }}>
              {session?.user.email ?? ""}
            </span>
            <span style={{ fontSize: "11px", color: "#C4B5FD" }}>
              {PLAN_LABEL[plan]}
              {profile?.created_at
                ? ` · Member since ${formatDate(profile.created_at)}`
                : ""}
            </span>
          </div>
        </div>
      </Card>
      <Card>
        <div style={{ display: "grid", gap: "14px" }}>
          <Field label="Full name">
            <input
              style={inputStyle}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setState("idle");
              }}
              placeholder="Your name"
            />
          </Field>
          <Field label="Preferred language">
            <select
              style={inputStyle}
              value={locale}
              onChange={(e) => {
                setLocale(e.target.value);
                setState("idle");
              }}
            >
              <option value="en">English</option>
              <option value="ar">العربية (Arabic)</option>
              <option value="fr">Français (French)</option>
              <option value="es">Español (Spanish)</option>
              <option value="de">Deutsch (German)</option>
            </select>
          </Field>
          <Field label="Time zone">
            <select
              style={inputStyle}
              value={timezone}
              onChange={(e) => {
                setTimezone(e.target.value);
                setState("idle");
              }}
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </Field>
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
              style={{ ...buttonStyle, opacity: state === "saving" ? 0.7 : 1 }}
              onClick={save}
              disabled={state === "saving"}
            >
              {state === "saving" ? "Saving…" : "Save changes"}
            </button>
            <button
              type="button"
              style={{
                ...buttonStyle,
                background: "transparent",
                border: `1px solid ${BORDER}`,
                color: TEXT,
              }}
              onClick={() => onNavigate("account-settings")}
            >
              Account settings
            </button>
            {state === "saved" && <Notice tone="ok">Saved.</Notice>}
            {error && <Notice tone="error">{error}</Notice>}
          </div>
        </div>
      </Card>
      <Card>
        <p style={{ margin: "0 0 10px", fontSize: "13px", fontWeight: 600 }}>
          Usage
        </p>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: "16px",
          }}
        >
          <Metric
            label="Files processed"
            value={fileCount === null ? "…" : String(fileCount)}
          />
          <Metric
            label="Credits used this month"
            value={String(profile?.credits_used ?? 0)}
          />
          <Metric
            label="Account type"
            value={
              accountType
                ? accountType === "enterprise"
                  ? "Company account"
                  : "Personal account"
                : "—"
            }
          />
        </div>
        {statsError && <Notice tone="error">{statsError}</Notice>}
      </Card>
      <Card>
        <div style={{ display: "grid", gap: "10px" }}>
          <p
            style={{
              margin: 0,
              fontSize: "13px",
              fontWeight: 600,
              color: "#FCA5A5",
            }}
          >
            Danger zone
          </p>
          <p style={{ margin: 0, fontSize: "12.5px", color: MUTED }}>
            Deleting your account removes your profile, files, notifications and
            billing history permanently. This cannot be undone.
          </p>
          <button
            type="button"
            onClick={() => {
              setDeleteOpen(true);
              setDeleteWord("");
              setDeleteError(null);
            }}
            style={{
              ...buttonStyle,
              background: "#7F1D1D",
              justifySelf: "start",
            }}
          >
            Delete account permanently
          </button>
        </div>
      </Card>
      {deleteOpen && (
        <Scrim onClose={() => setDeleteOpen(false)}>
          <p style={{ margin: 0, fontSize: "15px", fontWeight: 700 }}>
            Delete your account?
          </p>
          <p style={{ margin: 0, fontSize: "12.5px", color: MUTED }}>
            This permanently deletes your account and all of your data. Type
            DELETE to confirm.
          </p>
          <input
            style={inputStyle}
            value={deleteWord}
            onChange={(e) => setDeleteWord(e.target.value)}
            placeholder="DELETE"
            aria-label="Type DELETE to confirm"
            autoFocus
          />
          {deleteError && <Notice tone="error">{deleteError}</Notice>}
          <div
            style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}
          >
            <button
              type="button"
              style={{
                ...buttonStyle,
                background: "transparent",
                border: `1px solid ${BORDER}`,
                color: TEXT,
              }}
              onClick={() => setDeleteOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleteWord !== "DELETE" || deleteBusy}
              onClick={runDelete}
              style={{
                ...buttonStyle,
                background: "#7F1D1D",
                opacity: deleteWord !== "DELETE" || deleteBusy ? 0.5 : 1,
              }}
            >
              {deleteBusy ? "Deleting…" : "Delete forever"}
            </button>
          </div>
        </Scrim>
      )}
    </Shell>
  );
}
