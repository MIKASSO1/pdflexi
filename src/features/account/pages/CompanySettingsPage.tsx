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
  formatDate,
  inviteWorkspaceMember,
  loadCreditUsage,
  loadInvoices,
  loadWorkspaceMembers,
  planOf,
  type InvoiceRow,
  type UsagePoint,
  type WorkspaceMemberRow,
} from "../../../lib/accountData";
import { supabase } from "../../../lib/supabaseClient";
import { useAuth } from "../../auth/AuthProvider";
import type { PageProps, SettingsSection } from "../types";
import { Card } from "../components/AccountCard";
import { Field } from "../components/AccountField";
import { Notice } from "../components/AccountNotice";
import { Row, UsageChart } from "../components/AccountStats";
import { ApiKeysPanel } from "../components/ApiKeysPanel";
import {
  SaveBar,
  SectionHeading,
  SettingsPage,
  settingsError,
} from "../components/SettingsLayout";
import {
  BORDER,
  buttonStyle,
  cellStyle,
  ghostButtonStyle,
  headCellStyle,
  inputStyle,
  MUTED,
  TEXT,
} from "../components/accountStyles";

const COMPANY_SECTIONS: SettingsSection[] = [
  { id: "profile", label: "Company Profile", icon: "🏢" },
  { id: "team", label: "Team Members", icon: "👥" },
  { id: "billing", label: "Billing & Subscription", icon: "💳" },
  { id: "security", label: "Security", icon: "🔒" },
  { id: "api", label: "API & Integrations", icon: "🔌" },
  { id: "usage", label: "Usage & Limits", icon: "📊" },
];

/** Seats included in each plan; the counter on Team Members reads from this. */
const PLAN_SEATS: Record<string, number> = {
  free: 1,
  core: 3,
  professional: 5,
  enterprise: 10,
};

const FALLBACK_TIMEZONES = [
  "UTC",
  "Africa/Casablanca",
  "Africa/Cairo",
  "Europe/Paris",
  "Europe/London",
  "America/New_York",
  "Asia/Dubai",
  "Asia/Riyadh",
];

