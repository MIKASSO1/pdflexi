import { useEffect, useState } from "react";
import type { ViewName } from "../../../../app/router";
import {
  PLAN_LABEL,
  formatDate,
  loadInvoices,
  planOf,
  type InvoiceRow,
} from "../../../../lib/accountData";
import { supabase } from "../../../../lib/supabaseClient";
import { useAuth } from "../../../auth/AuthProvider";
import { Card } from "../../components/AccountCard";
import { Field } from "../../components/AccountField";
import {
  SaveBar,
  SectionHeading,
  settingsError,
} from "../../components/SettingsLayout";
import {
  BORDER,
  MUTED,
  buttonStyle,
  cellStyle,
  ghostButtonStyle,
  headCellStyle,
  inputStyle,
} from "../../components/accountStyles";

export function CompanyBillingSection({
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
