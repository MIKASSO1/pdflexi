import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const injected =
  typeof __SUPABASE_ENV__ === "object" && __SUPABASE_ENV__ !== null
    ? __SUPABASE_ENV__
    : { url: "", anonKey: "" };

// Public project URL, injected at build time or overridable with VITE_SUPABASE_URL.
export const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || injected.url || "").replace(/\/+$/, "");

export const supabaseAnonKey: string = import.meta.env.VITE_SUPABASE_ANON_KEY || injected.anonKey || "";

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;

export function missingConfigMessage(): string {
  return "Sign-in is not configured: the Supabase anon key is missing from this build.";
}
