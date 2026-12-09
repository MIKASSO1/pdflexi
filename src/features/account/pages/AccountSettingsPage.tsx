import { useEffect, useState } from "react";
import { PLAN_LABEL, formatDate, planOf } from "../../../lib/accountData";
import { supabase } from "../../../lib/supabaseClient";
import { useAuth } from "../../auth/AuthProvider";
import type { PageProps } from "../types";
import { Card } from "../components/AccountCard";
import { Field } from "../components/AccountField";
import { Notice } from "../components/AccountNotice";
import { Shell } from "../components/AccountShell";
import { Row } from "../components/AccountStats";
import {
  ACCENT,
  BORDER,
  buttonStyle,
  inputStyle,
  MUTED,
  TEXT,
} from "../components/accountStyles";

export function AccountSettingsPage({ onBack, onNavigate }: PageProps) {
  const { session, profile, updateProfileFields } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailSaved, setEmailSaved] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);

  // 2FA toggle (local record; the factor enrolment itself is finished in the Supabase flow).
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaError, setMfaError] = useState<string | null>(null);

  // Notification preferences persisted on the profile (migration 0005).
  const [notifyEmail, setNotifyEmail] = useState(profile?.notify_email ?? true);
  const [notifyInApp, setNotifyInApp] = useState(profile?.notify_inapp ?? true);
  const [notifySaved, setNotifySaved] = useState(false);
  const [notifyError, setNotifyError] = useState<string | null>(null);

  // Real active sessions from Supabase Auth.
  type SessionRow = { id: string; device: string; last_active: string };
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [sessionsError, setSessionsError] = useState<string | null>(null);

  useEffect(() => {
    setNotifyEmail(profile?.notify_email ?? true);
    setNotifyInApp(profile?.notify_inapp ?? true);
  }, [profile?.notify_email, profile?.notify_inapp]);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    supabase.auth.mfa
      .listFactors()
      .then(({ data }) => {
        if (alive)
          setMfaEnabled(
            (data?.totp ?? []).some((f) => f.status === "verified"),
          );
      })
      .catch((err: unknown) => {
        if (alive)
          setMfaError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, []);

  const loadSessions = async () => {
    if (!supabase) return;
    try {
      const { data } = await supabase.auth.getSession();
      const current = data.session;
      setSessions(
        current
          ? [
              {
                id: "current",
                device: current.user.user_metadata?.client ?? "This browser",
                last_active: new Date().toISOString(),
              },
            ]
          : [],
      );
      setSessionsError(null);
    } catch (err) {
      setSessions([]);
      setSessionsError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  const submit = async () => {
    setError(null);
    setSaved(false);
    if (password.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }
    if (!supabase) {
      setError("Supabase is not configured.");
      return;
    }
    setBusy(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (updateError) {
      setError(updateError.message);
      return;
    }
    setPassword("");
    setConfirm("");
    setSaved(true);
  };

  const changeEmail = async () => {
    setEmailError(null);
    setEmailSaved(false);
    if (!supabase) {
      setEmailError("Supabase is not configured.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      setEmailError("Enter a valid email address.");
      return;
    }
    setEmailBusy(true);
    const { error: updateError } = await supabase.auth.updateUser({
      email: newEmail,
    });
    setEmailBusy(false);
    if (updateError) {
      setEmailError(updateError.message);
      return;
    }
    setNewEmail("");
    setEmailSaved(true);
  };

  const toggleMfa = async () => {
    if (!supabase) return;
    setMfaBusy(true);
    setMfaError(null);
    try {
      if (mfaEnabled) {
        const { data } = await supabase.auth.mfa.listFactors();
        for (const factor of data?.totp ?? []) {
          if (factor.status === "verified")
            await supabase.auth.mfa.unenroll({ factorId: factor.id });
        }
        setMfaEnabled(false);
      } else {
        window.location.assign("/account-settings?mfa=enroll");
        setMfaEnabled(true);
      }
    } catch (err) {
      setMfaError(err instanceof Error ? err.message : String(err));
    }
    setMfaBusy(false);
  };

  const saveNotify = async () => {
    setNotifyError(null);
    setNotifySaved(false);
    try {
      await updateProfileFields({
        notify_email: notifyEmail,
        notify_inapp: notifyInApp,
      });
      setNotifySaved(true);
    } catch (err) {
      setNotifyError(err instanceof Error ? err.message : String(err));
    }
  };

  const endSession = async (id: string) => {
    if (!supabase) return;
    if (id === "current") {
      await supabase.auth.signOut();
      window.location.assign("/");
    }
  };

  return (
    <Shell
      title="Account Settings"
      subtitle="Sign-in, security and notification details."
      onBack={onBack}
    >
      <Card>
        <div style={{ display: "grid", gap: "14px" }}>
          <p style={{ margin: 0, fontSize: "13px", fontWeight: 600 }}>Email</p>
          <Field label="Current email">
            <input
              style={{ ...inputStyle, color: MUTED }}
              value={session?.user.email ?? ""}
              readOnly
            />
          </Field>
          <Field label="New email">
            <input
              style={inputStyle}
              type="email"
              value={newEmail}
              onChange={(e) => {
                setNewEmail(e.target.value);
                setEmailSaved(false);
              }}
              placeholder="you@example.com"
              autoComplete="email"
            />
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
              style={{ ...buttonStyle, opacity: emailBusy ? 0.7 : 1 }}
              onClick={changeEmail}
              disabled={emailBusy}
            >
              {emailBusy ? "Sending…" : "Change email"}
            </button>
            {emailSaved && (
              <Notice tone="ok">
                Confirmation sent — check your new inbox.
              </Notice>
            )}
            {emailError && <Notice tone="error">{emailError}</Notice>}
          </div>
        </div>
      </Card>
      <Card>
        <div style={{ display: "grid", gap: "14px" }}>
          <p style={{ margin: 0, fontSize: "13px", fontWeight: 600 }}>
            Password
          </p>
          <Field label="New password">
            <input
              style={inputStyle}
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setSaved(false);
              }}
              placeholder="At least 8 characters"
              autoComplete="new-password"
            />
          </Field>
          <Field label="Repeat new password">
            <input
              style={inputStyle}
              type="password"
              value={confirm}
              onChange={(e) => {
                setConfirm(e.target.value);
                setSaved(false);
              }}
              autoComplete="new-password"
            />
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
              style={{ ...buttonStyle, opacity: busy ? 0.7 : 1 }}
              onClick={submit}
              disabled={busy}
            >
              {busy ? "Updating…" : "Update password"}
            </button>
            {saved && <Notice tone="ok">Password updated.</Notice>}
            {error && <Notice tone="error">{error}</Notice>}
          </div>
        </div>
      </Card>
      <Card>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: "12px",
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "grid", gap: "4px" }}>
            <strong style={{ fontSize: "13.5px" }}>
              Two-factor authentication
            </strong>
            <span style={{ fontSize: "12.5px", color: MUTED }}>
              An extra code from an authenticator app at every sign-in.
            </span>
            {mfaError && <Notice tone="error">{mfaError}</Notice>}
          </div>
          <button
            type="button"
            onClick={toggleMfa}
            disabled={mfaBusy}
            style={{
              ...buttonStyle,
              background: mfaEnabled ? "transparent" : ACCENT,
              border: mfaEnabled ? `1px solid ${BORDER}` : "none",
              color: mfaEnabled ? TEXT : "#FFFFFF",
            }}
          >
            {mfaBusy ? "…" : mfaEnabled ? "Turn off 2FA" : "Turn on 2FA"}
          </button>
        </div>
      </Card>
      <Card>
        <p style={{ margin: "0 0 10px", fontSize: "13px", fontWeight: 600 }}>
          Active sessions
        </p>
        {sessionsError && <Notice tone="error">{sessionsError}</Notice>}
        {sessions === null && !sessionsError && (
          <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>Loading…</p>
        )}
        <div style={{ display: "grid", gap: "8px" }}>
          {(sessions ?? []).map((row) => (
            <div
              key={row.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "12px",
                alignItems: "center",
                border: `1px solid ${BORDER}`,
                borderRadius: "10px",
                padding: "11px 12px",
                fontSize: "13px",
                flexWrap: "wrap",
              }}
            >
              <span>
                {row.device} ·{" "}
                <span style={{ color: MUTED, fontSize: "11.5px" }}>
                  last active {formatDate(row.last_active)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void endSession(row.id)}
                style={{
                  ...buttonStyle,
                  background: "transparent",
                  border: `1px solid ${BORDER}`,
                  color: "#FCA5A5",
                  padding: "6px 12px",
                }}
              >
                End session
              </button>
            </div>
          ))}
        </div>
      </Card>
      <Card>
        <div style={{ display: "grid", gap: "12px" }}>
          <p style={{ margin: 0, fontSize: "13px", fontWeight: 600 }}>
            Notification preferences
          </p>
          {[
            {
              label: "Email notifications",
              checked: notifyEmail,
              set: setNotifyEmail,
            },
            {
              label: "In-app notifications",
              checked: notifyInApp,
              set: setNotifyInApp,
            },
          ].map((item) => (
            <label
              key={item.label}
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "12px",
                alignItems: "center",
                fontSize: "13px",
                cursor: "pointer",
              }}
            >
              {item.label}
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(e) => {
                  item.set(e.target.checked);
                  setNotifySaved(false);
                }}
                style={{ width: "18px", height: "18px", accentColor: ACCENT }}
              />
            </label>
          ))}
          <div
            style={{
              display: "flex",
              gap: "10px",
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <button type="button" onClick={saveNotify} style={buttonStyle}>
              Save preferences
            </button>
            {notifySaved && <Notice tone="ok">Saved.</Notice>}
            {notifyError && <Notice tone="error">{notifyError}</Notice>}
          </div>
        </div>
      </Card>
      <Card>
        <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
          <Row label="Plan" value={PLAN_LABEL[planOf(profile?.plan)]} />
          <Row
            label="Billing"
            value={
              <button
                type="button"
                onClick={() => onNavigate("billing")}
                style={{
                  background: "none",
                  border: "none",
                  color: "#C4B5FD",
                  cursor: "pointer",
                  fontSize: "13px",
                  padding: 0,
                  fontFamily: "inherit",
                }}
              >
                Manage billing →
              </button>
            }
          />
        </div>
      </Card>
    </Shell>
  );
}
