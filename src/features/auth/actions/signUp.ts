import { missingConfigMessage, supabase } from "../../../lib/supabaseClient";
import { redirectTo } from "../session/authCallback";

export async function signUpWithPassword(
  email: string,
  password: string,
  fullName: string,
) {
  if (!supabase) throw new Error(missingConfigMessage());
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { full_name: fullName }, emailRedirectTo: redirectTo() },
  });
  if (error) throw error;
  return { needsEmailConfirmation: !data.session };
}

export async function resendConfirmation(email: string) {
  if (!supabase) throw new Error(missingConfigMessage());
  const { error } = await supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: redirectTo() },
  });
  if (error) throw error;
}
