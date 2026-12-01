import { useEffect, useMemo, useState } from "react";
import type { ViewName } from "../../app/router";
import { supabase } from "../../lib/supabaseClient";
import {
  PLAN_LABEL,
  formatBytes,
  formatDate,
  loadNotifications,
  loadUserFiles,
  markAllNotificationsRead,
  markNotificationRead,
  planOf,
  type NotificationRow,
  type UserFileRow,
} from "../../lib/accountData";
import { useAuth } from "../auth/AuthProvider";

const PAGE = "#0B0B0F";
const CARD = "#16161D";
const BORDER = "#2A2A36";
const TEXT = "#F4F4F5";
const MUTED = "#A1A1AA";
const ACCENT = "#7C3AED";

type PageProps = { onBack: () => void; onNavigate: (view: ViewName) => void };

function Shell({ title, subtitle, onBack, children }: { title: string; subtitle?: string; onBack: () => void; children: React.ReactNode }) {
  return (
    <main style={{ minHeight: "100vh", background: PAGE, color: TEXT, fontFamily: "Inter, system-ui, sans-serif", padding: "28px 20px 64px" }}>
      <div style={{ maxWidth: "880px", margin: "0 auto" }}>
        <button
          type="button"
          onClick={onBack}
          style={{ display: "inline-flex", alignItems: "center", gap: "6px", background: "none", border: "none", color: MUTED, fontSize: "13px", cursor: "pointer", padding: "4px 0", fontFamily: "inherit" }}
        >
          ← Back to site
        </button>
        <h1 style={{ fontSize: "24px", fontWeight: 700, margin: "14px 0 4px" }}>{title}</h1>
        {subtitle && <p style={{ margin: 0, color: MUTED, fontSize: "13.5px" }}>{subtitle}</p>}
        <div style={{ marginTop: "22px", display: "grid", gap: "14px" }}>{children}</div>
      </div>
    </main>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <section style={{ background: CARD, border: `1px solid ${BORDER}`, borderRadius: "14px", padding: "18px" }}>{children}</section>;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "grid", gap: "6px", fontSize: "12.5px", color: MUTED }}>
      {label}
      {children}
    </label>
  );
}

const inputStyle: React.CSSProperties = {
  background: "#0F0F14",
  border: `1px solid ${BORDER}`,
  borderRadius: "9px",
  color: TEXT,
  fontFamily: "inherit",
  fontSize: "13.5px",
  padding: "10px 12px",
  width: "100%",
};

const buttonStyle: React.CSSProperties = {
  background: ACCENT,
  border: "none",
  borderRadius: "9px",
  color: "#FFFFFF",
  cursor: "pointer",
  fontFamily: "inherit",
  fontSize: "13px",
  fontWeight: 600,
  padding: "10px 16px",
};

function Notice({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "error" | "ok" }) {
  const color = tone === "error" ? "#FCA5A5" : tone === "ok" ? "#86EFAC" : MUTED;
  return <p style={{ margin: 0, fontSize: "12.5px", color }} role={tone === "error" ? "alert" : "status"}>{children}</p>;
}

