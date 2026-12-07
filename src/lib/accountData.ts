import type { SupabaseClient } from "@supabase/supabase-js";

export type PlanId = "free" | "core" | "professional" | "enterprise";

export const PLAN_LABEL: Record<PlanId, string> = {
  free: "Free",
  core: "Core",
  professional: "Professional",
  enterprise: "Enterprise",
};

export function planOf(value: string | null | undefined): PlanId {
  return value === "core" || value === "professional" || value === "enterprise" ? value : "free";
}

export type NotificationRow = {
  id: string;
  title: string;
  body: string | null;
  read: boolean;
  type: string;
  created_at: string;
};

export type UserFileRow = {
  id: string;
  name: string;
  size_bytes: number;
  kind: string;
  status: string;
  created_at: string;
};

export type UsagePoint = { day: string; credits_used: number };

export type InvoiceRow = {
  id: string;
  number: string;
  amount_cents: number;
  currency: string;
  status: string;
  issued_at: string;
};

/** Notifications belong to the signed-in user through RLS; an empty list is a real,
 *  empty inbox, never a placeholder. */
export async function loadNotifications(client: SupabaseClient, userId: string): Promise<NotificationRow[]> {
  const { data, error } = await client
    .from("notifications")
    .select("id,title,body,read,type,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []) as NotificationRow[];
}

export async function markNotificationRead(client: SupabaseClient, id: string): Promise<void> {
  const { error } = await client.from("notifications").update({ read: true }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function markAllNotificationsRead(client: SupabaseClient, userId: string): Promise<void> {
  const { error } = await client.from("notifications").update({ read: true }).eq("user_id", userId).eq("read", false);
  if (error) throw new Error(error.message);
}

export async function loadUserFiles(client: SupabaseClient, userId: string): Promise<UserFileRow[]> {
  const { data, error } = await client
    .from("user_files")
    .select("id,name,size_bytes,kind,status,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return (data ?? []) as UserFileRow[];
}

/** Per-day credit usage for the last `days` days, oldest first, zero-filled so the
 *  chart is a real 30-day window even when the account is quiet. */
export async function loadCreditUsage(client: SupabaseClient, userId: string, days = 30): Promise<UsagePoint[]> {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));
  const sinceDay = since.toISOString().slice(0, 10);
  const { data, error } = await client
    .from("credit_usage")
    .select("day,credits_used")
    .eq("user_id", userId)
    .gte("day", sinceDay)
    .order("day", { ascending: true });
  if (error) throw new Error(error.message);
  const byDay = new Map((data ?? []).map((row) => [row.day, Number(row.credits_used) || 0]));
  const points: UsagePoint[] = [];
  for (let i = 0; i < days; i += 1) {
    const day = new Date(since);
    day.setUTCDate(since.getUTCDate() + i);
    const key = day.toISOString().slice(0, 10);
    points.push({ day: key, credits_used: byDay.get(key) ?? 0 });
  }
  return points;
}

export type WorkspaceMemberRow = {
  id: string;
  email: string;
  full_name: string | null;
  role: "admin" | "member";
  status: "invited" | "active" | "removed";
  /** Migration 0019: what this member may do inside the workspace. */
  permission: "edit" | "view" | "comment";
  invited_at: string;
  joined_at: string | null;
};

export type ApiKeyRow = {
  id: string;
  name: string;
  key_prefix: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

/** Team members of the workspace the signed-in admin owns (RLS scopes the rows). */
export async function loadWorkspaceMembers(client: SupabaseClient, ownerId: string): Promise<WorkspaceMemberRow[]> {
  const { data, error } = await client
    .from("workspace_members")
    .select("id,email,full_name,role,status,permission,invited_at,joined_at")
    .eq("owner_id", ownerId)
    .order("invited_at", { ascending: false })
    .limit(100);
  if (error) throw new Error(friendlyWorkspaceError(error.message));
  return (data ?? []) as WorkspaceMemberRow[];
}

/** The invite goes through the SECURITY DEFINER function: auth, validation and the
 *  admin check all run in the database, not in the browser. */
export async function inviteWorkspaceMember(client: SupabaseClient, email: string, role: "admin" | "member"): Promise<WorkspaceMemberRow> {
  const { data, error } = await client.rpc("invite_workspace_member", { p_email: email, p_role: role });
  if (error) throw new Error(friendlyWorkspaceError(error.message));
  return data as WorkspaceMemberRow;
}

export async function loadApiKeys(client: SupabaseClient, ownerId: string): Promise<ApiKeyRow[]> {
  const { data, error } = await client
    .from("developer_api_keys")
    .select("id,name,key_prefix,created_at,last_used_at,revoked_at")
    .eq("owner_id", ownerId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(friendlyWorkspaceError(error.message));
  return (data ?? []) as ApiKeyRow[];
}

/** Returns the plaintext key once; only its hash stays in the database. */
export async function createApiKey(client: SupabaseClient, name: string): Promise<{ api_key: string; key_prefix: string; created_at: string }> {
  const { data, error } = await client.rpc("create_workspace_api_key", { p_name: name });
  if (error) throw new Error(friendlyWorkspaceError(error.message));
  const row = Array.isArray(data) ? data[0] : data;
  if (!row?.api_key) throw new Error("The database did not return a key.");
  return row as { api_key: string; key_prefix: string; created_at: string };
}

export async function revokeApiKey(client: SupabaseClient, id: string): Promise<void> {
  const { error } = await client.rpc("revoke_workspace_api_key", { p_id: id });
  if (error) throw new Error(friendlyWorkspaceError(error.message));
}

/** Postgres raises its own wording for the jump; show the useful part. */
function friendlyWorkspaceError(message: string): string {
  if (/relation .* does not exist|schema cache/i.test(message)) {
    return "Workspace tables are not installed yet. Run supabase/migrations/0006_workspace_team_api.sql.";
  }
  return message.replace(/^.*?ERROR:\s*/i, "");
}

export async function loadInvoices(client: SupabaseClient, userId: string): Promise<InvoiceRow[]> {
  const { data, error } = await client
    .from("invoices")
    .select("id,number,amount_cents,currency,status,issued_at")
    .eq("user_id", userId)
    .order("issued_at", { ascending: false })
    .limit(24);
  if (error) throw new Error(error.message);
  return (data ?? []) as InvoiceRow[];
}

/** Deletes the signed-in account through the SECURITY DEFINER function (migration 0005). */
export async function deleteAccount(client: SupabaseClient): Promise<void> {
  const { error } = await client.rpc("delete_account");
  if (error) throw new Error(error.message);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}
