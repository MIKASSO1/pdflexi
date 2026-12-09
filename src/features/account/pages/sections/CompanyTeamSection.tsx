import { useEffect, useState } from "react";
import {
  formatDate,
  inviteWorkspaceMember,
  loadWorkspaceMembers,
  planOf,
  type WorkspaceMemberRow,
} from "../../../../lib/accountData";
import { supabase } from "../../../../lib/supabaseClient";
import { useAuth } from "../../../auth/AuthProvider";
import { Card } from "../../components/AccountCard";
import { Field } from "../../components/AccountField";
import { Notice } from "../../components/AccountNotice";
import { SectionHeading, settingsError } from "../../components/SettingsLayout";
import {
  BORDER,
  MUTED,
  buttonStyle,
  cellStyle,
  ghostButtonStyle,
  headCellStyle,
  inputStyle,
  TEXT,
} from "../../components/accountStyles";
import { PLAN_SEATS } from "./plans";

function statusStyle(color: string): React.CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    fontSize: "12px",
    color,
  };
}

export function CompanyTeamSection() {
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
