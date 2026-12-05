import { useCallback, useEffect, useState } from "react";
import { supabase } from "../../lib/supabaseClient";

const PAGE = "#0B0B0F";
const CARD = "#16161D";
const BORDER = "#2A2A36";
const TEXT = "#F4F4F5";
const MUTED = "#A1A1AA";
const ACCENT = "#7C3AED";

type Props = { onBack: () => void };

type BlockedRow = {
  id: string;
  kind: string;
  label: string;
  reason: string;
  source: string;
  status: "active" | "lifted";
  created_at: string;
  lifted_at: string | null;
};

type WhitelistRow = {
  id: string;
  kind: string;
  value_normalized: string;
  note: string | null;
  created_at: string;
};

type ReviewRow = {
  id: string;
  company_id: string | null;
  company_name: string | null;
  reason: string;
  status: string;
  created_at: string;
};

const label: React.CSSProperties = {
  display: "block",
  fontSize: 11,
  letterSpacing: "0.08em",
  textTransform: "uppercase",
  color: MUTED,
  marginBottom: 6,
};

const input: React.CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: 10,
  border: `1px solid ${BORDER}`,
  background: "#111117",
  color: TEXT,
  fontSize: 13,
  fontFamily: "inherit",
};

const button: React.CSSProperties = {
  padding: "9px 14px",
  borderRadius: 10,
  border: "none",
  background: ACCENT,
  color: "#fff",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  fontFamily: "inherit",
};

const ghost: React.CSSProperties = {
  ...button,
  background: "transparent",
  border: `1px solid ${BORDER}`,
  color: TEXT,
  fontWeight: 500,
};

const cell: React.CSSProperties = {
  padding: "10px 12px",
  borderBottom: `1px solid ${BORDER}`,
  fontSize: 12.5,
  textAlign: "left",
  color: TEXT,
  verticalAlign: "top",
};

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function Section({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <section
      style={{
        background: CARD,
        border: `1px solid ${BORDER}`,
        borderRadius: 14,
        padding: 18,
        marginBottom: 16,
      }}
    >
      <h2 style={{ margin: 0, fontSize: 16, color: TEXT }}>{title}</h2>
      <p style={{ margin: "4px 0 14px", fontSize: 12.5, color: MUTED }}>{subtitle}</p>
      {children}
    </section>
  );
}

