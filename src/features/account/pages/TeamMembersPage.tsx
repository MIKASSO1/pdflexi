import { useEffect, useState } from "react";
import {
  formatDate,
  inviteWorkspaceMember,
  loadWorkspaceMembers,
  type WorkspaceMemberRow,
} from "../../../lib/accountData";
import { supabase } from "../../../lib/supabaseClient";
import { useAuth } from "../../auth/AuthProvider";
import type { PageProps } from "../types";
import { Card } from "../components/AccountCard";
import { Field } from "../components/AccountField";
import { Notice } from "../components/AccountNotice";
import { Shell } from "../components/AccountShell";
import {
  BORDER,
  buttonStyle,
  cellStyle,
  ghostButtonStyle,
  headCellStyle,
  inputStyle,
  MUTED,
} from "../components/accountStyles";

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

  useEffect(() => {
    void reload();
  }, [session?.user.id]);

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
    <Shell
      title="Team Members"
      subtitle="People with access to this workspace."
      onBack={onBack}
    >
      <Card>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            flexWrap: "wrap",
            marginBottom: "12px",
          }}
        >
          <span style={{ fontSize: "13px", color: MUTED }}>
            {rows ? `${rows.length} invited` : "Loading…"}
          </span>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => onNavigate("workspace-settings")}
              style={ghostButtonStyle}
            >
              Workspace Settings
            </button>
            <button
              type="button"
              onClick={() => setInviteOpen((v) => !v)}
              style={buttonStyle}
              aria-expanded={inviteOpen}
            >
              Invite member
            </button>
          </div>
        </div>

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
            <Field label="Email address">
              <input
                style={inputStyle}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="teammate@company.com"
              />
            </Field>
            <Field label="Role">
              <select
                style={inputStyle}
                value={role}
                onChange={(e) => setRole(e.target.value as "admin" | "member")}
              >
                <option value="member">Member</option>
                <option value="admin">Admin</option>
              </select>
            </Field>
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
                <th style={headCellStyle}>Email</th>
                <th style={headCellStyle}>Role</th>
                <th style={headCellStyle}>Status</th>
                <th style={headCellStyle}>Invited</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={cellStyle}>
                  {profile?.email || session?.user.email || "—"}
                </td>
                <td style={cellStyle}>Admin</td>
                <td style={cellStyle}>Active</td>
                <td style={cellStyle}>
                  {formatDate(profile?.created_at ?? null)}
                </td>
              </tr>
              {(rows ?? []).map((row) => (
                <tr key={row.id}>
                  <td style={cellStyle}>{row.email}</td>
                  <td style={cellStyle}>
                    {row.role === "admin" ? "Admin" : "Member"}
                  </td>
                  <td style={cellStyle}>
                    {row.status === "active"
                      ? "Active"
                      : row.status === "removed"
                        ? "Removed"
                        : "Invited"}
                  </td>
                  <td style={cellStyle}>{formatDate(row.invited_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows !== null && rows.length === 0 && !error && (
          <p style={{ margin: "12px 0 0", fontSize: "13px", color: MUTED }}>
            No team members yet. Invite your first teammate.
          </p>
        )}
      </Card>
    </Shell>
  );
}
