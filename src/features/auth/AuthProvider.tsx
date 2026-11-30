import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { setRouterAuthenticated } from "../../app/router";
import { missingConfigMessage, supabase } from "../../lib/supabaseClient";

export type AccountType = "personal" | "enterprise";

export type Profile = {
  id: string;
  email: string | null;
  full_name: string | null;
  workspace_name: string | null;
  account_type: AccountType | null;
  personal_purpose: string | null;
  enterprise_industry: string | null;
  interests: string[] | null;
  interest_other: string | null;
  onboarding_completed: boolean;
};

export type OnboardingPayload = {
  accountType: AccountType;
  workspaceName?: string;
  companyName?: string;
  purpose?: string;
  industry?: string;
  remember?: boolean;
  interests?: string[];
  interestOther?: string;
};

type AuthStatus = "loading" | "ready" | "error";

type AuthContextValue = {
  session: Session | null;
  profile: Profile | null;
  status: AuthStatus;
  profileError: string | null;
  needsOnboarding: boolean;
  configured: boolean;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signUpWithPassword: (email: string, password: string, fullName: string) => Promise<{ needsEmailConfirmation: boolean }>;
  signInWithOAuth: (provider: "google" | "azure") => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  saveOnboarding: (payload: OnboardingPayload) => Promise<void>;
  retryProfile: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function friendlyProfileError(message: string): string {
  if (/interests|interest_other/i.test(message) && /column/i.test(message)) {
    return "The interests columns are missing. Run supabase/migrations/0002_interests.sql in the Supabase SQL editor, then retry.";
  }
  if (/does not exist|schema cache|relation/i.test(message)) {
    return "Your profile table is missing. Run the SQL in supabase/migrations/0001_profiles.sql in the Supabase SQL editor, then retry.";
  }
  return message;
}

function redirectTo(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [profileError, setProfileError] = useState<string | null>(null);

  const loadProfile = useCallback(async (userId: string, email: string | null, metaName: string | null) => {
    const client = supabase;
    if (!client) {
      setStatus("error");
      setProfileError(missingConfigMessage());
      return;
    }
    setStatus("loading");
    const { data, error } = await client.from("profiles").select("*").eq("id", userId).maybeSingle();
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
    // No trigger-created row yet: seed the starting profile for this user.
    const { data: created, error: insertError } = await client
      .from("profiles")
      .insert({ id: userId, email, full_name: metaName })
      .select("*")
      .single();
    if (insertError) {
      setProfile(null);
      setProfileError(friendlyProfileError(insertError.message));
      setStatus("error");
      return;
    }
    setProfile(created as Profile);
    setProfileError(null);
    setStatus("ready");
  }, []);

  useEffect(() => {
    const client = supabase;
    if (!client) {
      setStatus("ready");
      return;
    }
    let cancelled = false;
    void client.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      setSession(data.session);
      if (!data.session) setStatus("ready");
    });
    const { data: sub } = client.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (!next) {
        setProfile(null);
        setProfileError(null);
        setStatus("ready");
      }
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    setRouterAuthenticated(Boolean(session));
  }, [session]);

  const userId = session?.user.id;
  useEffect(() => {
    if (!userId) return;
    const meta = session?.user.user_metadata as { full_name?: string } | undefined;
    void loadProfile(userId, session?.user.email ?? null, meta?.full_name ?? null);
  }, [userId, loadProfile]);

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error(missingConfigMessage());
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }, []);

  const signUpWithPassword = useCallback(async (email: string, password: string, fullName: string) => {
    if (!supabase) throw new Error(missingConfigMessage());
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName }, emailRedirectTo: redirectTo() },
    });
    if (error) throw error;
    return { needsEmailConfirmation: !data.session };
  }, []);

  const signInWithOAuth = useCallback(async (provider: "google" | "azure") => {
    if (!supabase) throw new Error(missingConfigMessage());
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: redirectTo() } });
    if (error) throw error;
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    if (!supabase) throw new Error(missingConfigMessage());
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() });
    if (error) throw error;
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setProfile(null);
  }, []);

  const saveOnboarding = useCallback(
    async (payload: OnboardingPayload) => {
      const client = supabase;
      if (!client || !session) throw new Error("Sign in first.");
      const { data, error } = await client
        .from("profiles")
        .upsert({
          id: session.user.id,
          email: session.user.email,
          account_type: payload.accountType,
          workspace_name: payload.workspaceName ?? null,
          full_name: payload.companyName ?? (session.user.user_metadata as { full_name?: string } | undefined)?.full_name ?? null,
          personal_purpose: payload.purpose ?? null,
          enterprise_industry: payload.industry ?? null,
          interests: payload.interests && payload.interests.length > 0 ? payload.interests : [],
          interest_other: payload.interestOther?.trim() ? payload.interestOther.trim() : null,
          onboarding_completed: true,
          updated_at: new Date().toISOString(),
        })
        .select("*")
        .single();
      if (error) throw new Error(friendlyProfileError(error.message));
      setProfile(data as Profile);
      setStatus("ready");
    },
    [session],
  );

  const retryProfile = useCallback(async () => {
    if (!session) return;
    const meta = session.user.user_metadata as { full_name?: string } | undefined;
    await loadProfile(session.user.id, session.user.email ?? null, meta?.full_name ?? null);
  }, [session, loadProfile]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      profile,
      status,
      profileError,
      needsOnboarding: Boolean(session) && status !== "loading" && !profile?.onboarding_completed,
      configured: Boolean(supabase),
      signInWithPassword,
      signUpWithPassword,
      signInWithOAuth,
      resetPassword,
      signOut,
      saveOnboarding,
      retryProfile,
    }),
    [session, profile, status, profileError, signInWithPassword, signUpWithPassword, signInWithOAuth, resetPassword, signOut, saveOnboarding, retryProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