export function ProfilePage({ onBack, onNavigate }: PageProps) {
  const { session, profile, displayName, updateProfileFields } = useAuth();
  const accountType = profile?.account_type ?? null;
  const [name, setName] = useState(profile?.full_name ?? displayName ?? "");
  const [workspace, setWorkspace] = useState(profile?.workspace_name ?? "");
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(profile?.full_name ?? displayName ?? "");
    setWorkspace(profile?.workspace_name ?? "");
  }, [profile?.full_name, profile?.workspace_name, displayName]);

  const save = async () => {
    setState("saving");
    setError(null);
    try {
      await updateProfileFields({ full_name: name.trim() || null, workspace_name: workspace.trim() || null });
      setState("saved");
    } catch (err) {
      setState("idle");
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <Shell title="My Profile" subtitle="The details on your account." onBack={onBack}>
      <Card>
        <div style={{ display: "grid", gap: "14px" }}>
          <Field label="Full name">
            <input style={inputStyle} value={name} onChange={(e) => { setName(e.target.value); setState("idle"); }} placeholder="Your name" />
          </Field>
          <Field label="Email">
            <input style={{ ...inputStyle, color: MUTED }} value={session?.user.email ?? ""} readOnly />
          </Field>
          <Field label="Workspace name">
            <input style={inputStyle} value={workspace} onChange={(e) => { setWorkspace(e.target.value); setState("idle"); }} placeholder="My workspace" />
          </Field>
          <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" style={{ ...buttonStyle, opacity: state === "saving" ? 0.7 : 1 }} onClick={save} disabled={state === "saving"}>
              {state === "saving" ? "Saving…" : "Save changes"}
            </button>
            <button type="button" style={{ ...buttonStyle, background: "transparent", border: `1px solid ${BORDER}`, color: TEXT }} onClick={() => onNavigate("account-settings")}>
              Account settings
            </button>
            {state === "saved" && <Notice tone="ok">Saved.</Notice>}
            {error && <Notice tone="error">{error}</Notice>}
          </div>
        </div>
      </Card>
      <Card>
        <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
          <Row label="Account type" value={accountType ? (accountType === "enterprise" ? "Company account" : "Personal account") : "—"} />
          <Row label="Plan" value={PLAN_LABEL[planOf(profile?.plan)]} />
          <Row label="Account settings" value={<button type="button" onClick={() => onNavigate("account-settings")} style={{ background: "none", border: "none", color: "#C4B5FD", cursor: "pointer", fontSize: "13px", padding: 0, fontFamily: "inherit" }}>Open →</button>} />
        </div>
      </Card>
    </Shell>
  );
}

export function AccountSettingsPage({ onBack, onNavigate }: PageProps) {
  const { session, profile } = useAuth();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError(null);
    setSaved(false);
    if (password.length < 8) { setError("Use at least 8 characters."); return; }
    if (password !== confirm) { setError("The two passwords do not match."); return; }
    if (!supabase) { setError("Supabase is not configured."); return; }
    setBusy(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (updateError) { setError(updateError.message); return; }
    setPassword("");
    setConfirm("");
    setSaved(true);
  };

  return (
    <Shell title="Account Settings" subtitle="Sign-in details for this account." onBack={onBack}>
      <Card>
        <div style={{ display: "grid", gap: "14px" }}>
          <Field label="Email">
            <input style={{ ...inputStyle, color: MUTED }} value={session?.user.email ?? ""} readOnly />
          </Field>
          <Field label="New password">
            <input style={inputStyle} type="password" value={password} onChange={(e) => { setPassword(e.target.value); setSaved(false); }} placeholder="At least 8 characters" autoComplete="new-password" />
          </Field>
          <Field label="Repeat new password">
            <input style={inputStyle} type="password" value={confirm} onChange={(e) => { setConfirm(e.target.value); setSaved(false); }} autoComplete="new-password" />
          </Field>
          <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" style={{ ...buttonStyle, opacity: busy ? 0.7 : 1 }} onClick={submit} disabled={busy}>{busy ? "Updating…" : "Update password"}</button>
            <button type="button" style={{ ...buttonStyle, background: "transparent", border: `1px solid ${BORDER}`, color: TEXT }} onClick={() => onNavigate("profile")}>Edit profile</button>
            {saved && <Notice tone="ok">Password updated.</Notice>}
            {error && <Notice tone="error">{error}</Notice>}
          </div>
        </div>
      </Card>
      <Card>
        <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
          <Row label="Plan" value={PLAN_LABEL[planOf(profile?.plan)]} />
          <Row label="Billing" value={<button type="button" onClick={() => onNavigate("billing")} style={{ background: "none", border: "none", color: "#C4B5FD", cursor: "pointer", fontSize: "13px", padding: 0, fontFamily: "inherit" }}>Manage billing →</button>} />
        </div>
      </Card>
    </Shell>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "baseline" }}>
      <span style={{ color: MUTED, fontSize: "12.5px" }}>{label}</span>
      <span style={{ color: TEXT, fontWeight: 500, textAlign: "right" }}>{value}</span>
    </div>
  );
}

/** The same four plans as the pricing page, trimmed to the cards. */
const PLANS: { id: "free" | "core" | "professional" | "enterprise"; name: string; price: string; note: string; features: string[] }[] = [
  { id: "free", name: "Free", price: "$0", note: "Everything you need to start.", features: ["PDF editing", "3 files a day", "Standard processing"] },
  { id: "core", name: "Core", price: "$12", note: "For regular document work.", features: ["Unlimited editing", "Priority queue", "100 GB storage"] },
  { id: "professional", name: "Professional", price: "$45", note: "For daily professional use.", features: ["Everything in Core", "Priority Support", "Advanced tools"] },
  { id: "enterprise", name: "Enterprise", price: "Custom", note: "For teams and compliance.", features: ["Everything in Professional", "Priority Support", "Company Settings"] },
];