export default function BlockedIdentitiesPage({ onBack }: Props) {
  const [checking, setChecking] = useState(true);
  const [allowed, setAllowed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [blocked, setBlocked] = useState<BlockedRow[]>([]);
  const [blockedLoading, setBlockedLoading] = useState(false);

  const [whitelist, setWhitelist] = useState<WhitelistRow[]>([]);
  const [kind, setKind] = useState<"email" | "domain" | "phone">("email");
  const [value, setValue] = useState("");
  const [whitelistNote, setWhitelistNote] = useState("");
  const [busy, setBusy] = useState(false);

  const [testMode, setTestMode] = useState(false);
  const [reviews, setReviews] = useState<ReviewRow[]>([]);

  const loadBlocked = useCallback(async (term: string) => {
    if (!supabase) return;
    setBlockedLoading(true);
    const { data, error: loadError } = await supabase.rpc("admin_list_blocked", {
      p_search: term.trim() || null,
    });
    setBlockedLoading(false);
    if (loadError) {
      setError(loadError.message);
      return;
    }
    setBlocked((data ?? []) as BlockedRow[]);
  }, []);

  const loadWhitelist = useCallback(async () => {
    if (!supabase) return;
    const { data, error: loadError } = await supabase.rpc("admin_list_whitelist");
    if (loadError) {
      setError(loadError.message);
      return;
    }
    setWhitelist((data ?? []) as WhitelistRow[]);
  }, []);

  const loadReviews = useCallback(async () => {
    if (!supabase) return;
    const { data, error: loadError } = await supabase.rpc("admin_list_review_queue");
    if (loadError) {
      setError(loadError.message);
      return;
    }
    setReviews((data ?? []) as ReviewRow[]);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!supabase) {
        setChecking(false);
        setError("This build has no Supabase key, so the admin panel cannot load.");
        return;
      }
      const { data, error: checkError } = await supabase.rpc("am_i_super_admin");
      if (cancelled) return;
      setChecking(false);
      if (checkError) {
        setError(
          /could not find the function|schema cache/i.test(checkError.message)
            ? "Company verification is not enabled yet. Apply the compliance migrations (0007, 0008 and 0009) first."
            : checkError.message,
        );
        return;
      }
      setAllowed(Boolean(data));
      if (!data) return;
      await Promise.all([loadBlocked(""), loadWhitelist(), loadReviews()]);
      const { data: setting } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", "test_mode")
        .maybeSingle();
      if (!cancelled && setting) setTestMode(Boolean((setting as { value: unknown }).value));
    })();
    return () => {
      cancelled = true;
    };
  }, [loadBlocked, loadWhitelist, loadReviews]);

  const unblock = async (row: BlockedRow) => {
    if (!supabase) return;
    setBusy(true);
    setError(null);
    setNote(null);
    const { error: rpcError } = await supabase.rpc("admin_unblock_fingerprint", { p_id: row.id });
    setBusy(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setNote(`${row.label} can register again.`);
    await loadBlocked(query);
  };

  const addWhitelist = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError(null);
    setNote(null);
    const { error: rpcError } = await supabase.rpc("admin_add_whitelist", {
      p_kind: kind,
      p_value: value,
      p_note: whitelistNote.trim() || null,
    });
    setBusy(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setValue("");
    setWhitelistNote("");
    setNote("Added to the whitelist. This identity can never be blocked.");
    await loadWhitelist();
  };

  const removeWhitelist = async (row: WhitelistRow) => {
    if (!supabase) return;
    setBusy(true);
    setError(null);
    const { error: rpcError } = await supabase.rpc("admin_remove_whitelist", { p_id: row.id });
    setBusy(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setNote(`${row.value_normalized} removed from the whitelist.`);
    await loadWhitelist();
  };

  const toggleTestMode = async () => {
    if (!supabase) return;
    setBusy(true);
    setError(null);
    setNote(null);
    const { data, error: rpcError } = await supabase.rpc("admin_set_test_mode", {
      p_enabled: !testMode,
    });
    setBusy(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setTestMode(Boolean(data));
    setNote(
      data
        ? "TEST_MODE is on: rejections are simulated and never saved to the production tables."
        : "TEST_MODE is off: rejections are saved as active fingerprints again.",
    );
  };

  const resolveReview = async (row: ReviewRow, action: "approve" | "reject" | "dismiss") => {
    if (!supabase) return;
    setBusy(true);
    setError(null);
    const { error: rpcError } = await supabase.rpc("admin_resolve_review", {
      p_id: row.id,
      p_action: action,
    });
    setBusy(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    setNote(`Review ${action === "approve" ? "approved" : action === "reject" ? "rejected" : "dismissed"}.`);
    await loadReviews();
  };

  const runSearch = (event: React.FormEvent) => {
    event.preventDefault();
    setQuery(search);
    void loadBlocked(search);
  };

  return (
    <main style={{ minHeight: "100vh", background: PAGE, color: TEXT, padding: "28px 18px 60px" }}>
      <div style={{ maxWidth: 980, margin: "0 auto" }}>
        <button type="button" onClick={onBack} style={{ ...ghost, padding: "7px 12px", marginBottom: 18 }}>
          ← Back to site
        </button>

        <header style={{ marginBottom: 22 }}>
          <p style={{ margin: 0, fontSize: 11, letterSpacing: "0.12em", textTransform: "uppercase", color: MUTED }}>
            Supervisor
          </p>
          <h1 style={{ margin: "6px 0 6px", fontSize: 28, lineHeight: 1.15 }}>Blocked identities</h1>
          <p style={{ margin: 0, fontSize: 13.5, color: MUTED, maxWidth: "62ch" }}>
            Every email, domain, phone and registration number that was rejected during company
            registration. Unblock one with a single click, or whitelist an identity that must never be
            blocked.
          </p>
        </header>

        {checking && <p style={{ color: MUTED }}>Checking your access…</p>}

        {!checking && !allowed && (
          <Section title="Not available" subtitle="This page belongs to the site owner's Super Admin account.">
            <p style={{ margin: 0, fontSize: 13, color: MUTED }}>
              {error ?? "Sign in with the Super Admin account to open the unblock panel."}
            </p>
          </Section>
        )}

        {!checking && allowed && (
          <>
            {error && (
              <p style={{ background: "rgba(248,113,113,0.12)", border: "1px solid rgba(248,113,113,0.35)", color: "#fca5a5", padding: "10px 12px", borderRadius: 10, fontSize: 13 }}>
                {error}
              </p>
            )}
            {note && (
              <p style={{ background: "rgba(110,231,183,0.1)", border: "1px solid rgba(110,231,183,0.3)", color: "#6ee7b7", padding: "10px 12px", borderRadius: 10, fontSize: 13 }}>
                {note}
              </p>
            )}

            <Section
              title="TEST_MODE"
              subtitle="In test mode a rejection is reported to the applicant but nothing is written to the production blocklist."
            >
              <button
                type="button"
                onClick={() => void toggleTestMode()}
                disabled={busy}
                aria-pressed={testMode}
                style={{
                  ...(testMode ? button : ghost),
                  minWidth: 160,
                  opacity: busy ? 0.7 : 1,
                }}
              >
                {testMode ? "TEST_MODE is on" : "TEST_MODE is off"}
              </button>
            </Section>

            <Section title="Blocked fingerprints" subtitle="Search by email, domain, phone or reason.">
              <form onSubmit={runSearch} style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
                <input
                  style={{ ...input, flex: "1 1 240px", width: "auto" }}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="owner@example.com, example.com, +15550100, reason…"
                  aria-label="Search blocked identities"
                />
                <button type="submit" style={button} disabled={blockedLoading}>
                  {blockedLoading ? "Searching…" : "Search"}
                </button>
              </form>

              {blocked.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: MUTED }}>
                  {blockedLoading ? "Loading…" : "Nothing is blocked right now."}
                </p>
              ) : (
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
                    <thead>
                      <tr>
                        <th style={{ ...cell, color: MUTED, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em" }}>Kind</th>
                        <th style={{ ...cell, color: MUTED, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em" }}>Identity</th>
                        <th style={{ ...cell, color: MUTED, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em" }}>Reason</th>
                        <th style={{ ...cell, color: MUTED, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em" }}>Date</th>
                        <th style={{ ...cell, color: MUTED, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em" }}>Status</th>
                        <th style={{ ...cell, color: MUTED, fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em" }} />
                      </tr>
                    </thead>
                    <tbody>
                      {blocked.map((row) => (
                        <tr key={row.id}>
                          <td style={cell}>{row.kind.replace("_", " ")}</td>
                          <td style={{ ...cell, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>{row.label}</td>
                          <td style={{ ...cell, color: MUTED }}>{row.reason}</td>
                          <td style={{ ...cell, color: MUTED }}>{formatDate(row.created_at)}</td>
                          <td style={cell}>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 600,
                                padding: "3px 8px",
                                borderRadius: 999,
                                background: row.status === "active" ? "rgba(248,113,113,0.14)" : "rgba(110,231,183,0.12)",
                                color: row.status === "active" ? "#fca5a5" : "#6ee7b7",
                              }}
                            >
                              {row.status}
                            </span>
                          </td>
                          <td style={{ ...cell, textAlign: "right" }}>
                            {row.status === "active" && (
                              <button type="button" style={ghost} disabled={busy} onClick={() => void unblock(row)}>
                                Unblock
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>

            <Section title="Owner whitelist" subtitle="Whitelisted emails, domains and phones are never blocked, whatever the industry.">
              <form onSubmit={(event) => void addWhitelist(event)} style={{ display: "grid", gap: 10, marginBottom: 16 }}>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <label style={{ flex: "0 0 140px" }}>
                    <span style={label}>Type</span>
                    <select
                      style={input}
                      value={kind}
                      onChange={(event) => setKind(event.target.value as "email" | "domain" | "phone")}
                    >
                      <option value="email">Email</option>
                      <option value="domain">Domain</option>
                      <option value="phone">Phone</option>
                    </select>
                  </label>
                  <label style={{ flex: "1 1 220px" }}>
                    <span style={label}>Value</span>
                    <input
                      style={input}
                      value={value}
                      onChange={(event) => setValue(event.target.value)}
                      placeholder={kind === "email" ? "owner@company.com" : kind === "domain" ? "company.com" : "+15550100"}
                    />
                  </label>
                  <label style={{ flex: "1 1 180px" }}>
                    <span style={label}>Note</span>
                    <input
                      style={input}
                      value={whitelistNote}
                      onChange={(event) => setWhitelistNote(event.target.value)}
                      placeholder="Why this identity is trusted"
                    />
                  </label>
                </div>
                <div>
                  <button type="submit" style={button} disabled={busy || value.trim().length < 3}>
                    Add to whitelist
                  </button>
                </div>
              </form>

              {whitelist.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: MUTED }}>The whitelist is empty.</p>
              ) : (
                <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
                  {whitelist.map((row) => (
                    <li
                      key={row.id}
                      style={{
                        display: "flex",
                        gap: 10,
                        alignItems: "center",
                        justifyContent: "space-between",
                        border: `1px solid ${BORDER}`,
                        borderRadius: 10,
                        padding: "10px 12px",
                        flexWrap: "wrap",
                      }}
                    >
                      <span style={{ fontSize: 13 }}>
                        <strong style={{ textTransform: "capitalize" }}>{row.kind}</strong>{" "}
                        <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>{row.value_normalized}</span>
                        {row.note ? <span style={{ color: MUTED }}> — {row.note}</span> : null}
                      </span>
                      <button type="button" style={ghost} disabled={busy} onClick={() => void removeWhitelist(row)}>
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="Manual review queue" subtitle="Custom classifications wait here. Approving locks the industry and starts the 30-day probation.">
              {reviews.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: MUTED }}>No applications are waiting for review.</p>
              ) : (
                <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
                  {reviews.map((row) => (
                    <li key={row.id} style={{ border: `1px solid ${BORDER}`, borderRadius: 10, padding: "12px 14px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                        <div>
                          <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600 }}>{row.company_name ?? "Unknown company"}</p>
                          <p style={{ margin: "3px 0 0", fontSize: 12.5, color: MUTED }}>{row.reason}</p>
                          <p style={{ margin: "3px 0 0", fontSize: 11.5, color: MUTED }}>
                            {formatDate(row.created_at)} · {row.status}
                          </p>
                        </div>
                        {row.status === "open" && (
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            <button type="button" style={button} disabled={busy} onClick={() => void resolveReview(row, "approve")}>
                              Approve
                            </button>
                            <button type="button" style={ghost} disabled={busy} onClick={() => void resolveReview(row, "reject")}>
                              Reject
                            </button>
                            <button type="button" style={ghost} disabled={busy} onClick={() => void resolveReview(row, "dismiss")}>
                              Dismiss
                            </button>
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </>
        )}
      </div>
    </main>
  );
}
