import { supabase } from "../../../lib/supabaseClient";

/** Ends the session; the profile state is cleared by `onSignedOut` once it has. */
export async function signOut(onSignedOut: () => void) {
  if (!supabase) return;
  await supabase.auth.signOut();
  onSignedOut();
}
