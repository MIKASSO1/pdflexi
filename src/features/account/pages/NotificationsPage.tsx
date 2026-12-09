import { useEffect, useState } from "react";
import {
  formatDate,
  loadNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationRow,
} from "../../../lib/accountData";
import { supabase } from "../../../lib/supabaseClient";
import { useAuth } from "../../auth/AuthProvider";
import type { PageProps } from "../types";
import { Card } from "../components/AccountCard";
import { Notice } from "../components/AccountNotice";
import { Shell } from "../components/AccountShell";
import {
  ACCENT,
  BORDER,
  buttonStyle,
  MUTED,
  TEXT,
} from "../components/accountStyles";

export function NotificationsPage({ onBack }: PageProps) {
  const { session } = useAuth();
  const [rows, setRows] = useState<NotificationRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "files" | "billing" | "system">(
    "all",
  );

  const reload = async () => {
    if (!supabase || !session) return;
    try {
      setRows(await loadNotifications(supabase, session.user.id));
      setError(null);
    } catch (err) {
      setRows([]);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void reload();
  }, [session?.user.id]);

  const unread = rows?.filter((r) => !r.read).length ?? 0;

  const markAll = async () => {
    if (!supabase || !session) return;
    await markAllNotificationsRead(supabase, session.user.id);
    await reload();
  };

  const openOne = async (row: NotificationRow) => {
    if (row.read || !supabase) return;
    await markNotificationRead(supabase, row.id);
    await reload();
  };

  const visible = (rows ?? []).filter(
    (row) => filter === "all" || (row.type ?? "system") === filter,
  );
  const filters: { id: typeof filter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "files", label: "Files" },
    { id: "billing", label: "Billing" },
    { id: "system", label: "System" },
  ];

  return (
    <Shell
      title="Notifications"
      subtitle={unread > 0 ? `${unread} unread` : "You are up to date."}
      onBack={onBack}
    >
      <Card>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            gap: "12px",
            alignItems: "center",
            marginBottom: "12px",
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                aria-pressed={filter === f.id}
                style={{
                  ...buttonStyle,
                  padding: "6px 12px",
                  background: filter === f.id ? ACCENT : "transparent",
                  border: `1px solid ${filter === f.id ? ACCENT : BORDER}`,
                  color: filter === f.id ? "#FFFFFF" : TEXT,
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={markAll}
            disabled={unread === 0}
            style={{
              ...buttonStyle,
              background: "transparent",
              border: `1px solid ${BORDER}`,
              color: unread === 0 ? MUTED : TEXT,
              opacity: unread === 0 ? 0.6 : 1,
            }}
          >
            Mark all as read
          </button>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {rows !== null && rows.length === 0 && !error && (
          <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>
            No notifications yet.
          </p>
        )}
        {rows !== null && rows.length > 0 && visible.length === 0 && (
          <p style={{ margin: 0, fontSize: "13px", color: MUTED }}>
            No {filter} notifications.
          </p>
        )}
        <div style={{ display: "grid", gap: "8px" }}>
          {visible.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => void openOne(row)}
              style={{
                textAlign: "left",
                background: row.read ? "transparent" : "rgba(124,58,237,0.12)",
                border: `1px solid ${row.read ? BORDER : ACCENT}`,
                borderRadius: "10px",
                padding: "12px",
                color: TEXT,
                cursor: row.read ? "default" : "pointer",
                fontFamily: "inherit",
                display: "grid",
                gap: "4px",
              }}
            >
              <span
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: "10px",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                {row.title}
                <span
                  style={{
                    display: "inline-flex",
                    gap: "8px",
                    alignItems: "center",
                    fontWeight: 400,
                  }}
                >
                  <span
                    style={{
                      fontSize: "10.5px",
                      textTransform: "uppercase",
                      letterSpacing: "0.04em",
                      color: "#C4B5FD",
                    }}
                  >
                    {row.type || "system"}
                  </span>
                  <span style={{ fontSize: "11px", color: MUTED }}>
                    {formatDate(row.created_at)}
                  </span>
                </span>
              </span>
              {row.body && (
                <span style={{ fontSize: "12.5px", color: MUTED }}>
                  {row.body}
                </span>
              )}
            </button>
          ))}
        </div>
      </Card>
    </Shell>
  );
}
