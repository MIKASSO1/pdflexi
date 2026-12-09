import { missingConfigMessage, supabase } from "../../../lib/supabaseClient";
import { redirectTo } from "../session/authCallback";

export async function signInWithPassword(email: string, password: string) {
  if (!supabase) throw new Error(missingConfigMessage());
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function signInWithOAuth(provider: "google" | "azure" | "github") {
  if (!supabase) throw new Error(missingConfigMessage());
  const { error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: redirectTo() },
  });
  if (error) throw error;
}
