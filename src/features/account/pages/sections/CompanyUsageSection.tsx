import { useEffect, useState } from "react";
import {
  MAX_FILE_BYTES,
  MAX_FILES,
  allowedExtensions,
} from "../../../../lib/files.mjs";
import {
  PLAN_LABEL,
  formatBytes,
  formatDate,
  loadCreditUsage,
  planOf,
  type UsagePoint,
} from "../../../../lib/accountData";
import { supabase } from "../../../../lib/supabaseClient";
import { useAuth } from "../../../auth/AuthProvider";
import { Card } from "../../components/AccountCard";
import { Notice } from "../../components/AccountNotice";
import { Row, UsageChart } from "../../components/AccountStats";
import { SectionHeading, settingsError } from "../../components/SettingsLayout";
import { MUTED } from "../../components/accountStyles";
import { PLAN_SEATS } from "./plans";

export function CompanyUsageSection() {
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
