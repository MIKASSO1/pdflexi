import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const injected =
  typeof __SUPABASE_ENV__ === "object" && __SUPABASE_ENV__ !== null
    ? __SUPABASE_ENV__
    : { url: "", anonKey: "" };

// A runner that does not resolve the Vault hands over the reference itself
// ("{{vault.NAME}}"); that is not a URL and must never win over the injected value,
// so placeholder-shaped values are dropped here and again in vite.config.ts.
function usable(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  return text.startsWith("{{") ? "" : text;
}

// Public project URL, injected at build time or overridable with VITE_SUPABASE_URL.
export const supabaseUrl = (usable(import.meta.env.VITE_SUPABASE_URL) || usable(injected.url) || "").replace(/\/+$/, "");

export const supabaseAnonKey: string = usable(import.meta.env.VITE_SUPABASE_ANON_KEY) || usable(injected.anonKey) || "";

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

// PKCE keeps the OAuth callback on ?code=... instead of a #access_token hash, so
// the hash router (#/plans, #/workspace) is never mistaken for auth state.
// detectSessionInUrl stays off: the callback is exchanged explicitly in
// AuthProvider, where a failure is surfaced instead of being swallowed while the
// header quietly stays signed out.
export const AUTH_STORAGE_KEY = "pdflexi-auth";

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        flowType: "pkce",
        storageKey: AUTH_STORAGE_KEY,
      },
    })
  : null;

export function missingConfigMessage(): string {
  return "Sign-in is not configured: the Supabase anon key is missing from this build.";
}