const TIMEZONE_OPTIONS: string[] = (() => {
  const intl = Intl as unknown as {
    supportedValuesOf?: (key: string) => string[];
  };
  try {
    const list = intl.supportedValuesOf?.("timeZone");
    if (list && list.length > 0) return list;
  } catch {
    /* older engines fall through to the short list */
  }
  return FALLBACK_TIMEZONES;
})();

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
  }, [
    profile?.id,
    profile?.company_name,
    profile?.company_website,
    profile?.company_country,
    profile?.timezone,
  ]);

  const timezoneChoices =
    timezone && !TIMEZONE_OPTIONS.includes(timezone)
      ? [timezone, ...TIMEZONE_OPTIONS]
      : TIMEZONE_OPTIONS;

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const cleanWebsite = website.trim();
      await updateProfileFields({
        company_name: name.trim() || null,
        company_website: cleanWebsite
          ? /^https?:\/\//i.test(cleanWebsite)
            ? cleanWebsite
            : `https://${cleanWebsite}`
          : null,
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
      const { error: uploadError } = await supabase.storage
        .from("company-logos")
        .upload(path, file, { upsert: true, cacheControl: "3600" });
      if (uploadError) throw uploadError;
      const { data } = supabase.storage
        .from("company-logos")
        .getPublicUrl(path);
      await updateProfileFields({ company_logo_url: data.publicUrl });
      setLogoVersion((value) => value + 1);
    } catch (err) {
      setError(settingsError(err));
    }
    setUploading(false);
  };

  const logoUrl = profile?.company_logo_url
    ? `${profile.company_logo_url}${profile.company_logo_url.includes("?") ? "&" : "?"}v=${logoVersion}`
    : null;
  const initials = (name || profile?.email || "C")
    .trim()
    .slice(0, 1)
    .toUpperCase();

  return (
    <Card>
      <SectionHeading
        title="Company profile"
        hint="Shown on invoices and across your workspace."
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
              width: "64px",
              height: "64px",
              borderRadius: "14px",
              border: `1px solid ${BORDER}`,
              background: "#0F0F14",
              display: "grid",
              placeItems: "center",
              overflow: "hidden",
              fontSize: "24px",
              fontWeight: 700,
              color: "#C4B5FD",
            }}
          >
            {logoUrl ? (
              <img
                src={logoUrl}
                alt="Company logo"
                style={{ width: "100%", height: "100%", objectFit: "cover" }}
              />
            ) : (
              initials
            )}
          </span>
          <div style={{ display: "grid", gap: "6px" }}>
            <label
              style={{
                ...ghostButtonStyle,
                display: "inline-flex",
                cursor: uploading ? "wait" : "pointer",
                opacity: uploading ? 0.7 : 1,
              }}
            >
              {uploading ? "Uploading…" : "Upload logo"}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                disabled={uploading}
                onChange={(event) => {
                  void uploadLogo(event.target.files?.[0]);
                  event.target.value = "";
                }}
                style={{ display: "none" }}
              />
            </label>
            <span style={{ fontSize: "11.5px", color: MUTED }}>
              Square PNG, JPG, WebP or SVG, up to 2 MB.
            </span>
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gap: "14px",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
          }}
        >
          <Field label="Company name">
            <input
              style={inputStyle}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                setSaved(false);
              }}
              placeholder="Acme Ltd."
            />
          </Field>
          <Field label="Website">
            <input
              style={inputStyle}
              value={website}
              onChange={(event) => {
                setWebsite(event.target.value);
                setSaved(false);
              }}
              placeholder="acme.com"
              inputMode="url"
            />
          </Field>
          <Field label="Country">
            <input
              style={inputStyle}
              value={country}
              onChange={(event) => {
                setCountry(event.target.value);
                setSaved(false);
              }}
              placeholder="Morocco"
            />
          </Field>
          <Field label="Timezone">
            <select
              style={inputStyle}
              value={timezone}
              onChange={(event) => {
                setTimezone(event.target.value);
                setSaved(false);
              }}
            >
              <option value="">Not set</option>
              {timezoneChoices.map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replace(/_/g, " ")}
                </option>
              ))}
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

