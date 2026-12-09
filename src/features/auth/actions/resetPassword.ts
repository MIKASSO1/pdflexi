import { missingConfigMessage, supabase } from "../../../lib/supabaseClient";
import { redirectTo } from "../session/authCallback";

export async function resetPassword(email: string) {
  if (!supabase) throw new Error(missingConfigMessage());
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: redirectTo(),
  });
  if (error) throw error;
}
