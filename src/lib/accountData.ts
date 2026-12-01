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
  created_at: string;
};

export type UserFileRow = {
  id: string;
  name: string;
  size_bytes: number;
  created_at: string;
};

/** Notifications belong to the signed-in user through RLS; an empty list is a real,
 *  empty inbox, never a placeholder. */
export async function loadNotifications(client: SupabaseClient, userId: string): Promise<NotificationRow[]> {
  const { data, error } = await client
    .from("notifications")
    .select("id,title,body,read,created_at")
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
    .select("id,name,size_bytes,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw new Error(error.message);
  return (data ?? []) as UserFileRow[];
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