export function BillingPage({ onBack, onNavigate }: PageProps) {
  const { profile } = useAuth();
  const plan = planOf(profile?.plan);
  const total = profile?.credits_total ?? 0;
  const used = profile?.credits_used ?? 0;
  const remaining = Math.max(0, total - used);

  return (
    <Shell title="Billing & Plans" subtitle="Your credits and the plans available to you." onBack={onBack}>
      <Card>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "16px" }}>
          <Metric label="Credits remaining" value={String(remaining)} />
          <Metric label="Credits used" value={String(used)} />
          <Metric label="Credits in plan" value={String(total)} />
          <Metric label="Renews on" value={formatDate(profile?.credits_reset_at ?? null)} />
          <Metric label="Current plan" value={PLAN_LABEL[plan]} />
        </div>
      </Card>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: "12px" }}>
        {PLANS.map((card) => {
          const current = card.id === plan;
          return (
            <section key={card.id} style={{ background: CARD, border: `1px solid ${current ? ACCENT : BORDER}`, borderRadius: "14px", padding: "16px", display: "grid", gap: "10px", alignContent: "start" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px" }}>
                <strong style={{ fontSize: "14.5px" }}>{card.name}</strong>
                <span style={{ fontSize: "18px", fontWeight: 700 }}>{card.price}{card.price.startsWith("$") && card.price !== "$0" ? <span style={{ fontSize: "11px", color: MUTED, fontWeight: 500 }}>/mo</span> : null}</span>
              </div>
              <p style={{ margin: 0, fontSize: "12.5px", color: MUTED }}>{card.note}</p>
              <ul style={{ margin: 0, paddingLeft: "16px", fontSize: "12.5px", color: TEXT, display: "grid", gap: "4px" }}>
                {card.features.map((f) => <li key={f}>{f}</li>)}
              </ul>
              <button
                type="button"
                onClick={() => onNavigate("plans")}
                disabled={current}
                style={{ ...buttonStyle, width: "100%", background: current ? "transparent" : ACCENT, border: current ? `1px solid ${BORDER}` : "none", color: current ? MUTED : "#FFFFFF", cursor: current ? "default" : "pointer" }}
              >
                {current ? "Current plan" : "Choose plan"}
              </button>
            </section>
          );
        })}
      </div>
    </Shell>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "grid", gap: "4px" }}>
      <span style={{ fontSize: "11.5px", color: MUTED }}>{label}</span>
      <span style={{ fontSize: "20px", fontWeight: 700 }}>{value}</span>
    </div>
  );
}

export function NotificationsPage({ onBack }: PageProps) {
  const { session } = useAuth();
  const [rows, setRows] = useState<NotificationRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = async () => {
    if (!supabase || !session) return;
    try {
      setRows(await loadNotifications(supabase, session.user.id));
      setError(null);
    } catch (err) {
      setRows([]);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => { void reload(); }, [session?.user.id]);

  const unread = rows?.filter((r) => !r.read).length ?? 0;

  const markAll = async () => {
    if (!supabase || !session) return;
    await markAllNotificationsRead(supabase, session.user.id);
    await reload();
  };

  const openOne = async (row: NotificationRow) => {
    if (row.read || !supabase) return;
    await markNotificationRead(supabase, row.id);
    await reload();
  };

  return (
    <Shell title="Notifications" subtitle={unread > 0 ? `${unread} unread` : "You are up to date."} onBack={onBack}>
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center", marginBottom: "12px", flexWrap: "wrap" }}>
          <span style={{ fontSize: "13px", color: MUTED }}>{rows === null ? "Loading…" : `${rows.length} notification${rows.length === 1 ? "" : "s"}`}</span>
          <button type="button" onClick={markAll} disabled={unread === 0} style={{ ...buttonStyle, background: "transparent", border: `1px solid ${BORDER}`, color: unread === 0 ? MUTED : TEXT, opacity: unread === 0 ? 0.6 : 1 }}>Mark all as read</button>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {rows !== null && rows.length === 0 && !error && <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>No notifications yet.</p>}
        <div style={{ display: "grid", gap: "8px" }}>
          {(rows ?? []).map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => void openOne(row)}
              style={{ textAlign: "left", background: row.read ? "transparent" : "rgba(124,58,237,0.12)", border: `1px solid ${row.read ? BORDER : ACCENT}`, borderRadius: "10px", padding: "12px", color: TEXT, cursor: row.read ? "default" : "pointer", fontFamily: "inherit", display: "grid", gap: "4px" }}
            >
              <span style={{ display: "flex", justifyContent: "space-between", gap: "10px", fontSize: "13px", fontWeight: 600 }}>
                {row.title}
                <span style={{ fontSize: "11px", color: MUTED, fontWeight: 400 }}>{formatDate(row.created_at)}</span>
              </span>
              {row.body && <span style={{ fontSize: "12.5px", color: MUTED }}>{row.body}</span>}
            </button>
          ))}
        </div>
      </Card>
    </Shell>
  );
}