function statusStyle(color: string): React.CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    fontSize: "12px",
    color,
  };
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

  useEffect(() => {
    void reload();
  }, [session?.user.id]);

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

  const changeRole = async (
    row: WorkspaceMemberRow,
    nextRole: "admin" | "member",
  ) => {
    if (!supabase) return;
    setPendingId(row.id);
    setError(null);
    setNotice(null);
    try {
      const { error: updateError } = await supabase
        .from("workspace_members")
        .update({ role: nextRole })
        .eq("id", row.id);
      if (updateError) throw updateError;
      setNotice(
        `${row.email} is now ${nextRole === "admin" ? "an admin" : "a member"}.`,
      );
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
      const { error: updateError } = await supabase
        .from("workspace_members")
        .update({ status: "removed" })
        .eq("id", row.id);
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
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              flexWrap: "wrap",
            }}
          >
            <span
              style={{
                fontSize: "12px",
                color: MUTED,
                border: `1px solid ${BORDER}`,
                borderRadius: "999px",
                padding: "5px 10px",
              }}
            >
              {seatsUsed} / {seatLimit} seats used
            </span>
            <button
              type="button"
              onClick={() => setInviteOpen((value) => !value)}
              aria-expanded={inviteOpen}
              style={buttonStyle}
            >
              Invite Member
            </button>
          </div>
        }
      />

      {inviteOpen && (
        <form
          onSubmit={invite}
          style={{
            display: "grid",
            gap: "10px",
            background: "#0F0F14",
            border: `1px solid ${BORDER}`,
            borderRadius: "10px",
            padding: "12px",
            marginBottom: "12px",
          }}
        >
          <div
            style={{
              display: "grid",
              gap: "10px",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            }}
          >
            <Field label="Email address">
              <input
                style={inputStyle}
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="teammate@company.com"
              />
            </Field>
            <Field label="Role">
              <select
                style={inputStyle}
                value={role}
                onChange={(event) =>
                  setRole(event.target.value as "admin" | "member")
                }
              >
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </select>
            </Field>
          </div>
          <div
            style={{
              display: "flex",
              gap: "8px",
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <button
              type="submit"
              disabled={busy || !email.trim()}
              style={{
                ...buttonStyle,
                opacity: busy || !email.trim() ? 0.6 : 1,
              }}
            >
              {busy ? "Inviting…" : "Send invite"}
            </button>
            <button
              type="button"
              onClick={() => setInviteOpen(false)}
              style={ghostButtonStyle}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {notice && <Notice tone="ok">{notice}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}

      <div
        style={{ overflowX: "auto", marginTop: notice || error ? "12px" : 0 }}
      >
        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            minWidth: "680px",
          }}
        >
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
              <td style={cellStyle}>
                {profile?.full_name || "Workspace owner"}
              </td>
              <td style={cellStyle}>
                {profile?.email || session?.user.email || "—"}
              </td>
              <td style={cellStyle}>Admin</td>
              <td style={cellStyle}>
                <span style={statusStyle("#34D399")}>Active</span>
              </td>
              <td style={cellStyle}>This session</td>
              <td style={{ ...cellStyle, color: MUTED }}>Owner</td>
            </tr>
            {(rows ?? []).map((row) => (
              <tr key={row.id}>
                <td style={cellStyle}>{row.full_name || "—"}</td>
                <td style={cellStyle}>{row.email}</td>
                <td style={cellStyle}>
                  {row.role === "admin" ? "Admin" : "Member"}
                </td>
                <td style={cellStyle}>
                  <span
                    style={statusStyle(
                      row.status === "active"
                        ? "#34D399"
                        : row.status === "removed"
                          ? "#F87171"
                          : "#C4B5FD",
                    )}
                  >
                    {row.status === "active"
                      ? "Active"
                      : row.status === "removed"
                        ? "Removed"
                        : "Invited"}
                  </span>
                </td>
                <td
                  style={{
                    ...cellStyle,
                    color: row.status === "active" ? TEXT : MUTED,
                  }}
                >
                  {row.status === "active" ? formatDate(row.joined_at) : "—"}
                </td>
                <td style={cellStyle}>
                  {row.status === "removed" ? (
                    <span style={{ color: MUTED }}>—</span>
                  ) : (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "6px",
                        flexWrap: "wrap",
                      }}
                    >
                      <select
                        aria-label={`Change role for ${row.email}`}
                        title="Change role"
                        value={row.role}
                        disabled={pendingId === row.id}
                        onChange={(event) =>
                          void changeRole(
                            row,
                            event.target.value as "admin" | "member",
                          )
                        }
                        style={{
                          ...inputStyle,
                          width: "auto",
                          padding: "5px 8px",
                          fontSize: "12px",
                        }}
                      >
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                      </select>
                      {row.status === "invited" && (
                        <button
                          type="button"
                          disabled={pendingId === row.id}
                          onClick={() => void resend(row)}
                          style={{
                            ...ghostButtonStyle,
                            padding: "5px 9px",
                            fontSize: "12px",
                          }}
                        >
                          Resend Invite
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={pendingId === row.id}
                        onClick={() => void remove(row)}
                        style={{
                          ...ghostButtonStyle,
                          padding: "5px 9px",
                          fontSize: "12px",
                          color: "#FCA5A5",
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows !== null && activeRows.length === 0 && !error && (
        <p style={{ margin: "12px 0 0", fontSize: "12.5px", color: MUTED }}>
          Only you so far. Invite a teammate to share this company.
        </p>
      )}
    </Card>
  );
}

function CompanyBillingSection({
  onNavigate,
}: {
  onNavigate: (view: ViewName) => void;
}) {
  const { session, profile, updateProfileFields } = useAuth();
  const [invoices, setInvoices] = useState<InvoiceRow[] | null>(null);
  const [billingEmail, setBillingEmail] = useState(
    profile?.billing_email ?? "",
  );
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
      .then((rows) => {
        if (alive) setInvoices(rows);
      })
      .catch((err: unknown) => {
        if (alive) {
          setInvoices([]);
          setError(settingsError(err));
        }
      });
    return () => {
      alive = false;
    };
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
    const csv = [
      "Number,Issued,Status,Amount,Currency",
      `${invoice.number},${invoice.issued_at},${invoice.status},${(invoice.amount_cents / 100).toFixed(2)},${invoice.currency}`,
    ].join("\n");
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
          action={
            <button
              type="button"
              onClick={() => onNavigate("plans")}
              style={buttonStyle}
            >
              Upgrade / Downgrade
            </button>
          }
        />
        <div
          style={{
            display: "grid",
            gap: "10px",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          }}
        >
          <div
            style={{
              border: `1px solid ${BORDER}`,
              borderRadius: "10px",
              padding: "12px",
            }}
          >
            <span
              style={{
                fontSize: "11px",
                color: MUTED,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
              }}
            >
              Plan
            </span>
            <div
              style={{ fontSize: "18px", fontWeight: 650, marginTop: "4px" }}
            >
              {PLAN_LABEL[plan]}
            </div>
          </div>
          <div
            style={{
              border: `1px solid ${BORDER}`,
              borderRadius: "10px",
              padding: "12px",
            }}
          >
            <span
              style={{
                fontSize: "11px",
                color: MUTED,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
              }}
            >
              Next billing date
            </span>
            <div
              style={{ fontSize: "18px", fontWeight: 650, marginTop: "4px" }}
            >
              {formatDate(profile?.credits_reset_at ?? null)}
            </div>
          </div>
          <div
            style={{
              border: `1px solid ${BORDER}`,
              borderRadius: "10px",
              padding: "12px",
            }}
          >
            <span
              style={{
                fontSize: "11px",
                color: MUTED,
                textTransform: "uppercase",
                letterSpacing: "0.06em",
              }}
            >
              Credits in plan
            </span>
            <div
              style={{ fontSize: "18px", fontWeight: 650, marginTop: "4px" }}
            >
              {String(profile?.credits_total ?? 0)}
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <SectionHeading
          title="Payment method"
          hint="Card details are never stored in this app; invoices go to the billing email."
        />
        <div style={{ display: "grid", gap: "12px" }}>
          <Field label="Billing email">
            <input
              style={inputStyle}
              type="email"
              value={billingEmail}
              onChange={(event) => {
                setBillingEmail(event.target.value);
                setSaved(false);
              }}
              placeholder="billing@company.com"
            />
          </Field>
          <SaveBar
            busy={busy}
            saved={saved}
            error={error}
            onSave={() => void saveBillingEmail()}
            label="Save billing email"
          />
        </div>
      </Card>

      <Card>
        <SectionHeading
          title="Invoices history"
          hint="Every invoice issued to this account."
        />
        <div style={{ overflowX: "auto" }}>
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              minWidth: "520px",
            }}
          >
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
                  <td style={cellStyle}>
                    {(invoice.amount_cents / 100).toFixed(2)} {invoice.currency}
                  </td>
                  <td style={cellStyle}>{invoice.status}</td>
                  <td style={cellStyle}>
                    <button
                      type="button"
                      onClick={() => downloadInvoice(invoice)}
                      style={{
                        ...ghostButtonStyle,
                        padding: "5px 9px",
                        fontSize: "12px",
                      }}
                    >
                      Download
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {invoices !== null && invoices.length === 0 && (
          <p style={{ margin: "12px 0 0", fontSize: "12.5px", color: MUTED }}>
            No invoices yet. They appear here after the first billing run.
          </p>
        )}
      </Card>
    </>
  );
}

function CompanySecuritySection({
  onNavigate,
  onOpenTeam,
}: {
  onNavigate: (view: ViewName) => void;
  onOpenTeam: () => void;
}) {
  const { session, profile } = useAuth();
  const [mfaEnabled, setMfaEnabled] = useState<boolean | null>(null);
  const [members, setMembers] = useState<WorkspaceMemberRow[] | null>(null);

  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    supabase.auth.mfa
      .listFactors()
      .then(({ data }) => {
        if (alive)
          setMfaEnabled(
            (data?.totp ?? []).some((factor) => factor.status === "verified"),
          );
      })
      .catch(() => {
        if (alive) setMfaEnabled(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!supabase || !session) return;
    let alive = true;
    loadWorkspaceMembers(supabase, session.user.id)
      .then((rows) => {
        if (alive) setMembers(rows.filter((row) => row.status !== "removed"));
      })
      .catch(() => {
        if (alive) setMembers([]);
      });
    return () => {
      alive = false;
    };
  }, [session?.user.id]);

  const admins =
    (members ?? []).filter((row) => row.role === "admin").length + 1;

  return (
    <>
      <Card>
        <SectionHeading
          title="Sign-in & authentication"
          hint="How the signed-in owner accesses this company."
          action={
            <button
              type="button"
              onClick={() => onNavigate("account-settings")}
              style={ghostButtonStyle}
            >
              Manage sign-in
            </button>
          }
        />
        <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
          <Row
            label="Email"
            value={profile?.email || session?.user.email || "—"}
          />
          <Row
            label="Two-factor authentication"
            value={
              mfaEnabled === null ? "Unavailable" : mfaEnabled ? "On" : "Off"
            }
          />
          <Row label="Password" value="Managed in Account Settings" />
        </div>
      </Card>
      <Card>
        <SectionHeading
          title="Workspace access"
          hint="Admins can invite, remove and change roles."
          action={
            <button type="button" onClick={onOpenTeam} style={ghostButtonStyle}>
              Manage team
            </button>
          }
        />
        <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
          <Row
            label="Your role"
            value={profile?.workspace_role === "member" ? "Member" : "Admin"}
          />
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
      .then((rows) => {
        if (alive) setUsage(rows);
      })
      .catch((err: unknown) => {
        if (alive) {
          setUsage([]);
          setError(settingsError(err));
        }
      });
    return () => {
      alive = false;
    };
  }, [session?.user.id]);

  const plan = planOf(profile?.plan);
  const total = profile?.credits_total ?? 0;
  const used = profile?.credits_used ?? 0;
  const remaining = Math.max(0, total - used);

  return (
    <>
      <Card>
        <SectionHeading
          title="Credits"
          hint="Credit usage renews with your billing cycle."
        />
        <div style={{ display: "grid", gap: "8px", fontSize: "13px" }}>
          <Row label="Plan" value={PLAN_LABEL[plan]} />
          <Row label="Included credits" value={String(total)} />
          <Row label="Used" value={String(used)} />
          <Row label="Remaining" value={String(remaining)} />
          <Row
            label="Renews on"
            value={formatDate(profile?.credits_reset_at ?? null)}
          />
        </div>
      </Card>
      <Card>
        <SectionHeading title="Last 30 days" hint="Credits used per day." />
        {usage && usage.length > 0 ? (
          <UsageChart points={usage} />
        ) : (
          <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>
            {usage === null ? "Loading…" : "No usage in the last 30 days."}
          </p>
        )}
        {error && <Notice tone="error">{error}</Notice>}
      </Card>
      <Card>
        <SectionHeading
          title="Workspace limits"
          hint="Enforced when you upload and process files."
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
      {active === "billing" && (
        <CompanyBillingSection onNavigate={onNavigate} />
      )}
      {active === "security" && (
        <CompanySecuritySection
          onNavigate={onNavigate}
          onOpenTeam={() => setActive("team")}
        />
      )}
      {active === "api" && (
        <>
          <ApiKeysPanel />
          <Card>
            <SectionHeading
              title="Integrations"
              hint="Connect outside tools to this workspace."
            />
            <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>
              No integrations are connected for this company yet.
            </p>
          </Card>
        </>
      )}
      {active === "usage" && <CompanyUsageSection />}
    </SettingsPage>
  );
}
