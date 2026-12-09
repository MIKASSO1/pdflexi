import { useEffect, useState } from "react";
import {
  createApiKey,
  formatDate,
  loadApiKeys,
  revokeApiKey,
  type ApiKeyRow,
} from "../../../lib/accountData";
import { supabase } from "../../../lib/supabaseClient";
import { useAuth } from "../../auth/AuthProvider";
import { Card } from "./AccountCard";
import { Field } from "./AccountField";
import { Notice } from "./AccountNotice";
import { SectionHeading } from "./SettingsLayout";
import {
  ACCENT,
  BORDER,
  buttonStyle,
  cellStyle,
  ghostButtonStyle,
  headCellStyle,
  inputStyle,
  MUTED,
  TEXT,
} from "./accountStyles";

export function ApiKeysPanel() {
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

  useEffect(() => {
    void reload();
  }, [session?.user.id]);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supabase || !session) return;
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const created = await createApiKey(
        supabase,
        name.trim() || "Workspace key",
      );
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
        action={
          <button
            type="button"
            onClick={() => setCreateOpen((v) => !v)}
            style={buttonStyle}
            aria-expanded={createOpen}
          >
            Create new key
          </button>
        }
      />

      {createOpen && (
        <form
          onSubmit={create}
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
          <Field label="Key name">
            <input
              style={inputStyle}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Production server"
            />
          </Field>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              type="submit"
              disabled={busy}
              style={{ ...buttonStyle, opacity: busy ? 0.6 : 1 }}
            >
              {busy ? "Creating…" : "Create key"}
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              style={ghostButtonStyle}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {freshKey && (
        <div
          style={{
            display: "grid",
            gap: "8px",
            background: "rgba(124,58,237,0.12)",
            border: `1px solid ${ACCENT}`,
            borderRadius: "10px",
            padding: "12px",
            marginBottom: "12px",
          }}
        >
          <span style={{ fontSize: "12px", color: MUTED }}>
            Copy this key now. It will not be shown again.
          </span>
          <code
            style={{ fontSize: "12px", wordBreak: "break-all", color: TEXT }}
          >
            {freshKey}
          </code>
          <div>
            <button type="button" onClick={copy} style={ghostButtonStyle}>
              {copied ? "Copied" : "Copy key"}
            </button>
          </div>
        </div>
      )}

      {error && <Notice tone="error">{error}</Notice>}

      <div style={{ overflowX: "auto" }}>
        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            minWidth: "560px",
          }}
        >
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
                <td style={cellStyle}>
                  <code style={{ fontSize: "11.5px", color: MUTED }}>
                    {key.key_prefix}…
                  </code>
                </td>
                <td style={cellStyle}>{formatDate(key.created_at)}</td>
                <td style={cellStyle}>
                  {key.revoked_at ? "Revoked" : "Active"}
                </td>
                <td style={cellStyle}>
                  {key.revoked_at ? (
                    <span style={{ color: MUTED }}>—</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void revoke(key.id)}
                      style={{
                        ...ghostButtonStyle,
                        padding: "4px 10px",
                        fontSize: "12px",
                      }}
                    >
                      Revoke
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {keys !== null && keys.length === 0 && !error && (
        <p style={{ margin: "12px 0 0", fontSize: "13px", color: MUTED }}>
          No API keys yet. Create one to connect your own tools.
        </p>
      )}
    </Card>
  );
}
