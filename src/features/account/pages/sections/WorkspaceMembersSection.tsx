import { useEffect, useState } from "react";
import type { ViewName } from "../../../../app/router";
import {
  loadWorkspaceMembers,
  type WorkspaceMemberRow,
} from "../../../../lib/accountData";
import { supabase } from "../../../../lib/supabaseClient";
import { useAuth } from "../../../auth/AuthProvider";
import { Card } from "../../components/AccountCard";
import { Notice } from "../../components/AccountNotice";
import { SectionHeading, settingsError } from "../../components/SettingsLayout";
import {
  BORDER,
  ghostButtonStyle,
  inputStyle,
  MUTED,
} from "../../components/accountStyles";

export function WorkspaceMembersSection({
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
