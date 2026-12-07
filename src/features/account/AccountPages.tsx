import { useEffect, useState } from "react";
import type { ViewName } from "../../app/router";
import { supabase } from "../../lib/supabaseClient";
import { MAX_FILES, MAX_FILE_BYTES, allowedExtensions } from "../../lib/files.mjs";
import {
  PLAN_LABEL,
  formatBytes,
  formatDate,
  deleteAccount,
  createApiKey,
  inviteWorkspaceMember,
  loadApiKeys,
  loadCreditUsage,
  loadInvoices,
  loadNotifications,
  loadUserFiles,
  loadWorkspaceMembers,
  markAllNotificationsRead,
  markNotificationRead,
  planOf,
  revokeApiKey,
  type ApiKeyRow,
  type InvoiceRow,
  type NotificationRow,
  type UsagePoint,
  type UserFileRow,
  type WorkspaceMemberRow,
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

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "grid", gap: "4px" }}>
      <span style={{ fontSize: "11.5px", color: MUTED }}>{label}</span>
      <span style={{ fontSize: "20px", fontWeight: 700 }}>{value}</span>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", flexWrap: "wrap" }}>
      <span style={{ color: MUTED }}>{label}</span>
      <span>{value}</span>
    </div>
  );
}

export function RecentFilesPage({ onBack, onNavigate }: PageProps) {
  const { session } = useAuth();
  const [rows, setRows] = useState<UserFileRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"all" | "pdf" | "docx" | "image" | "other">("all");

  const reload = async () => {
    if (!supabase || !session) return;
    try {
      setRows(await loadUserFiles(supabase, session.user.id));
      setError(null);
    } catch (err) {
      setRows([]);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => { void reload(); }, [session?.user.id]);

  const remove = async (row: UserFileRow) => {
    if (!supabase) return;
    const { error: deleteError } = await supabase.from("user_files").delete().eq("id", row.id);
    if (deleteError) { setError(deleteError.message); return; }
    await reload();
  };

  const kinds: { id: typeof kind; label: string }[] = [
    { id: "all", label: "All types" },
    { id: "pdf", label: "PDF" },
    { id: "docx", label: "DOCX" },
    { id: "image", label: "Images" },
    { id: "other", label: "Other" },
  ];
  const visible = (rows ?? []).filter((row) => {
    const matchesQuery = row.name.toLowerCase().includes(query.trim().toLowerCase());
    const matchesKind = kind === "all" || (kind === "other" ? !["pdf", "docx", "image"].includes(row.kind) : row.kind === kind);
    return matchesQuery && matchesKind;
  });

  return (
    <Shell title="My Recent Files" subtitle="The files you processed recently." onBack={onBack}>
      <Card>
        <div style={{ display: "flex", gap: "10px", marginBottom: "12px", flexWrap: "wrap", alignItems: "center" }}>
          <input style={{ ...inputStyle, maxWidth: "260px" }} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search files…" aria-label="Search files" />
          <select style={{ ...inputStyle, maxWidth: "150px" }} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label="Filter by type">
            {kinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
          <button type="button" onClick={() => onNavigate("workspace")} style={{ ...buttonStyle, marginLeft: "auto" }}>Open workspace</button>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {rows === null && !error && <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>Loading…</p>}
        {rows !== null && rows.length === 0 && !error && <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>No files yet.</p>}
        {rows !== null && rows.length > 0 && visible.length === 0 && <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>No files match your search.</p>}
        {visible.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={tableHeadStyle}>Name</th>
                  <th style={tableHeadStyle}>Type</th>
                  <th style={tableHeadStyle}>Size</th>
                  <th style={tableHeadStyle}>Processed</th>
                  <th style={tableHeadStyle}>Status</th>
                  <th style={tableHeadStyle} />
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id}>
                    <td style={tableCellStyle}>{row.name}</td>
                    <td style={tableCellStyle}>{row.kind}</td>
                    <td style={tableCellStyle}>{formatBytes(row.size_bytes)}</td>
                    <td style={tableCellStyle}>{formatDate(row.created_at)}</td>
                    <td style={tableCellStyle}>{row.status}</td>
                    <td style={tableCellStyle}>
                      <span style={{ display: "inline-flex", gap: "8px" }}>
                        <button type="button" onClick={() => csvDownload(`${row.name || "file"}.csv`, [["Name", row.name], ["Type", row.kind], ["Size", formatBytes(row.size_bytes)], ["Processed", formatDate(row.created_at)], ["Status", row.status]])} style={{ ...buttonStyle, background: "transparent", border: `1px solid ${BORDER}`, color: TEXT, padding: "6px 12px" }}>Download</button>
                        <button type="button" onClick={() => void remove(row)} style={{ ...buttonStyle, background: "transparent", border: `1px solid ${BORDER}`, color: "#FCA5A5", padding: "6px 12px" }}>Delete</button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </Shell>
  );
}

export function DownloadAppPage({ onBack }: PageProps) {
  const [soonFor, setSoonFor] = useState<string | null>(null);
  const platforms = [
    { name: "Windows", icon: "⊞" },
    { name: "macOS", icon: "" },
    { name: "Linux", icon: "🐧" },
    { name: "Android", icon: "🤖" },
    { name: "iOS", icon: "" },
  ];

  return (
    <Shell title="Download App" subtitle="Take PDFlexi with you — the same workspace, on your desktop and phone." onBack={onBack}>
      <Card>
        <h2 style={{ margin: "0 0 6px", fontSize: "22px", fontWeight: 700 }}>PDFlexi everywhere you work</h2>
        <p style={{ margin: "0 0 18px", fontSize: "13.5px", color: MUTED, maxWidth: "56ch" }}>
          Merge, compress and convert PDFs straight from your desktop or phone. Your files, plan and credits stay in sync with the web app.
        </p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "10px" }}>
          {platforms.map((platform) => (
            <button
              key={platform.name}
              type="button"
              onClick={() => setSoonFor(platform.name)}
              style={{ ...buttonStyle, display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", background: "#0F0F14", border: `1px solid ${BORDER}`, color: TEXT, padding: "14px 12px", fontSize: "13.5px" }}
            >
              <span aria-hidden="true">{platform.icon}</span>
              {platform.name}
            </button>
          ))}
        </div>
        <p style={{ margin: "16px 0 0", fontSize: "12px", color: MUTED }}>The web app always works in your browser — no install needed.</p>
      </Card>
      {soonFor && (
        <Scrim onClose={() => setSoonFor(null)}>
          <p style={{ margin: 0, fontSize: "15px", fontWeight: 700 }}>Coming very soon</p>
          <p style={{ margin: 0, fontSize: "12.5px", color: MUTED }}>The {soonFor} app is on its way. Keep using PDFlexi in your browser in the meantime — everything stays in sync once the app launches.</p>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button type="button" onClick={() => setSoonFor(null)} style={buttonStyle}>Got it</button>
          </div>
        </Scrim>
      )}
    </Shell>
  );
}

function Notice({ children, tone = "info" }: { children: React.ReactNode; tone?: "info" | "error" | "ok" }) {
  const color = tone === "error" ? "#FCA5A5" : tone === "ok" ? "#86EFAC" : MUTED;
  return <p style={{ margin: 0, fontSize: "12.5px", color }} role={tone === "error" ? "alert" : "status"}>{children}</p>;
}

function Scrim({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 300, display: "grid", placeItems: "center", padding: "20px" }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" style={{ background: CARD, border: `1px solid ${BORDER}`, borderRadius: "14px", padding: "22px", width: "100%", maxWidth: "400px", display: "grid", gap: "12px", fontFamily: "Inter, system-ui, sans-serif", color: TEXT }}>
        {children}
      </div>
    </div>
  );
}

function ProgressBar({ value, total }: { value: number; total: number }) {
  const pct = total > 0 ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return (
    <div style={{ height: "8px", background: "#0F0F14", borderRadius: "999px", overflow: "hidden" }} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div style={{ width: `${pct}%`, height: "100%", background: ACCENT, borderRadius: "999px" }} />
    </div>
  );
}

/** Area+line SVG chart over the real per-day usage points (oldest → newest). */
function UsageChart({ points }: { points: UsagePoint[] }) {
  if (points.length < 2) return null;
  const w = 640;
  const h = 200;
  const pad = { top: 14, right: 8, bottom: 26, left: 8 };
  const max = Math.max(...points.map((p) => p.credits_used), 1);
  const x = (i: number) => pad.left + (i / (points.length - 1)) * (w - pad.left - pad.right);
  const y = (v: number) => pad.top + (1 - v / max) * (h - pad.top - pad.bottom);
  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.credits_used).toFixed(1)}`).join(" ");
  const area = `${line} L${x(points.length - 1).toFixed(1)},${h - pad.bottom} L${x(0).toFixed(1)},${h - pad.bottom} Z`;
  const fmt = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={`Credit usage over the last ${points.length} days, peak ${max} credits in one day`}>
      <path d={area} fill="rgba(124,58,237,0.18)" />
      <path d={line} fill="none" stroke={ACCENT} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <text x={x(0)} y={h - 8} fontSize="11" fill={MUTED}>{fmt(points[0].day)}</text>
      <text x={x(points.length - 1)} y={h - 8} fontSize="11" fill={MUTED} textAnchor="end">{fmt(points[points.length - 1].day)}</text>
    </svg>
  );
}

function csvDownload(name: string, rows: string[][]) {
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

const tableHeadStyle: React.CSSProperties = { textAlign: "left", fontSize: "11px", color: MUTED, fontWeight: 600, padding: "8px 10px", borderBottom: `1px solid ${BORDER}`, whiteSpace: "nowrap" };
const tableCellStyle: React.CSSProperties = { fontSize: "12.5px", padding: "9px 10px", borderBottom: `1px solid ${BORDER}`, whiteSpace: "nowrap" };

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
      .then((rows) => { if (alive) setFileCount(rows.length); })
      .catch((err: unknown) => { if (alive) setStatsError(err instanceof Error ? err.message : String(err)); });
    return () => { alive = false; };
  }, [session?.user.id]);

  const save = async () => {
    setState("saving");
    setError(null);
    try {
      await updateProfileFields({ full_name: name.trim() || null, locale, timezone });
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
    <Shell title="My Profile" subtitle="The details on your account." onBack={onBack}>
      <Card>
        <div style={{ display: "flex", gap: "14px", alignItems: "center", flexWrap: "wrap" }}>
          <div aria-hidden="true" style={{ width: "52px", height: "52px", borderRadius: "50%", background: ACCENT, color: "#FFFFFF", display: "grid", placeItems: "center", fontSize: "20px", fontWeight: 700 }}>
            {(name || displayName || session?.user.email || "?").trim().charAt(0).toUpperCase()}
          </div>
          <div style={{ display: "grid", gap: "3px" }}>
            <strong style={{ fontSize: "16px" }}>{name || displayName || "Signed in"}</strong>
            <span style={{ fontSize: "12.5px", color: MUTED }}>{session?.user.email ?? ""}</span>
            <span style={{ fontSize: "11px", color: "#C4B5FD" }}>
              {PLAN_LABEL[plan]}
              {profile?.created_at ? ` · Member since ${formatDate(profile.created_at)}` : ""}
            </span>
          </div>
        </div>
      </Card>
      <Card>
        <div style={{ display: "grid", gap: "14px" }}>
          <Field label="Full name">
            <input style={inputStyle} value={name} onChange={(e) => { setName(e.target.value); setState("idle"); }} placeholder="Your name" />
          </Field>
          <Field label="Preferred language">
            <select style={inputStyle} value={locale} onChange={(e) => { setLocale(e.target.value); setState("idle"); }}>
              <option value="en">English</option>
              <option value="ar">العربية (Arabic)</option>
              <option value="fr">Français (French)</option>
              <option value="es">Español (Spanish)</option>
              <option value="de">Deutsch (German)</option>
            </select>
          </Field>
          <Field label="Time zone">
            <select style={inputStyle} value={timezone} onChange={(e) => { setTimezone(e.target.value); setState("idle"); }}>
              {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
            </select>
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
        <p style={{ margin: "0 0 10px", fontSize: "13px", fontWeight: 600 }}>Usage</p>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "16px" }}>
          <Metric label="Files processed" value={fileCount === null ? "…" : String(fileCount)} />
          <Metric label="Credits used this month" value={String(profile?.credits_used ?? 0)} />
          <Metric label="Account type" value={accountType ? (accountType === "enterprise" ? "Company account" : "Personal account") : "—"} />
        </div>
        {statsError && <Notice tone="error">{statsError}</Notice>}
      </Card>
      <Card>
        <div style={{ display: "grid", gap: "10px" }}>
          <p style={{ margin: 0, fontSize: "13px", fontWeight: 600, color: "#FCA5A5" }}>Danger zone</p>
          <p style={{ margin: 0, fontSize: "12.5px", color: MUTED }}>Deleting your account removes your profile, files, notifications and billing history permanently. This cannot be undone.</p>
          <button type="button" onClick={() => { setDeleteOpen(true); setDeleteWord(""); setDeleteError(null); }} style={{ ...buttonStyle, background: "#7F1D1D", justifySelf: "start" }}>Delete account permanently</button>
        </div>
      </Card>
      {deleteOpen && (
        <Scrim onClose={() => setDeleteOpen(false)}>
          <p style={{ margin: 0, fontSize: "15px", fontWeight: 700 }}>Delete your account?</p>
          <p style={{ margin: 0, fontSize: "12.5px", color: MUTED }}>This permanently deletes your account and all of your data. Type DELETE to confirm.</p>
          <input style={inputStyle} value={deleteWord} onChange={(e) => setDeleteWord(e.target.value)} placeholder="DELETE" aria-label="Type DELETE to confirm" autoFocus />
          {deleteError && <Notice tone="error">{deleteError}</Notice>}
          <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
            <button type="button" style={{ ...buttonStyle, background: "transparent", border: `1px solid ${BORDER}`, color: TEXT }} onClick={() => setDeleteOpen(false)}>Cancel</button>
            <button type="button" disabled={deleteWord !== "DELETE" || deleteBusy} onClick={runDelete} style={{ ...buttonStyle, background: "#7F1D1D", opacity: deleteWord !== "DELETE" || deleteBusy ? 0.5 : 1 }}>
              {deleteBusy ? "Deleting…" : "Delete forever"}
            </button>
          </div>
        </Scrim>
      )}
    </Shell>
  );
}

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
    supabase.auth.mfa.listFactors()
      .then(({ data }) => { if (alive) setMfaEnabled((data?.totp ?? []).some((f) => f.status === "verified")); })
      .catch((err: unknown) => { if (alive) setMfaError(err instanceof Error ? err.message : String(err)); });
    return () => { alive = false; };
  }, []);

  const loadSessions = async () => {
    if (!supabase) return;
    try {
      const { data } = await supabase.auth.getSession();
      const current = data.session;
      setSessions(current ? [{
        id: "current",
        device: current.user.user_metadata?.client ?? "This browser",
        last_active: new Date().toISOString(),
      }] : []);
      setSessionsError(null);
    } catch (err) {
      setSessions([]);
      setSessionsError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => { void loadSessions(); }, []);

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

  const changeEmail = async () => {
    setEmailError(null);
    setEmailSaved(false);
    if (!supabase) { setEmailError("Supabase is not configured."); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) { setEmailError("Enter a valid email address."); return; }
    setEmailBusy(true);
    const { error: updateError } = await supabase.auth.updateUser({ email: newEmail });
    setEmailBusy(false);
    if (updateError) { setEmailError(updateError.message); return; }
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
          if (factor.status === "verified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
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
      await updateProfileFields({ notify_email: notifyEmail, notify_inapp: notifyInApp });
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
    <Shell title="Account Settings" subtitle="Sign-in, security and notification details." onBack={onBack}>
      <Card>
        <div style={{ display: "grid", gap: "14px" }}>
          <p style={{ margin: 0, fontSize: "13px", fontWeight: 600 }}>Email</p>
          <Field label="Current email">
            <input style={{ ...inputStyle, color: MUTED }} value={session?.user.email ?? ""} readOnly />
          </Field>
          <Field label="New email">
            <input style={inputStyle} type="email" value={newEmail} onChange={(e) => { setNewEmail(e.target.value); setEmailSaved(false); }} placeholder="you@example.com" autoComplete="email" />
          </Field>
          <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" style={{ ...buttonStyle, opacity: emailBusy ? 0.7 : 1 }} onClick={changeEmail} disabled={emailBusy}>{emailBusy ? "Sending…" : "Change email"}</button>
            {emailSaved && <Notice tone="ok">Confirmation sent — check your new inbox.</Notice>}
            {emailError && <Notice tone="error">{emailError}</Notice>}
          </div>
        </div>
      </Card>
      <Card>
        <div style={{ display: "grid", gap: "14px" }}>
          <p style={{ margin: 0, fontSize: "13px", fontWeight: 600 }}>Password</p>
          <Field label="New password">
            <input style={inputStyle} type="password" value={password} onChange={(e) => { setPassword(e.target.value); setSaved(false); }} placeholder="At least 8 characters" autoComplete="new-password" />
          </Field>
          <Field label="Repeat new password">
            <input style={inputStyle} type="password" value={confirm} onChange={(e) => { setConfirm(e.target.value); setSaved(false); }} autoComplete="new-password" />
          </Field>
          <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" style={{ ...buttonStyle, opacity: busy ? 0.7 : 1 }} onClick={submit} disabled={busy}>{busy ? "Updating…" : "Update password"}</button>
            {saved && <Notice tone="ok">Password updated.</Notice>}
            {error && <Notice tone="error">{error}</Notice>}
          </div>
        </div>
      </Card>
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
          <div style={{ display: "grid", gap: "4px" }}>
            <strong style={{ fontSize: "13.5px" }}>Two-factor authentication</strong>
            <span style={{ fontSize: "12.5px", color: MUTED }}>An extra code from an authenticator app at every sign-in.</span>
            {mfaError && <Notice tone="error">{mfaError}</Notice>}
          </div>
          <button type="button" onClick={toggleMfa} disabled={mfaBusy} style={{ ...buttonStyle, background: mfaEnabled ? "transparent" : ACCENT, border: mfaEnabled ? `1px solid ${BORDER}` : "none", color: mfaEnabled ? TEXT : "#FFFFFF" }}>
            {mfaBusy ? "…" : mfaEnabled ? "Turn off 2FA" : "Turn on 2FA"}
          </button>
        </div>
      </Card>
      <Card>
        <p style={{ margin: "0 0 10px", fontSize: "13px", fontWeight: 600 }}>Active sessions</p>
        {sessionsError && <Notice tone="error">{sessionsError}</Notice>}
        {sessions === null && !sessionsError && <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>Loading…</p>}
        <div style={{ display: "grid", gap: "8px" }}>
          {(sessions ?? []).map((row) => (
            <div key={row.id} style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center", border: `1px solid ${BORDER}`, borderRadius: "10px", padding: "11px 12px", fontSize: "13px", flexWrap: "wrap" }}>
              <span>{row.device} · <span style={{ color: MUTED, fontSize: "11.5px" }}>last active {formatDate(row.last_active)}</span></span>
              <button type="button" onClick={() => void endSession(row.id)} style={{ ...buttonStyle, background: "transparent", border: `1px solid ${BORDER}`, color: "#FCA5A5", padding: "6px 12px" }}>End session</button>
            </div>
          ))}
        </div>
      </Card>
      <Card>
        <div style={{ display: "grid", gap: "12px" }}>
          <p style={{ margin: 0, fontSize: "13px", fontWeight: 600 }}>Notification preferences</p>
          {[
            { label: "Email notifications", checked: notifyEmail, set: setNotifyEmail },
            { label: "In-app notifications", checked: notifyInApp, set: setNotifyInApp },
          ].map((item) => (
            <label key={item.label} style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center", fontSize: "13px", cursor: "pointer" }}>
              {item.label}
              <input type="checkbox" checked={item.checked} onChange={(e) => { item.set(e.target.checked); setNotifySaved(false); }} style={{ width: "18px", height: "18px", accentColor: ACCENT }} />
            </label>
          ))}
          <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" onClick={saveNotify} style={buttonStyle}>Save preferences</button>
            {notifySaved && <Notice tone="ok">Saved.</Notice>}
            {notifyError && <Notice tone="error">{notifyError}</Notice>}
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

/** The same four plans as the pricing page, trimmed to the cards. */
const PLANS: { id: "free" | "core" | "professional" | "enterprise"; name: string; price: string; note: string; features: string[] }[] = [
  { id: "free", name: "Free", price: "$0", note: "Everything you need to start.", features: ["PDF editing", "3 files a day", "Standard processing"] },
  { id: "core", name: "Core", price: "$12", note: "For regular document work.", features: ["Unlimited editing", "Priority queue", "100 GB storage"] },
  { id: "professional", name: "Professional", price: "$45", note: "For daily professional use.", features: ["Everything in Core", "Priority Support", "Advanced tools"] },
  { id: "enterprise", name: "Enterprise", price: "Custom", note: "For teams and compliance.", features: ["Everything in Professional", "Priority Support", "Company Settings"] },
];

export function BillingPage({ onBack, onNavigate }: PageProps) {
  const { session, profile } = useAuth();
  const plan = planOf(profile?.plan);
  const total = profile?.credits_total ?? 0;
  const used = profile?.credits_used ?? 0;
  const remaining = Math.max(0, total - used);

  const [usage, setUsage] = useState<UsagePoint[] | null>(null);
  const [invoices, setInvoices] = useState<InvoiceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase || !session) return;
    let alive = true;
    Promise.all([
      loadCreditUsage(supabase, session.user.id, 30),
      loadInvoices(supabase, session.user.id),
    ])
      .then(([usageRows, invoiceRows]) => {
        if (!alive) return;
        setUsage(usageRows);
        setInvoices(invoiceRows);
        setError(null);
      })
      .catch((err: unknown) => { if (alive) setError(err instanceof Error ? err.message : String(err)); });
    return () => { alive = false; };
  }, [session?.user.id]);

  const monthUsed = usage ? usage.reduce((sum, point) => sum + point.credits_used, 0) : used;

  return (
    <Shell title="Billing & Plans" subtitle="Your credits, usage and the plans available to you." onBack={onBack}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "14px" }}>
        <Card>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "10px" }}>
            <strong style={{ fontSize: "16px" }}>{PLAN_LABEL[plan]} plan</strong>
            <button type="button" onClick={() => onNavigate("plans")} style={{ ...buttonStyle, background: "transparent", border: `1px solid ${BORDER}`, color: TEXT, padding: "7px 14px" }}>Manage</button>
          </div>
          <p style={{ margin: "4px 0 0", fontSize: "12.5px", color: MUTED }}>
            {total > 0 ? `${remaining} of ${total} credits remaining` : "Credits remaining"}
            {profile?.credits_reset_at ? ` · Renews ${formatDate(profile.credits_reset_at)}` : ""}
          </p>
          <div style={{ marginTop: "12px", display: "grid", gap: "6px" }}>
            <ProgressBar value={used} total={total} />
            <span style={{ fontSize: "11.5px", color: MUTED }}>{used} used · {remaining} left</span>
          </div>
          <div style={{ marginTop: "14px", display: "grid", gap: "8px", fontSize: "13px" }}>
            <Row label="Credits in plan" value={String(total)} />
            <Row label="Used this period" value={String(used)} />
            <Row label="Renews on" value={formatDate(profile?.credits_reset_at ?? null)} />
          </div>
        </Card>
        <Card>
          <p style={{ margin: "0 0 10px", fontSize: "13px", fontWeight: 600 }}>Credit usage — last 30 days</p>
          {error && <Notice tone="error">{error}</Notice>}
          {usage === null && !error && <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>Loading…</p>}
          {usage !== null && <UsageChart points={usage} />}
          <div style={{ marginTop: "10px", display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
            <span style={{ fontSize: "12.5px", color: MUTED }}>This period</span>
            <strong style={{ fontSize: "13px" }}>{monthUsed} credits</strong>
          </div>
        </Card>
      </div>
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center", marginBottom: "10px", flexWrap: "wrap" }}>
          <p style={{ margin: 0, fontSize: "13px", fontWeight: 600 }}>Invoice history</p>
          <button
            type="button"
            disabled={!invoices || invoices.length === 0}
            onClick={() => csvDownload("pdflexi-invoices.csv", [
              ["Number", "Amount", "Currency", "Status", "Issued"],
              ...(invoices ?? []).map((inv) => [inv.number, (inv.amount_cents / 100).toFixed(2), inv.currency, inv.status, formatDate(inv.issued_at)]),
            ])}
            style={{ ...buttonStyle, background: "transparent", border: `1px solid ${BORDER}`, color: TEXT, opacity: !invoices || invoices.length === 0 ? 0.5 : 1 }}
          >
            Download CSV
          </button>
        </div>
        {invoices !== null && invoices.length === 0 && <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>No invoices yet.</p>}
        {invoices !== null && invoices.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr><th style={tableHeadStyle}>Invoice</th><th style={tableHeadStyle}>Amount</th><th style={tableHeadStyle}>Status</th><th style={tableHeadStyle}>Issued</th><th style={tableHeadStyle} /></tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td style={tableCellStyle}>{inv.number}</td>
                    <td style={tableCellStyle}>{(inv.amount_cents / 100).toFixed(2)} {inv.currency}</td>
                    <td style={tableCellStyle}>{inv.status}</td>
                    <td style={tableCellStyle}>{formatDate(inv.issued_at)}</td>
                    <td style={tableCellStyle}>
                      <button
                        type="button"
                        onClick={() => csvDownload(`${inv.number}.csv`, [["Invoice", inv.number], ["Amount", `${(inv.amount_cents / 100).toFixed(2)} ${inv.currency}`], ["Status", inv.status], ["Issued", formatDate(inv.issued_at)]])}
                        style={{ ...buttonStyle, background: "transparent", border: `1px solid ${BORDER}`, color: TEXT, padding: "6px 12px" }}
                      >
                        Download
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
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

export function NotificationsPage({ onBack }: PageProps) {
  const { session } = useAuth();
  const [rows, setRows] = useState<NotificationRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "files" | "billing" | "system">("all");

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

  const visible = (rows ?? []).filter((row) => filter === "all" || (row.type ?? "system") === filter);
  const filters: { id: typeof filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "files", label: "Files" },
    { id: "billing", label: "Billing" },
    { id: "system", label: "System" },
  ];

  return (
    <Shell title="Notifications" subtitle={unread > 0 ? `${unread} unread` : "You are up to date."} onBack={onBack}>
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", alignItems: "center", marginBottom: "12px", flexWrap: "wrap" }}>
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                aria-pressed={filter === f.id}
                style={{ ...buttonStyle, padding: "6px 12px", background: filter === f.id ? ACCENT : "transparent", border: `1px solid ${filter === f.id ? ACCENT : BORDER}`, color: filter === f.id ? "#FFFFFF" : TEXT }}
              >
                {f.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={markAll} disabled={unread === 0} style={{ ...buttonStyle, background: "transparent", border: `1px solid ${BORDER}`, color: unread === 0 ? MUTED : TEXT, opacity: unread === 0 ? 0.6 : 1 }}>Mark all as read</button>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {rows !== null && rows.length === 0 && !error && <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>No notifications yet.</p>}
        {rows !== null && rows.length > 0 && visible.length === 0 && <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>No {filter} notifications.</p>}
        <div style={{ display: "grid", gap: "8px" }}>
          {visible.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => void openOne(row)}
              style={{ textAlign: "left", background: row.read ? "transparent" : "rgba(124,58,237,0.12)", border: `1px solid ${row.read ? BORDER : ACCENT}`, borderRadius: "10px", padding: "12px", color: TEXT, cursor: row.read ? "default" : "pointer", fontFamily: "inherit", display: "grid", gap: "4px" }}
            >
              <span style={{ display: "flex", justifyContent: "space-between", gap: "10px", fontSize: "13px", fontWeight: 600 }}>
                {row.title}
                <span style={{ display: "inline-flex", gap: "8px", alignItems: "center", fontWeight: 400 }}>
                  <span style={{ fontSize: "10.5px", textTransform: "uppercase", letterSpacing: "0.04em", color: "#C4B5FD" }}>{row.type || "system"}</span>
                  <span style={{ fontSize: "11px", color: MUTED }}>{formatDate(row.created_at)}</span>
                </span>
              </span>
              {row.body && <span style={{ fontSize: "12.5px", color: MUTED }}>{row.body}</span>}
            </button>
          ))}
        </div>
      </Card>
    </Shell>
  );
}

/* ------------------------------------------------------------------ */
/* Settings pages: one header each, with their own sections            */
/* ------------------------------------------------------------------ */

type SettingsSection = { id: string; label: string; icon: string };

const COMPANY_SECTIONS: SettingsSection[] = [
  { id: "profile", label: "Company Profile", icon: "🏢" },
  { id: "team", label: "Team Members", icon: "👥" },
  { id: "billing", label: "Billing & Subscription", icon: "💳" },
  { id: "security", label: "Security", icon: "🔒" },
  { id: "api", label: "API & Integrations", icon: "🔌" },
  { id: "usage", label: "Usage & Limits", icon: "📊" },
];

const WORKSPACE_SECTIONS: SettingsSection[] = [
  { id: "general", label: "General", icon: "⚙️" },
  { id: "members", label: "Members", icon: "👥" },
  { id: "defaults", label: "Default Settings", icon: "🌐" },
  { id: "files", label: "File Settings", icon: "📁" },
  { id: "notifications", label: "Notifications", icon: "🔔" },
];

/** Seats included in each plan; the counter on Team Members reads from this. */
const PLAN_SEATS: Record<string, number> = { free: 1, core: 3, professional: 5, enterprise: 10 };

const FALLBACK_TIMEZONES = ["UTC", "Africa/Casablanca", "Africa/Cairo", "Europe/Paris", "Europe/London", "America/New_York", "Asia/Dubai", "Asia/Riyadh"];

const TIMEZONE_OPTIONS: string[] = (() => {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  try {
    const list = intl.supportedValuesOf?.("timeZone");
    if (list && list.length > 0) return list;
  } catch {
    /* older engines fall through to the short list */
  }
  return FALLBACK_TIMEZONES;
})();

const WORKSPACE_COLORS = ["#7C3AED", "#2563EB", "#0EA5E9", "#10B981", "#F59E0B", "#EF4444"];
const WORKSPACE_ICONS = ["🏢", "📁", "📄", "⚖️", "💼", "🚀", "✨", "🌍"];

function SettingsPage({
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
  const activeLabel = sections.find((section) => section.id === active)?.label ?? title;
  return (
    <main style={{ minHeight: "100vh", background: PAGE, color: TEXT, fontFamily: "Inter, system-ui, sans-serif", padding: "28px 20px 64px" }}>
      <div style={{ maxWidth: "980px", margin: "0 auto" }}>
        <button
          type="button"
          onClick={onBack}
          style={{ display: "inline-flex", alignItems: "center", gap: "6px", background: "none", border: "none", color: MUTED, fontSize: "13px", cursor: "pointer", padding: "4px 0", fontFamily: "inherit" }}
        >
          ← Back to site
        </button>
        <header style={{ marginTop: "12px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "16px", flexWrap: "wrap" }}>
          <div style={{ display: "grid", gap: "4px" }}>
            <h1 style={{ fontSize: "24px", fontWeight: 700, margin: 0, letterSpacing: "-0.01em" }}>{title}</h1>
            <p style={{ margin: 0, color: MUTED, fontSize: "13.5px" }}>{subtitle}</p>
          </div>
          {plan && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", border: `1px solid ${BORDER}`, color: MUTED, borderRadius: "999px", padding: "5px 11px", fontSize: "11.5px", fontWeight: 600, letterSpacing: "0.02em" }}>
              <span aria-hidden="true" style={{ width: "6px", height: "6px", borderRadius: "50%", background: ACCENT }} />
              {plan} plan
            </span>
          )}
        </header>

        <nav role="tablist" aria-label={`${title} sections`} style={{ display: "flex", gap: "2px", marginTop: "18px", borderBottom: `1px solid ${BORDER}`, overflowX: "auto" }}>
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

        <div role="tabpanel" id={`${prefix}-panel-${active}`} aria-labelledby={`${prefix}-tab-${active}`} aria-label={activeLabel} style={{ marginTop: "18px", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: "14px" }}>
          {children}
        </div>
      </div>
    </main>
  );
}

function SectionHeading({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px", flexWrap: "wrap", marginBottom: "14px" }}>
      <div style={{ display: "grid", gap: "3px" }}>
        <h2 style={{ margin: 0, fontSize: "15px", fontWeight: 650 }}>{title}</h2>
        {hint && <p style={{ margin: 0, fontSize: "12.5px", color: MUTED }}>{hint}</p>}
      </div>
      {action}
    </div>
  );
}

function SaveBar({ busy, saved, error, onSave, label = "Save changes", disabled }: { busy: boolean; saved: boolean; error: string | null; onSave: () => void; label?: string; disabled?: boolean }) {
  return (
    <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
      <button type="button" onClick={onSave} disabled={busy || disabled} style={{ ...buttonStyle, opacity: busy || disabled ? 0.6 : 1 }}>
        {busy ? "Saving…" : label}
      </button>
      {saved && <Notice tone="ok">Saved.</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}

function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (next: boolean) => void; label: string; description: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "16px", padding: "14px 0", borderBottom: `1px solid ${BORDER}` }}>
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
        <span style={{ width: "18px", height: "18px", borderRadius: "50%", background: "#FFFFFF" }} />
      </button>
    </div>
  );
}

function settingsError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  if (/bucket not found/i.test(message)) return "Logo storage is not set up yet. Run supabase/migrations/0019_company_workspace_settings.sql.";
  if (/column .* does not exist|schema cache/i.test(message)) return "New settings columns are not installed yet. Run supabase/migrations/0019_company_workspace_settings.sql.";
  return message;
}

/* ------------------------------------------------------------------ */
/* Company Settings                                                    */
/* ------------------------------------------------------------------ */

function CompanyProfileSection() {
  const { session, profile, updateProfileFields } = useAuth();
  const [name, setName] = useState(profile?.company_name ?? "");
  const [website, setWebsite] = useState(profile?.company_website ?? "");
  const [country, setCountry] = useState(profile?.company_country ?? "");
  const [timezone, setTimezone] = useState(profile?.timezone ?? "");
  const [logoVersion, setLogoVersion] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(profile?.company_name ?? "");
    setWebsite(profile?.company_website ?? "");
    setCountry(profile?.company_country ?? "");
    setTimezone(profile?.timezone ?? "");
  }, [profile?.id, profile?.company_name, profile?.company_website, profile?.company_country, profile?.timezone]);

  const timezoneChoices = timezone && !TIMEZONE_OPTIONS.includes(timezone) ? [timezone, ...TIMEZONE_OPTIONS] : TIMEZONE_OPTIONS;

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const cleanWebsite = website.trim();
      await updateProfileFields({
        company_name: name.trim() || null,
        company_website: cleanWebsite ? (/^https?:\/\//i.test(cleanWebsite) ? cleanWebsite : `https://${cleanWebsite}`) : null,
        company_country: country.trim() || null,
        timezone: timezone || null,
      });
      setSaved(true);
    } catch (err) {
      setError(settingsError(err));
    }
    setBusy(false);
  };

  const uploadLogo = async (file: File | undefined) => {
    if (!file) return;
    if (!supabase || !session) {
      setError("Sign in again to change the logo.");
      return;
    }
    if (!file.type.startsWith("image/")) {
      setError("Choose a PNG, JPG, WebP or SVG image.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError("Keep the logo under 2 MB.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const extension = (file.name.split(".").pop() || "png").toLowerCase();
      const path = `${session.user.id}/logo.${extension}`;
      const { error: uploadError } = await supabase.storage.from("company-logos").upload(path, file, { upsert: true, cacheControl: "3600" });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage.from("company-logos").getPublicUrl(path);
      await updateProfileFields({ company_logo_url: data.publicUrl });
      setLogoVersion((value) => value + 1);
    } catch (err) {
      setError(settingsError(err));
    }
    setUploading(false);
  };

  const logoUrl = profile?.company_logo_url ? `${profile.company_logo_url}${profile.company_logo_url.includes("?") ? "&" : "?"}v=${logoVersion}` : null;
  const initials = (name || profile?.email || "C").trim().slice(0, 1).toUpperCase();

  return (
    <Card>
      <SectionHeading title="Company profile" hint="Shown on invoices and across your workspace." />
      <div style={{ display: "grid", gap: "16px" }}>
        <div style={{ display: "flex", gap: "14px", alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ width: "64px", height: "64px", borderRadius: "14px", border: `1px solid ${BORDER}`, background: "#0F0F14", display: "grid", placeItems: "center", overflow: "hidden", fontSize: "24px", fontWeight: 700, color: "#C4B5FD" }}>
            {logoUrl ? <img src={logoUrl} alt="Company logo" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : initials}
          </span>
          <div style={{ display: "grid", gap: "6px" }}>
            <label style={{ ...ghostButtonStyle, display: "inline-flex", cursor: uploading ? "wait" : "pointer", opacity: uploading ? 0.7 : 1 }}>
              {uploading ? "Uploading…" : "Upload logo"}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" disabled={uploading} onChange={(event) => { void uploadLogo(event.target.files?.[0]); event.target.value = ""; }} style={{ display: "none" }} />
            </label>
            <span style={{ fontSize: "11.5px", color: MUTED }}>Square PNG, JPG, WebP or SVG, up to 2 MB.</span>
          </div>
        </div>

        <div style={{ display: "grid", gap: "14px", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
          <Field label="Company name">
            <input style={inputStyle} value={name} onChange={(event) => { setName(event.target.value); setSaved(false); }} placeholder="Acme Ltd." />
          </Field>
          <Field label="Website">
            <input style={inputStyle} value={website} onChange={(event) => { setWebsite(event.target.value); setSaved(false); }} placeholder="acme.com" inputMode="url" />
          </Field>
          <Field label="Country">
            <input style={inputStyle} value={country} onChange={(event) => { setCountry(event.target.value); setSaved(false); }} placeholder="Morocco" />
          </Field>
          <Field label="Timezone">
            <select style={inputStyle} value={timezone} onChange={(event) => { setTimezone(event.target.value); setSaved(false); }}>
              <option value="">Not set</option>
              {timezoneChoices.map((zone) => <option key={zone} value={zone}>{zone.replace(/_/g, " ")}</option>)}
            </select>
          </Field>
        </div>

        <SaveBar busy={busy} saved={saved} error={error} onSave={() => void save()} />
      </div>
    </Card>
  );
}

function statusStyle(color: string): React.CSSProperties {
  return { display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "12px", color };
}

function CompanyTeamSection() {
  const { session, profile } = useAuth();
  const [rows, setRows] = useState<WorkspaceMemberRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "member">("member");
  const [busy, setBusy] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const plan = planOf(profile?.plan);
  const seatLimit = PLAN_SEATS[plan] ?? 1;

  const reload = async () => {
    if (!supabase || !session) {
      setRows([]);
      return;
    }
    try {
      setRows(await loadWorkspaceMembers(supabase, session.user.id));
      setError(null);
    } catch (err) {
      setRows([]);
      setError(settingsError(err));
    }
  };

  useEffect(() => { void reload(); }, [session?.user.id]);

  const activeRows = (rows ?? []).filter((row) => row.status !== "removed");
  const seatsUsed = activeRows.length + 1;

  const invite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase || !session) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await inviteWorkspaceMember(supabase, email.trim(), role);
      setNotice(`Invite created for ${email.trim()}.`);
      setEmail("");
      setInviteOpen(false);
      await reload();
    } catch (err) {
      setError(settingsError(err));
    }
    setBusy(false);
  };

  const changeRole = async (row: WorkspaceMemberRow, nextRole: "admin" | "member") => {
    if (!supabase) return;
    setPendingId(row.id);
    setError(null);
    setNotice(null);
    try {
      const { error: updateError } = await supabase.from("workspace_members").update({ role: nextRole }).eq("id", row.id);
      if (updateError) throw updateError;
      setNotice(`${row.email} is now ${nextRole === "admin" ? "an admin" : "a member"}.`);
      await reload();
    } catch (err) {
      setError(settingsError(err));
    }
    setPendingId(null);
  };

  const remove = async (row: WorkspaceMemberRow) => {
    if (!supabase) return;
    if (!window.confirm(`Remove ${row.email} from the workspace?`)) return;
    setPendingId(row.id);
    setError(null);
    setNotice(null);
    try {
      const { error: updateError } = await supabase.from("workspace_members").update({ status: "removed" }).eq("id", row.id);
      if (updateError) throw updateError;
      setNotice(`${row.email} was removed.`);
      await reload();
    } catch (err) {
      setError(settingsError(err));
    }
    setPendingId(null);
  };

  const resend = async (row: WorkspaceMemberRow) => {
    if (!supabase) return;
    setPendingId(row.id);
    setError(null);
    setNotice(null);
    try {
      await inviteWorkspaceMember(supabase, row.email, row.role);
      setNotice(`Invite re-sent to ${row.email}.`);
      await reload();
    } catch (err) {
      setError(settingsError(err));
    }
    setPendingId(null);
  };

  return (
    <Card>
      <SectionHeading
        title="Team members"
        hint="People who can sign in to this company."
        action={
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <span style={{ fontSize: "12px", color: MUTED, border: `1px solid ${BORDER}`, borderRadius: "999px", padding: "5px 10px" }}>
              {seatsUsed} / {seatLimit} seats used
            </span>
            <button type="button" onClick={() => setInviteOpen((value) => !value)} aria-expanded={inviteOpen} style={buttonStyle}>Invite Member</button>
          </div>
        }
      />

      {inviteOpen && (
        <form onSubmit={invite} style={{ display: "grid", gap: "10px", background: "#0F0F14", border: `1px solid ${BORDER}`, borderRadius: "10px", padding: "12px", marginBottom: "12px" }}>
          <div style={{ display: "grid", gap: "10px", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
            <Field label="Email address">
              <input style={inputStyle} type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="teammate@company.com" />
            </Field>
            <Field label="Role">
              <select style={inputStyle} value={role} onChange={(event) => setRole(event.target.value as "admin" | "member")}>
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </select>
            </Field>
          </div>
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <button type="submit" disabled={busy || !email.trim()} style={{ ...buttonStyle, opacity: busy || !email.trim() ? 0.6 : 1 }}>{busy ? "Inviting…" : "Send invite"}</button>
            <button type="button" onClick={() => setInviteOpen(false)} style={ghostButtonStyle}>Cancel</button>
          </div>
        </form>
      )}

      {notice && <Notice tone="ok">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      <div style={{ overflowX: "auto", marginTop: notice || error ? "12px" : 0 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "680px" }}>
          <thead>
            <tr>
              <th style={headCellStyle}>Name</th>
              <th style={headCellStyle}>Email</th>
              <th style={headCellStyle}>Role</th>
              <th style={headCellStyle}>Status</th>
              <th style={headCellStyle}>Last login</th>
              <th style={headCellStyle}>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={cellStyle}>{profile?.full_name || "Workspace owner"}</td>
              <td style={cellStyle}>{profile?.email || session?.user.email || "—"}</td>
              <td style={cellStyle}>Admin</td>
              <td style={cellStyle}><span style={statusStyle("#34D399")}>Active</span></td>
              <td style={cellStyle}>This session</td>
              <td style={{ ...cellStyle, color: MUTED }}>Owner</td>
            </tr>
            {(rows ?? []).map((row) => (
              <tr key={row.id}>
                <td style={cellStyle}>{row.full_name || "—"}</td>
                <td style={cellStyle}>{row.email}</td>
                <td style={cellStyle}>{row.role === "admin" ? "Admin" : "Member"}</td>
                <td style={cellStyle}>
                  <span style={statusStyle(row.status === "active" ? "#34D399" : row.status === "removed" ? "#F87171" : "#C4B5FD")}>
                    {row.status === "active" ? "Active" : row.status === "removed" ? "Removed" : "Invited"}
                  </span>
                </td>
                <td style={{ ...cellStyle, color: row.status === "active" ? TEXT : MUTED }}>{row.status === "active" ? formatDate(row.joined_at) : "—"}</td>
                <td style={cellStyle}>
                  {row.status === "removed" ? (
                    <span style={{ color: MUTED }}>—</span>
                  ) : (
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                      <select
                        aria-label={`Change role for ${row.email}`}
                        title="Change role"
                        value={row.role}
                        disabled={pendingId === row.id}
                        onChange={(event) => void changeRole(row, event.target.value as "admin" | "member")}
                        style={{ ...inputStyle, width: "auto", padding: "5px 8px", fontSize: "12px" }}
                      >
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                      </select>
                      {row.status === "invited" && (
                        <button type="button" disabled={pendingId === row.id} onClick={() => void resend(row)} style={{ ...ghostButtonStyle, padding: "5px 9px", fontSize: "12px" }}>Resend Invite</button>
                      )}
                      <button type="button" disabled={pendingId === row.id} onClick={() => void remove(row)} style={{ ...ghostButtonStyle, padding: "5px 9px", fontSize: "12px", color: "#FCA5A5" }}>Remove</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows !== null && activeRows.length === 0 && !error && (
        <p style={{ margin: "12px 0 0", fontSize: "12.5px", color: MUTED }}>Only you so far. Invite a teammate to share this company.</p>
      )}
    </Card>
  );
}

function CompanyBillingSection({ onNavigate }: { onNavigate: (view: ViewName) => void }) {
  const { session, profile, updateProfileFields } = useAuth();
  const [invoices, setInvoices] = useState<InvoiceRow[] | null>(null);
  const [billingEmail, setBillingEmail] = useState(profile?.billing_email ?? "");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const plan = planOf(profile?.plan);

  useEffect(() => {
    setBillingEmail(profile?.billing_email ?? "");
  }, [profile?.billing_email]);

  useEffect(() => {
    if (!supabase || !session) return;
    let alive = true;
    loadInvoices(supabase, session.user.id)
      .then((rows) => { if (alive) setInvoices(rows); })
      .catch((err: unknown) => { if (alive) { setInvoices([]); setError(settingsError(err)); } });
    return () => { alive = false; };
  }, [session?.user.id]);

  const saveBillingEmail = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await updateProfileFields({ billing_email: billingEmail.trim() || null });
      setSaved(true);
    } catch (err) {
      setError(settingsError(err));
    }
    setBusy(false);
  };

  const downloadInvoice = (invoice: InvoiceRow) => {
    const csv = ["Number,Issued,Status,Amount,Currency", `${invoice.number},${invoice.issued_at},${invoice.status},${(invoice.amount_cents / 100).toFixed(2)},${invoice.currency}`].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${invoice.number}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <Card>
        <SectionHeading
          title="Current plan"
          hint="Credits renew automatically with your subscription."
          action={<button type="button" onClick={() => onNavigate("plans")} style={buttonStyle}>Upgrade / Downgrade</button>}
        />
        <div style={{ display: "grid", gap: "10px", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
          <div style={{ border: `1px solid ${BORDER}`, borderRadius: "10px", padding: "12px" }}>
            <span style={{ fontSize: "11px", color: MUTED, textTransform: "uppercase", letterSpacing: "0.06em" }}>Plan</span>
            <div style={{ fontSize: "18px", fontWeight: 650, marginTop: "4px" }}>{PLAN_LABEL[plan]}</div>
          </div>
          <div style={{ border: `1px solid ${BORDER}`, borderRadius: "10px", padding: "12px" }}>
            <span style={{ fontSize: "11px", color: MUTED, textTransform: "uppercase", letterSpacing: "0.06em" }}>Next billing date</span>
            <div style={{ fontSize: "18px", fontWeight: 650, marginTop: "4px" }}>{formatDate(profile?.credits_reset_at ?? null)}</div>
          </div>
          <div style={{ border: `1px solid ${BORDER}`, borderRadius: "10px", padding: "12px" }}>
            <span style={{ fontSize: "11px", color: MUTED, textTransform: "uppercase", letterSpacing: "0.06em" }}>Credits in plan</span>
            <div style={{ fontSize: "18px", fontWeight: 650, marginTop: "4px" }}>{String(profile?.credits_total ?? 0)}</div>
          </div>
        </div>
      </Card>

      <Card>
        <SectionHeading title="Payment method" hint="Card details are never stored in this app; invoices go to the billing email." />
        <div style={{ display: "grid", gap: "12px" }}>
          <Field label="Billing email">
            <input style={inputStyle} type="email" value={billingEmail} onChange={(event) => { setBillingEmail(event.target.value); setSaved(false); }} placeholder="billing@company.com" />
          </Field>
          <SaveBar busy={busy} saved={saved} error={error} onSave={() => void saveBillingEmail()} label="Save billing email" />
        </div>
      </Card>

      <Card>
        <SectionHeading title="Invoices history" hint="Every invoice issued to this account." />
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "520px" }}>
            <thead>
              <tr>
                <th style={headCellStyle}>Invoice</th>
                <th style={headCellStyle}>Issued</th>
                <th style={headCellStyle}>Amount</th>
                <th style={headCellStyle}>Status</th>
                <th style={headCellStyle}>Action</th>
              </tr>
            </thead>
            <tbody>
              {(invoices ?? []).map((invoice) => (
                <tr key={invoice.id}>
                  <td style={cellStyle}>{invoice.number}</td>
                  <td style={cellStyle}>{formatDate(invoice.issued_at)}</td>
                  <td style={cellStyle}>{(invoice.amount_cents / 100).toFixed(2)} {invoice.currency}</td>
                  <td style={cellStyle}>{invoice.status}</td>
                  <td style={cellStyle}>
                    <button type="button" onClick={() => downloadInvoice(invoice)} style={{ ...ghostButtonStyle, padding: "5px 9px", fontSize: "12px" }}>Download</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {invoices !== null && invoices.length === 0 && (
          <p style={{ margin: "12px 0 0", fontSize: "12.5px", color: MUTED }}>No invoices yet. They appear here after the first billing run.</p>
        )}
      </Card>
    </>
  );
}

function CompanySecuritySection({ onNavigate, onOpenTeam }: { onNavigate: (view: ViewName) => void; onOpenTeam: () => void }) {
  const { session, profile } = useAuth();
  const [mfaEnabled, setMfaEnabled] = useState<boolean | null>(null);
  const [members, setMembers] = useState<WorkspaceMemberRow[] | null>(null);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    supabase.auth.mfa
      .listFactors()
      .then(({ data }) => { if (alive) setMfaEnabled((data?.totp ?? []).some((factor) => factor.status === "verified")); })
      .catch(() => { if (alive) setMfaEnabled(null); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!supabase || !session) return;
    let alive = true;
    loadWorkspaceMembers(supabase, session.user.id)
      .then((rows) => { if (alive) setMembers(rows.filter((row) => row.status !== "removed")); })
      .catch(() => { if (alive) setMembers([]); });
    return () => { alive = false; };
  }, [session?.user.id]);

  const admins = (members ?? []).filter((row) => row.role === "admin").length + 1;

  return (
    <>
      <Card>
        <SectionHeading
          title="Sign-in & authentication"
          hint="How the signed-in owner accesses this company."
          action={<button type="button" onClick={() => onNavigate("account-settings")} style={ghostButtonStyle}>Manage sign-in</button>}
        />
        <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
          <Row label="Email" value={profile?.email || session?.user.email || "—"} />
          <Row label="Two-factor authentication" value={mfaEnabled === null ? "Unavailable" : mfaEnabled ? "On" : "Off"} />
          <Row label="Password" value="Managed in Account Settings" />
        </div>
      </Card>
      <Card>
        <SectionHeading
          title="Workspace access"
          hint="Admins can invite, remove and change roles."
          action={<button type="button" onClick={onOpenTeam} style={ghostButtonStyle}>Manage team</button>}
        />
        <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
          <Row label="Your role" value={profile?.workspace_role === "member" ? "Member" : "Admin"} />
          <Row label="Admins" value={String(admins)} />
          <Row label="Members" value={String((members ?? []).length + 1)} />
        </div>
      </Card>
    </>
  );
}

function CompanyUsageSection() {
  const { session, profile } = useAuth();
  const [usage, setUsage] = useState<UsagePoint[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase || !session) return;
    let alive = true;
    loadCreditUsage(supabase, session.user.id)
      .then((rows) => { if (alive) setUsage(rows); })
      .catch((err: unknown) => { if (alive) { setUsage([]); setError(settingsError(err)); } });
    return () => { alive = false; };
  }, [session?.user.id]);

  const plan = planOf(profile?.plan);
  const total = profile?.credits_total ?? 0;
  const used = profile?.credits_used ?? 0;
  const remaining = Math.max(0, total - used);

  return (
    <>
      <Card>
        <SectionHeading title="Credits" hint="Credit usage renews with your billing cycle." />
        <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
          <Row label="Plan" value={PLAN_LABEL[plan]} />
          <Row label="Included credits" value={String(total)} />
          <Row label="Used" value={String(used)} />
          <Row label="Remaining" value={String(remaining)} />
          <Row label="Renews on" value={formatDate(profile?.credits_reset_at ?? null)} />
        </div>
      </Card>
      <Card>
        <SectionHeading title="Last 30 days" hint="Credits used per day." />
        {usage && usage.length > 0 ? <UsageChart points={usage} /> : <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>{usage === null ? "Loading…" : "No usage in the last 30 days."}</p>}
        {error && <Notice tone="error">{error}</Notice>}
      </Card>
      <Card>
        <SectionHeading title="Workspace limits" hint="Enforced when you upload and process files." />
        <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
          <Row label="Files per task" value={String(MAX_FILES)} />
          <Row label="Maximum file size" value={formatBytes(MAX_FILE_BYTES)} />
          <Row label="Accepted formats" value={[...allowedExtensions].map((ext) => ext.toUpperCase()).join(", ")} />
          <Row label="Team seats" value={String(PLAN_SEATS[plan] ?? 1)} />
        </div>
      </Card>
    </>
  );
}

export function CompanySettingsPage({ onBack, onNavigate }: PageProps) {
  const { profile } = useAuth();
  const [active, setActive] = useState("profile");

  return (
    <SettingsPage
      title="Company Settings"
      subtitle="Your company identity, people, billing and access."
      plan={PLAN_LABEL[planOf(profile?.plan)]}
      onBack={onBack}
      sections={COMPANY_SECTIONS}
      active={active}
      onSelect={setActive}
    >
      {active === "profile" && <CompanyProfileSection />}
      {active === "team" && <CompanyTeamSection />}
      {active === "billing" && <CompanyBillingSection onNavigate={onNavigate} />}
      {active === "security" && <CompanySecuritySection onNavigate={onNavigate} onOpenTeam={() => setActive("team")} />}
      {active === "api" && (
        <>
          <ApiKeysPanel />
          <Card>
            <SectionHeading title="Integrations" hint="Connect outside tools to this workspace." />
            <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>No integrations are connected for this company yet.</p>
          </Card>
        </>
      )}
      {active === "usage" && <CompanyUsageSection />}
    </SettingsPage>
  );
}

/* ------------------------------------------------------------------ */
/* Enterprise workspace pages                                          */
/* ------------------------------------------------------------------ */

const cellStyle: React.CSSProperties = {
  padding: "10px 12px",
  borderBottom: `1px solid ${BORDER}`,
  fontSize: "12.5px",
  textAlign: "left",
  color: TEXT,
};

const headCellStyle: React.CSSProperties = { ...cellStyle, fontSize: "11px", letterSpacing: "0.06em", color: MUTED, textTransform: "uppercase" };

const ghostButtonStyle: React.CSSProperties = {
  ...buttonStyle,
  background: "transparent",
  border: `1px solid ${BORDER}`,
  color: TEXT,
  padding: "7px 12px",
};

function WorkspaceGeneralSection() {
  const { profile, updateProfileFields } = useAuth();
  const [name, setName] = useState(profile?.workspace_name ?? "");
  const [description, setDescription] = useState(profile?.workspace_description ?? "");
  const [icon, setIcon] = useState(profile?.workspace_icon ?? "🏢");
  const [color, setColor] = useState(profile?.workspace_color ?? WORKSPACE_COLORS[0]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(profile?.workspace_name ?? "");
    setDescription(profile?.workspace_description ?? "");
    setIcon(profile?.workspace_icon ?? "🏢");
    setColor(profile?.workspace_color ?? WORKSPACE_COLORS[0]);
  }, [profile?.id, profile?.workspace_name, profile?.workspace_description, profile?.workspace_icon, profile?.workspace_color]);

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
      <SectionHeading title="Workspace identity" hint="The name, icon and colour used across this workspace." />
      <div style={{ display: "grid", gap: "16px" }}>
        <div style={{ display: "flex", gap: "14px", alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ width: "56px", height: "56px", borderRadius: "14px", border: `1px solid ${BORDER}`, background: "#0F0F14", display: "grid", placeItems: "center", fontSize: "26px", boxShadow: `inset 0 0 0 2px ${color}33` }}>
            <span aria-hidden="true">{icon || "🏢"}</span>
          </span>
          <span style={{ fontSize: "12px", color: MUTED }}>Preview</span>
        </div>

        <div style={{ display: "grid", gap: "14px", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
          <Field label="Workspace name">
            <input style={inputStyle} value={name} onChange={(event) => { setName(event.target.value); setSaved(false); }} placeholder="Acme Legal" />
          </Field>
          <Field label="Description">
            <input style={inputStyle} value={description} onChange={(event) => { setDescription(event.target.value); setSaved(false); }} placeholder="Contracts and invoices for the legal team" />
          </Field>
        </div>

        <Field label="Icon">
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            {WORKSPACE_ICONS.map((option) => (
              <button
                key={option}
                type="button"
                aria-label={`Icon ${option}`}
                aria-pressed={icon === option}
                onClick={() => { setIcon(option); setSaved(false); }}
                style={{ width: "34px", height: "34px", borderRadius: "9px", border: `1px solid ${icon === option ? ACCENT : BORDER}`, background: icon === option ? "#1B1626" : "transparent", cursor: "pointer", fontSize: "16px" }}
              >
                {option}
              </button>
            ))}
            <input aria-label="Custom icon" style={{ ...inputStyle, width: "110px" }} value={icon} maxLength={4} onChange={(event) => { setIcon(event.target.value); setSaved(false); }} placeholder="Emoji" />
          </div>
        </Field>

        <Field label="Colour">
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            {WORKSPACE_COLORS.map((option) => (
              <button
                key={option}
                type="button"
                aria-label={`Colour ${option}`}
                aria-pressed={color === option}
                onClick={() => { setColor(option); setSaved(false); }}
                style={{ width: "28px", height: "28px", borderRadius: "50%", border: `2px solid ${color === option ? "#FFFFFF" : "transparent"}`, background: option, cursor: "pointer" }}
              />
            ))}
            <input aria-label="Custom colour" type="color" value={color} onChange={(event) => { setColor(event.target.value); setSaved(false); }} style={{ width: "34px", height: "30px", background: "transparent", border: `1px solid ${BORDER}`, borderRadius: "8px", padding: "2px", cursor: "pointer" }} />
          </div>
        </Field>

        <SaveBar busy={busy} saved={saved} error={error} onSave={() => void save()} />
      </div>
    </Card>
  );
}

function WorkspaceMembersSection({ onNavigate }: { onNavigate: (view: ViewName) => void }) {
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

  useEffect(() => { void reload(); }, [session?.user.id]);

  const choose = async (row: WorkspaceMemberRow, permission: "edit" | "view" | "comment") => {
    if (!supabase) return;
    setPendingId(row.id);
    setError(null);
    setNotice(null);
    try {
      const { error: updateError } = await supabase.from("workspace_members").update({ permission }).eq("id", row.id);
      if (updateError) throw updateError;
      setNotice(`${row.email}: ${permission === "edit" ? "can edit" : permission === "comment" ? "can comment" : "can view"}.`);
      await reload();
    } catch (err) {
      setError(settingsError(err));
    }
    setPendingId(null);
  };

  const members = (rows ?? []).filter((row) => row.status !== "removed");

  return (
    <Card>
      <SectionHeading title="Workspace members" hint="Company members with access to this workspace, and what they can do." />
      {notice && <Notice tone="ok">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      <div style={{ display: "grid", gap: "8px", marginTop: notice || error ? "12px" : 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", padding: "10px 0", borderBottom: `1px solid ${BORDER}` }}>
          <div style={{ display: "grid", gap: "2px" }}>
            <span style={{ fontSize: "13px", fontWeight: 600 }}>{profile?.full_name || "Workspace owner"}</span>
            <span style={{ fontSize: "12px", color: MUTED }}>{profile?.email || session?.user.email || "—"}</span>
          </div>
          <span style={{ fontSize: "12px", color: MUTED, border: `1px solid ${BORDER}`, borderRadius: "999px", padding: "4px 10px" }}>Owner · Can Edit</span>
        </div>

        {members.map((row) => (
          <div key={row.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", padding: "10px 0", borderBottom: `1px solid ${BORDER}`, flexWrap: "wrap" }}>
            <div style={{ display: "grid", gap: "2px", minWidth: "180px" }}>
              <span style={{ fontSize: "13px", fontWeight: 600 }}>{row.full_name || row.email}</span>
              <span style={{ fontSize: "12px", color: MUTED }}>{row.email} · {row.role === "admin" ? "Admin" : "Member"}</span>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12px", color: MUTED }}>
              Access
              <select
                aria-label={`Permission for ${row.email}`}
                value={row.permission ?? "view"}
                disabled={pendingId === row.id}
                onChange={(event) => void choose(row, event.target.value as "edit" | "view" | "comment")}
                style={{ ...inputStyle, width: "auto", padding: "6px 9px", fontSize: "12px" }}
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
          <p style={{ margin: 0, fontSize: "12.5px", color: MUTED }}>Nobody else has access yet. Invite teammates first, then set what they can do here.</p>
          <button type="button" onClick={() => onNavigate("company-settings")} style={ghostButtonStyle}>Invite from Company Settings</button>
        </div>
      )}
    </Card>
  );
}

function WorkspaceDefaultsSection() {
  const { profile, updateProfileFields } = useAuth();
  const [language, setLanguage] = useState(profile?.locale ?? "en");
  const [exportFormat, setExportFormat] = useState(profile?.default_export ?? "pdf");
  const [ocr, setOcr] = useState(profile?.ocr_quality ?? "standard");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLanguage(profile?.locale ?? "en");
    setExportFormat(profile?.default_export ?? "pdf");
    setOcr(profile?.ocr_quality ?? "standard");
  }, [profile?.id, profile?.locale, profile?.default_export, profile?.ocr_quality]);

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await updateProfileFields({ locale: language, default_export: exportFormat, ocr_quality: ocr });
      setSaved(true);
    } catch (err) {
      setError(settingsError(err));
    }
    setBusy(false);
  };

  return (
    <Card>
      <SectionHeading title="Defaults" hint="Used for new tasks unless you change them in the task." />
      <div style={{ display: "grid", gap: "14px" }}>
        <div style={{ display: "grid", gap: "14px", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
          <Field label="Default language">
            <select style={inputStyle} value={language} onChange={(event) => { setLanguage(event.target.value); setSaved(false); }}>
              <option value="ar">Arabic</option>
              <option value="en">English</option>
              <option value="fr">French</option>
            </select>
          </Field>
          <Field label="Default export">
            <select style={inputStyle} value={exportFormat} onChange={(event) => { setExportFormat(event.target.value); setSaved(false); }}>
              <option value="pdf">PDF</option>
              <option value="word">Word</option>
              <option value="excel">Excel</option>
            </select>
          </Field>
          <Field label="OCR quality">
            <select style={inputStyle} value={ocr} onChange={(event) => { setOcr(event.target.value); setSaved(false); }}>
              <option value="standard">Standard</option>
              <option value="high">High</option>
            </select>
          </Field>
        </div>
        <SaveBar busy={busy} saved={saved} error={error} onSave={() => void save()} />
      </div>
    </Card>
  );
}

function WorkspaceFilesSection({ onOpenDefaults }: { onOpenDefaults: () => void }) {
  return (
    <Card>
      <SectionHeading
        title="File settings"
        hint="Limits and formats applied to every file uploaded here."
        action={<button type="button" onClick={onOpenDefaults} style={ghostButtonStyle}>Open Default Settings</button>}
      />
      <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
        <Row label="Files per task" value={String(MAX_FILES)} />
        <Row label="Maximum file size" value={formatBytes(MAX_FILE_BYTES)} />
        <Row label="Accepted formats" value={[...allowedExtensions].map((ext) => ext.toUpperCase()).join(", ")} />
        <Row label="Privacy" value="Files are processed in your browser and never leave your device" />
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
      <SectionHeading title="Workspace notifications" hint="Where this account hears about file and workspace activity." />
      <div style={{ display: "grid", gap: "2px" }}>
        <Toggle checked={email} onChange={(next) => { setEmail(next); setSaved(false); }} label="Email notifications" description="Invites, billing and security messages." />
        <Toggle checked={inApp} onChange={(next) => { setInApp(next); setSaved(false); }} label="In-app notifications" description="The bell in the top bar." />
      </div>
      <div style={{ marginTop: "14px" }}>
        <SaveBar busy={busy} saved={saved} error={error} onSave={() => void save()} />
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
      {active === "members" && <WorkspaceMembersSection onNavigate={onNavigate} />}
      {active === "defaults" && <WorkspaceDefaultsSection />}
      {active === "files" && <WorkspaceFilesSection onOpenDefaults={() => setActive("defaults")} />}
      {active === "notifications" && <WorkspaceNotificationsSection />}
    </SettingsPage>
  );
}

export function TeamMembersPage({ onBack, onNavigate }: PageProps) {
  const { session, profile } = useAuth();
  const [rows, setRows] = useState<WorkspaceMemberRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"admin" | "member">("member");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const reload = async () => {
    if (!supabase || !session) return;
    try {
      setRows(await loadWorkspaceMembers(supabase, session.user.id));
      setError(null);
    } catch (err) {
      setRows([]);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => { void reload(); }, [session?.user.id]);

  const invite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase || !session) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await inviteWorkspaceMember(supabase, email.trim(), role);
      setNotice(`Invite sent to ${email.trim()}.`);
      setEmail("");
      setInviteOpen(false);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };

  return (
    <Shell title="Team Members" subtitle="People with access to this workspace." onBack={onBack}>
      <Card>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap", marginBottom: "12px" }}>
          <span style={{ fontSize: "13px", color: MUTED }}>{rows ? `${rows.length} invited` : "Loading…"}</span>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button type="button" onClick={() => onNavigate("workspace-settings")} style={ghostButtonStyle}>Workspace Settings</button>
            <button type="button" onClick={() => setInviteOpen((v) => !v)} style={buttonStyle} aria-expanded={inviteOpen}>Invite member</button>
          </div>
        </div>

        {inviteOpen && (
          <form onSubmit={invite} style={{ display: "grid", gap: "10px", background: "#0F0F14", border: `1px solid ${BORDER}`, borderRadius: "10px", padding: "12px", marginBottom: "12px" }}>
            <Field label="Email address">
              <input style={inputStyle} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="teammate@company.com" />
            </Field>
            <Field label="Role">
              <select style={inputStyle} value={role} onChange={(e) => setRole(e.target.value as "admin" | "member")}>
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </select>
            </Field>
            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
              <button type="submit" disabled={busy || !email.trim()} style={{ ...buttonStyle, opacity: busy || !email.trim() ? 0.6 : 1 }}>{busy ? "Inviting…" : "Send invite"}</button>
              <button type="button" onClick={() => setInviteOpen(false)} style={ghostButtonStyle}>Cancel</button>
            </div>
          </form>
        )}

        {notice && <Notice tone="ok">{notice}</Notice>}
        {error && <Notice tone="error">{error}</Notice>}

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "520px" }}>
            <thead>
              <tr>
                <th style={headCellStyle}>Email</th>
                <th style={headCellStyle}>Role</th>
                <th style={headCellStyle}>Status</th>
                <th style={headCellStyle}>Invited</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={cellStyle}>{profile?.email || session?.user.email || "—"}</td>
                <td style={cellStyle}>Admin</td>
                <td style={cellStyle}>Active</td>
                <td style={cellStyle}>{formatDate(profile?.created_at ?? null)}</td>
              </tr>
              {(rows ?? []).map((row) => (
                <tr key={row.id}>
                  <td style={cellStyle}>{row.email}</td>
                  <td style={cellStyle}>{row.role === "admin" ? "Admin" : "Member"}</td>
                  <td style={cellStyle}>{row.status === "active" ? "Active" : row.status === "removed" ? "Removed" : "Invited"}</td>
                  <td style={cellStyle}>{formatDate(row.invited_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows !== null && rows.length === 0 && !error && (
          <p style={{ margin: "12px 0 0", fontSize: "13px", color: MUTED }}>No team members yet. Invite your first teammate.</p>
        )}
      </Card>
    </Shell>
  );
}

function ApiKeysPanel() {
  const { session } = useAuth();
  const [keys, setKeys] = useState<ApiKeyRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [freshKey, setFreshKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const reload = async () => {
    if (!supabase || !session) return;
    try {
      setKeys(await loadApiKeys(supabase, session.user.id));
      setError(null);
    } catch (err) {
      setKeys([]);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => { void reload(); }, [session?.user.id]);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase || !session) return;
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const created = await createApiKey(supabase, name.trim() || "Workspace key");
      setFreshKey(created.api_key);
      setName("");
      setCreateOpen(false);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    setBusy(false);
  };

  const revoke = async (id: string) => {
    if (!supabase) return;
    try {
      await revokeApiKey(supabase, id);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const copy = async () => {
    if (!freshKey) return;
    try {
      await navigator.clipboard.writeText(freshKey);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Card>
      <SectionHeading
        title="API keys"
        hint="The full key is shown once, when it is created."
        action={<button type="button" onClick={() => setCreateOpen((v) => !v)} style={buttonStyle} aria-expanded={createOpen}>Create new key</button>}
      />

      {createOpen && (
        <form onSubmit={create} style={{ display: "grid", gap: "10px", background: "#0F0F14", border: `1px solid ${BORDER}`, borderRadius: "10px", padding: "12px", marginBottom: "12px" }}>
          <Field label="Key name">
            <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="Production server" />
          </Field>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button type="submit" disabled={busy} style={{ ...buttonStyle, opacity: busy ? 0.6 : 1 }}>{busy ? "Creating…" : "Create key"}</button>
            <button type="button" onClick={() => setCreateOpen(false)} style={ghostButtonStyle}>Cancel</button>
          </div>
        </form>
      )}

      {freshKey && (
        <div style={{ display: "grid", gap: "8px", background: "rgba(124,58,237,0.12)", border: `1px solid ${ACCENT}`, borderRadius: "10px", padding: "12px", marginBottom: "12px" }}>
          <span style={{ fontSize: "12px", color: MUTED }}>Copy this key now. It will not be shown again.</span>
          <code style={{ fontSize: "12px", wordBreak: "break-all", color: TEXT }}>{freshKey}</code>
          <div>
            <button type="button" onClick={copy} style={ghostButtonStyle}>{copied ? "Copied" : "Copy key"}</button>
          </div>
        </div>
      )}

      {error && <Notice tone="error">{error}</Notice>}

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: "560px" }}>
          <thead>
            <tr>
              <th style={headCellStyle}>Name</th>
              <th style={headCellStyle}>Key</th>
              <th style={headCellStyle}>Created</th>
              <th style={headCellStyle}>Status</th>
              <th style={headCellStyle}>Action</th>
            </tr>
          </thead>
          <tbody>
            {(keys ?? []).map((key) => (
              <tr key={key.id}>
                <td style={cellStyle}>{key.name}</td>
                <td style={cellStyle}><code style={{ fontSize: "11.5px", color: MUTED }}>{key.key_prefix}…</code></td>
                <td style={cellStyle}>{formatDate(key.created_at)}</td>
                <td style={cellStyle}>{key.revoked_at ? "Revoked" : "Active"}</td>
                <td style={cellStyle}>
                  {key.revoked_at ? <span style={{ color: MUTED }}>—</span> : (
                    <button type="button" onClick={() => void revoke(key.id)} style={{ ...ghostButtonStyle, padding: "4px 10px", fontSize: "12px" }}>Revoke</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {keys !== null && keys.length === 0 && !error && (
        <p style={{ margin: "12px 0 0", fontSize: "13px", color: MUTED }}>No API keys yet. Create one to connect your own tools.</p>
      )}
    </Card>
  );
}

export function DeveloperApiPage({ onBack }: PageProps) {
  return (
    <Shell title="Developer API" subtitle="Keys that let your own systems call the workspace." onBack={onBack}>
      <ApiKeysPanel />
    </Shell>
  );
}

export function WorkspaceAdminOnlyPage({ onBack }: PageProps) {
  return (
    <Shell title="Workspace" subtitle="This area is for Enterprise workspace admins." onBack={onBack}>
      <Card>
        <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>
          Upgrade to Enterprise, or ask your workspace admin for access.
        </p>
      </Card>
    </Shell>
  );
}