export function RecentFilesPage({ onBack }: PageProps) {
  const { session } = useAuth();
  const [rows, setRows] = useState<UserFileRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase || !session) return;
    loadUserFiles(supabase, session.user.id)
      .then((data) => { setRows(data); setError(null); })
      .catch((err: unknown) => { setRows([]); setError(err instanceof Error ? err.message : String(err)); });
  }, [session?.user.id]);

  return (
    <Shell title="My Recent Files" subtitle="Files saved to your account." onBack={onBack}>
      <Card>
        {error && <Notice tone="error">{error}</Notice>}
        {rows === null && !error && <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>Loading…</p>}
        {rows !== null && rows.length === 0 && !error && <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>No files yet</p>}
        <div style={{ display: "grid", gap: "8px" }}>
          {(rows ?? []).map((file) => (
            <div key={file.id} style={{ display: "flex", justifyContent: "space-between", gap: "12px", border: `1px solid ${BORDER}`, borderRadius: "10px", padding: "11px 12px", fontSize: "13px" }}>
              <span>{file.name}</span>
              <span style={{ color: MUTED, fontSize: "11.5px" }}>{formatBytes(file.size_bytes)} · {formatDate(file.created_at)}</span>
            </div>
          ))}
        </div>
      </Card>
    </Shell>
  );
}

export function CompanySettingsPage({ onBack }: PageProps) {
  const { profile, updateProfileFields } = useAuth();
  const [company, setCompany] = useState(profile?.company_name ?? "");
  const [billingEmail, setBillingEmail] = useState(profile?.billing_email ?? "");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const plan = useMemo(() => planOf(profile?.plan), [profile?.plan]);

  useEffect(() => {
    setCompany(profile?.company_name ?? "");
    setBillingEmail(profile?.billing_email ?? "");
  }, [profile?.company_name, profile?.billing_email]);

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await updateProfileFields({ company_name: company.trim() || null, billing_email: billingEmail.trim() || null });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };

  return (
    <Shell title="Company Settings" subtitle="Company details used on invoices." onBack={onBack}>
      <Card>
        <div style={{ display: "grid", gap: "14px" }}>
          <Field label="Company name">
            <input style={inputStyle} value={company} onChange={(e) => { setCompany(e.target.value); setSaved(false); }} placeholder="Company name" />
          </Field>
          <Field label="Billing email">
            <input style={inputStyle} type="email" value={billingEmail} onChange={(e) => { setBillingEmail(e.target.value); setSaved(false); }} placeholder="billing@company.com" />
          </Field>
          <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" onClick={save} disabled={busy} style={{ ...buttonStyle, opacity: busy ? 0.7 : 1 }}>{busy ? "Saving…" : "Save"}</button>
            {saved && <Notice tone="ok">Saved.</Notice>}
            {error && <Notice tone="error">{error}</Notice>}
          </div>
        </div>
      </Card>
      <Card>
        <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
          <Row label="Plan" value={PLAN_LABEL[plan]} />
          <Row label="Credits in plan" value={String(profile?.credits_total ?? 0)} />
          <Row label="Renews on" value={formatDate(profile?.credits_reset_at ?? null)} />
        </div>
      </Card>
    </Shell>
  );
}
