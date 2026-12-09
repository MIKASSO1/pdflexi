import { useCallback, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { missingConfigMessage, supabase } from "../../../lib/supabaseClient";
import { friendlyProfileError } from "../authErrors";
import type { AuthStatus, Profile } from "../authTypes";

/** The profile row, the status that describes reading it, and the lookup itself. */
export function useProfileState() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [profileError, setProfileError] = useState<string | null>(null);
  // Which user id the profile lookup finished for (success or error). The onboarding
  // gate waits for this so a page refresh never shows onboarding to a complete user.
  const [profileUserId, setProfileUserId] = useState<string | null>(null);
  // A lookup that started before the steps were finished must not land afterwards and
  // replace the saved profile with the empty answer it read: only the newest request
  // may write the profile state.
  const profileRequest = useRef(0);

  const loadProfile = useCallback(async (userId: string) => {
    const request = ++profileRequest.current;
    const client = supabase;
    if (!client) {
      setStatus("error");
      setProfileError(missingConfigMessage());
      return;
    }
    setStatus("loading");
    setProfileUserId(userId);
    const { data, error } = await client
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();
    if (request !== profileRequest.current) return;
    if (error) {
      setProfile(null);
      setProfileError(friendlyProfileError(error.message));
      setStatus("error");
      return;
    }
    if (data) {
      setProfile(data as Profile);
      setProfileError(null);
      setStatus("ready");
      return;
    }
    // No profile row means the sign-up steps are not finished. Nothing is written
    // here: the row is created only by the onboarding upsert at the last step, so a
    // provider session or an abandoned form is not an account in our database yet.
    setProfile(null);
    setProfileError(null);
    setStatus("ready");
  }, []);

  /** Lands a profile row the steps just saved; only the newest request may write it. */
  const writeProfile = useCallback((next: Profile) => {
    profileRequest.current += 1;
    setProfile(next);
    setStatus("ready");
  }, []);

  const resetProfile = useCallback(() => {
    setProfile(null);
    setProfileError(null);
    setProfileUserId(null);
    setStatus("ready");
  }, []);

  const forgetProfile = useCallback(() => setProfile(null), []);

  return {
    profile,
    status,
    setStatus,
    profileError,
    profileUserId,
    loadProfile,
    writeProfile,
    resetProfile,
    forgetProfile,
    setProfile,
  };
}

/** The profile calls that need the signed-in session. */
export function useProfileSession(
  session: Session | null,
  loadProfile: (userId: string) => Promise<void>,
  setProfile: (profile: Profile | null) => void,
) {
  const retryProfile = useCallback(async () => {
    if (!session) return;
    await loadProfile(session.user.id);
  }, [session, loadProfile]);

  /** Re-reads the profile row (plan, credits, company details) after the account pages
   *  write to it, so the header and the menu show what the database holds. */
  const refreshProfile = useCallback(async () => {
    const client = supabase;
    if (!client || !session) return;
    const { data } = await client
      .from("profiles")
      .select("*")
      .eq("id", session.user.id)
      .maybeSingle();
    if (data) setProfile(data as Profile);
  }, [session, setProfile]);

  const updateProfileFields = useCallback(
    async (fields: Partial<Record<keyof Profile, unknown>>) => {
      const client = supabase;
      if (!client || !session) throw new Error("Sign in first.");
      const { data, error } = await client
        .from("profiles")
        .update({ ...fields, updated_at: new Date().toISOString() })
        .eq("id", session.user.id)
        .select("*")
        .single();
      if (error) throw new Error(friendlyProfileError(error.message));
      setProfile(data as Profile);
    },
    [session, setProfile],
  );

  return { retryProfile, refreshProfile, updateProfileFields };
}
