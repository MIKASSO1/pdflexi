import { useEffect, useState } from "react";
import {
  formatBytes,
  formatDate,
  loadUserFiles,
  type UserFileRow,
} from "../../../lib/accountData";
import { supabase } from "../../../lib/supabaseClient";
import { useAuth } from "../../auth/AuthProvider";
import type { PageProps } from "../types";
import { Card } from "../components/AccountCard";
import { Notice } from "../components/AccountNotice";
import { Shell } from "../components/AccountShell";
import { csvDownload } from "../components/AccountStats";
import {
  BORDER,
  buttonStyle,
  inputStyle,
  MUTED,
  tableCellStyle,
  tableHeadStyle,
  TEXT,
} from "../components/accountStyles";

export function RecentFilesPage({ onBack, onNavigate }: PageProps) {
  const { session } = useAuth();
  const [rows, setRows] = useState<UserFileRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"all" | "pdf" | "docx" | "image" | "other">(
    "all",
  );

  const reload = async () => {
    if (!supabase || !session) return;
    try {
      setRows(await loadUserFiles(supabase, session.user.id));
      setError(null);
    } catch (err) {
      setRows([]);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void reload();
  }, [session?.user.id]);

  const remove = async (row: UserFileRow) => {
    if (!supabase) return;
    const { error: deleteError } = await supabase
      .from("user_files")
      .delete()
      .eq("id", row.id);
    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    await reload();
  };

  const kinds: { id: typeof kind; label: string }[] = [
    { id: "all", label: "All types" },
    { id: "pdf", label: "PDF" },
    { id: "docx", label: "DOCX" },
    { id: "image", label: "Images" },
    { id: "other", label: "Other" },
  ];
  const visible = (rows ?? []).filter((row) => {
    const matchesQuery = row.name
      .toLowerCase()
      .includes(query.trim().toLowerCase());
    const matchesKind =
      kind === "all" ||
      (kind === "other"
        ? !["pdf", "docx", "image"].includes(row.kind)
        : row.kind === kind);
    return matchesQuery && matchesKind;
  });

  return (
    <Shell
      title="My Recent Files"
      subtitle="The files you processed recently."
      onBack={onBack}
    >
      <Card>
        <div
          style={{
            display: "flex",
            gap: "10px",
            marginBottom: "12px",
            flexWrap: "wrap",
            alignItems: "center",
          }}
        >
          <input
            style={{ ...inputStyle, maxWidth: "260px" }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search files…"
            aria-label="Search files"
          />
          <select
            style={{ ...inputStyle, maxWidth: "150px" }}
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
            aria-label="Filter by type"
          >
            {kinds.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onNavigate("workspace")}
            style={{ ...buttonStyle, marginLeft: "auto" }}
          >
            Open workspace
          </button>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {rows === null && !error && (
          <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>Loading…</p>
        )}
        {rows !== null && rows.length === 0 && !error && (
          <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>
            No files yet.
          </p>
        )}
        {rows !== null && rows.length > 0 && visible.length === 0 && (
          <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>
            No files match your search.
          </p>
        )}
        {visible.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={tableHeadStyle}>Name</th>
                  <th style={tableHeadStyle}>Type</th>
                  <th style={tableHeadStyle}>Size</th>
                  <th style={tableHeadStyle}>Processed</th>
                  <th style={tableHeadStyle}>Status</th>
                  <th style={tableHeadStyle} />
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id}>
                    <td style={tableCellStyle}>{row.name}</td>
                    <td style={tableCellStyle}>{row.kind}</td>
                    <td style={tableCellStyle}>
                      {formatBytes(row.size_bytes)}
                    </td>
                    <td style={tableCellStyle}>{formatDate(row.created_at)}</td>
                    <td style={tableCellStyle}>{row.status}</td>
                    <td style={tableCellStyle}>
                      <span style={{ display: "inline-flex", gap: "8px" }}>
                        <button
                          type="button"
                          onClick={() =>
                            csvDownload(`${row.name || "file"}.csv`, [
                              ["Name", row.name],
                              ["Type", row.kind],
                              ["Size", formatBytes(row.size_bytes)],
                              ["Processed", formatDate(row.created_at)],
                              ["Status", row.status],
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
                        <button
                          type="button"
                          onClick={() => void remove(row)}
                          style={{
                            ...buttonStyle,
                            background: "transparent",
                            border: `1px solid ${BORDER}`,
                            color: "#FCA5A5",
                            padding: "6px 12px",
                          }}
                        >
                          Delete
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </Shell>
  );
}
