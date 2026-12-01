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
  /** False until the stored session has been restored, so the header never flashes "Sign in". */
  ready: boolean;
  profileError: string | null;
  needsOnboarding: boolean;
  configured: boolean;
  displayName: string | null;
  avatarUrl: string | null;
  oauthError: string | null;
  clearOAuthError: () => void;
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

type UserMeta = {
  full_name?: string;
  name?: string;
  avatar_url?: string;
  picture?: string;
  preferred_username?: string;
};

function metadataOf(session: Session | null): UserMeta {
  return (session?.user.user_metadata ?? {}) as UserMeta;
}

function displayNameOf(session: Session | null, profile: Profile | null): string | null {
  const meta = metadataOf(session);
  const candidates = [profile?.full_name, meta.full_name, meta.name, meta.preferred_username, session?.user.email?.split("@")[0]];
  for (const value of candidates) {
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (trimmed) return trimmed;
  }
  return null;
}

function avatarUrlOf(session: Session | null): string | null {
  const meta = metadataOf(session);
  const url = meta.avatar_url || meta.picture;
  return typeof url === "string" && /^https?:\/\//i.test(url) ? url : null;
}

/** The provider reports a failed login as ?error=... (query) or #error=... (hash). */
function readOAuthError(): string | null {
  if (typeof window === "undefined") return null;
  const fromQuery = new URLSearchParams(window.location.search).get("error_description");
  const hash = window.location.hash;
  const fromHash = hash.includes("error") ? new URLSearchParams(hash.replace(/^#\/?/, "")).get("error_description") : null;
  const raw = fromQuery || fromHash;
  if (!raw) return null;
  return decodeURIComponent(raw.replace(/\+/g, " "));
}

/** Leftover ?code= would be exchanged again on the next load; drop it once handled. */
function stripAuthParams() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  let touched = false;
  for (const key of ["code", "state", "error", "error_code", "error_description"]) {
    if (url.searchParams.has(key)) {
      url.searchParams.delete(key);
      touched = true;
    }
  }
  const hash = url.hash;
  if (hash.includes("access_token=") || hash.includes("error_description=")) {
    url.hash = "";
    touched = true;
  } else if (hash.startsWith("#/") === false && hash.length > 1) {
    url.hash = "";
    touched = true;
  }
  if (touched) window.history.replaceState({}, document.title, `${url.pathname}${url.search}${url.hash}`);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [ready, setReady] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(() => readOAuthError());
  // Which user id the profile lookup finished for (success or error). The onboarding
  // gate waits for this so a page refresh never shows onboarding to a complete user.
  const [profileUserId, setProfileUserId] = useState<string | null>(null);

  const loadProfile = useCallback(async (userId: string, email: string | null, metaName: string | null) => {
    const client = supabase;
    if (!client) {
      setStatus("error");
      setProfileError(missingConfigMessage());
      return;
    }
    setStatus("loading");
    setProfileUserId(userId);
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
      // The sign-up trigger may have created the row between our select and insert.
      const { data: existing } = await client.from("profiles").select("*").eq("id", userId).maybeSingle();
      if (existing) {
        setProfile(existing as Profile);
        setProfileError(null);
        setStatus("ready");
        return;
      }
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
      setReady(true);
      return;
    }
    let cancelled = false;
    void client.auth
      .getSession()
      .then(({ data }) => {
        if (cancelled) return;
        setSession(data.session);
        if (!data.session) setStatus("ready");
        stripAuthParams();
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setReady(true);
      });
    const { data: sub } = client.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (next) {
        // A Google/email callback just completed: the verifier and ?code= are spent.
        if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") stripAuthParams();
        return;
      }
      setProfile(null);
      setProfileError(null);
      setProfileUserId(null);
      setStatus("ready");
      setReady(true);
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
    const meta = metadataOf(session);
    const name = (meta.full_name || meta.name || "").trim() || null;
    void loadProfile(userId, session?.user.email ?? null, name);
    // Only re-run when the signed-in user changes: a token refresh keeps the same profile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    const meta = metadataOf(session);
    const name = (meta.full_name || meta.name || "").trim() || null;
    await loadProfile(session.user.id, session.user.email ?? null, name);
  }, [session, loadProfile]);

  const clearOAuthError = useCallback(() => setOauthError(null), []);

  const displayName = useMemo(() => displayNameOf(session, profile), [session, profile]);
  const avatarUrl = useMemo(() => avatarUrlOf(session), [session]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      profile,
      status,
      ready,
      profileError,
      needsOnboarding:
        Boolean(session) && profileUserId === session?.user.id && status !== "loading" && !profile?.onboarding_completed,
      configured: Boolean(supabase),
      displayName,
      avatarUrl,
      oauthError,
      clearOAuthError,
      signInWithPassword,
      signUpWithPassword,
      signInWithOAuth,
      resetPassword,
      signOut,
      saveOnboarding,
      retryProfile,
    }),
    [
      session,
      profile,
      status,
      ready,
      profileError,
      profileUserId,
      displayName,
      avatarUrl,
      oauthError,
      clearOAuthError,
      signInWithPassword,
      signUpWithPassword,
      signInWithOAuth,
      resetPassword,
      signOut,
      saveOnboarding,
      retryProfile,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
