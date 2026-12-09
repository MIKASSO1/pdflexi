import { useEffect, useState } from "react";
import {
  PLAN_LABEL,
  formatDate,
  loadCreditUsage,
  loadInvoices,
  planOf,
  type InvoiceRow,
  type UsagePoint,
} from "../../../lib/accountData";
import { supabase } from "../../../lib/supabaseClient";
import { useAuth } from "../../auth/AuthProvider";
import type { PageProps } from "../types";
import { Card } from "../components/AccountCard";
import { Notice } from "../components/AccountNotice";
import { Shell } from "../components/AccountShell";
import { ProgressBar } from "../components/AccountProgressBar";
import { Row, UsageChart, csvDownload } from "../components/AccountStats";
import {
  ACCENT,
  BORDER,
  buttonStyle,
  CARD,
  MUTED,
  tableCellStyle,
  tableHeadStyle,
  TEXT,
} from "../components/accountStyles";

/** The same four plans as the pricing page, trimmed to the cards. */
const PLANS: {
  id: "free" | "core" | "professional" | "enterprise";
  name: string;
  price: string;
  note: string;
  features: string[];
}[] = [
  {
    id: "free",
    name: "Free",
    price: "$0",
    note: "Everything you need to start.",
    features: ["PDF editing", "3 files a day", "Standard processing"],
  },
  {
    id: "core",
    name: "Core",
    price: "$12",
    note: "For regular document work.",
    features: ["Unlimited editing", "Priority queue", "100 GB storage"],
  },
  {
    id: "professional",
    name: "Professional",
    price: "$45",
    note: "For daily professional use.",
    features: ["Everything in Core", "Priority Support", "Advanced tools"],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    price: "Custom",
    note: "For teams and compliance.",
    features: [
      "Everything in Professional",
      "Priority Support",
      "Company Settings",
    ],
  },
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
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, [session?.user.id]);

  const monthUsed = usage
    ? usage.reduce((sum, point) => sum + point.credits_used, 0)
    : used;

  return (
    <Shell
      title="Billing & Plans"
      subtitle="Your credits, usage and the plans available to you."
      onBack={onBack}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
          gap: "14px",
        }}
      >
        <Card>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "baseline",
              gap: "10px",
            }}
          >
            <strong style={{ fontSize: "16px" }}>
              {PLAN_LABEL[plan]} plan
            </strong>
            <button
              type="button"
              onClick={() => onNavigate("plans")}
              style={{
                ...buttonStyle,
                background: "transparent",
                border: `1px solid ${BORDER}`,
                color: TEXT,
                padding: "7px 14px",
              }}
            >
              Manage
            </button>
          </div>
          <p style={{ margin: "4px 0 0", fontSize: "12.5px", color: MUTED }}>
            {total > 0
              ? `${remaining} of ${total} credits remaining`
              : "Credits remaining"}
            {profile?.credits_reset_at
              ? ` · Renews ${formatDate(profile.credits_reset_at)}`
              : ""}
          </p>
          <div style={{ marginTop: "12px", display: "grid", gap: "6px" }}>
            <ProgressBar value={used} total={total} />
            <span style={{ fontSize: "11.5px", color: MUTED }}>
              {used} used · {remaining} left
            </span>
          </div>
          <div
            style={{
              marginTop: "14px",
              display: "grid",
              gap: "8px",
              fontSize: "13px",
            }}
          >
            <Row label="Credits in plan" value={String(total)} />
            <Row label="Used this period" value={String(used)} />
            <Row
              label="Renews on"
              value={formatDate(profile?.credits_reset_at ?? null)}
            />
          </div>
        </Card>
        <Card>
          <p style={{ margin: "0 0 10px", fontSize: "13px", fontWeight: 600 }}>
            Credit usage — last 30 days
          </p>
          {error && <Notice tone="error">{error}</Notice>}
          {usage === null && !error && (
            <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>
              Loading…
            </p>
          )}
          {usage !== null && <UsageChart points={usage} />}
          <div
            style={{
              marginTop: "10px",
              display: "flex",
              justifyContent: "space-between",
              gap: "10px",
              flexWrap: "wrap",
            }}
          >
            <span style={{ fontSize: "12.5px", color: MUTED }}>
              This period
            </span>
            <strong style={{ fontSize: "13px" }}>{monthUsed} credits</strong>
          </div>
        </Card>
      </div>
      <Card>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: "12px",
            alignItems: "center",
            marginBottom: "10px",
            flexWrap: "wrap",
          }}
        >
          <p style={{ margin: 0, fontSize: "13px", fontWeight: 600 }}>
            Invoice history
          </p>
          <button
            type="button"
            disabled={!invoices || invoices.length === 0}
            onClick={() =>
              csvDownload("pdflexi-invoices.csv", [
                ["Number", "Amount", "Currency", "Status", "Issued"],
                ...(invoices ?? []).map((inv) => [
                  inv.number,
                  (inv.amount_cents / 100).toFixed(2),
                  inv.currency,
                  inv.status,
                  formatDate(inv.issued_at),
                ]),
              ])
            }
            style={{
              ...buttonStyle,
              background: "transparent",
              border: `1px solid ${BORDER}`,
              color: TEXT,
              opacity: !invoices || invoices.length === 0 ? 0.5 : 1,
            }}
          >
            Download CSV
          </button>
        </div>
        {invoices !== null && invoices.length === 0 && (
          <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>
            No invoices yet.
          </p>
        )}
        {invoices !== null && invoices.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={tableHeadStyle}>Invoice</th>
                  <th style={tableHeadStyle}>Amount</th>
                  <th style={tableHeadStyle}>Status</th>
                  <th style={tableHeadStyle}>Issued</th>
                  <th style={tableHeadStyle} />
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td style={tableCellStyle}>{inv.number}</td>
                    <td style={tableCellStyle}>
                      {(inv.amount_cents / 100).toFixed(2)} {inv.currency}
                    </td>
                    <td style={tableCellStyle}>{inv.status}</td>
                    <td style={tableCellStyle}>{formatDate(inv.issued_at)}</td>
                    <td style={tableCellStyle}>
                      <button
                        type="button"
                        onClick={() =>
                          csvDownload(`${inv.number}.csv`, [
                            ["Invoice", inv.number],
                            [
                              "Amount",
                              `${(inv.amount_cents / 100).toFixed(2)} ${inv.currency}`,
                            ],
                            ["Status", inv.status],
                            ["Issued", formatDate(inv.issued_at)],
                          ])
                        }
                        style={{
                          ...buttonStyle,
                          background: "transparent",
                          border: `1px solid ${BORDER}`,
                          color: TEXT,
                          padding: "6px 12px",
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
        )}
      </Card>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: "12px",
        }}
      >
        {PLANS.map((card) => {
          const current = card.id === plan;
          return (
            <section
              key={card.id}
              style={{
                background: CARD,
                border: `1px solid ${current ? ACCENT : BORDER}`,
                borderRadius: "14px",
                padding: "16px",
                display: "grid",
                gap: "10px",
                alignContent: "start",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: "8px",
                }}
              >
                <strong style={{ fontSize: "14.5px" }}>{card.name}</strong>
                <span style={{ fontSize: "18px", fontWeight: 700 }}>
                  {card.price}
                  {card.price.startsWith("$") && card.price !== "$0" ? (
                    <span
                      style={{
                        fontSize: "11px",
                        color: MUTED,
                        fontWeight: 500,
                      }}
                    >
                      /mo
                    </span>
                  ) : null}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: "12.5px", color: MUTED }}>
                {card.note}
              </p>
              <ul
                style={{
                  margin: 0,
                  paddingLeft: "16px",
                  fontSize: "12.5px",
                  color: TEXT,
                  display: "grid",
                  gap: "4px",
                }}
              >
                {card.features.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => onNavigate("plans")}
                disabled={current}
                style={{
                  ...buttonStyle,
                  width: "100%",
                  background: current ? "transparent" : ACCENT,
                  border: current ? `1px solid ${BORDER}` : "none",
                  color: current ? MUTED : "#FFFFFF",
                  cursor: current ? "default" : "pointer",
                }}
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
