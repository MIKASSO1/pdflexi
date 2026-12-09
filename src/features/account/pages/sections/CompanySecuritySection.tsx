import { useEffect, useState } from "react";
import type { ViewName } from "../../../../app/router";
import {
  loadWorkspaceMembers,
  type WorkspaceMemberRow,
} from "../../../../lib/accountData";
import { supabase } from "../../../../lib/supabaseClient";
import { useAuth } from "../../../auth/AuthProvider";
import { Card } from "../../components/AccountCard";
import { Row } from "../../components/AccountStats";
import { SectionHeading } from "../../components/SettingsLayout";
import { ghostButtonStyle } from "../../components/accountStyles";

export function CompanySecuritySection({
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
