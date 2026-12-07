import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { EmailOtpType, Session, SupabaseClient } from "@supabase/supabase-js";
import { setRouterAuthenticated } from "../../app/router";
import { AUTH_STORAGE_KEY, missingConfigMessage, supabase } from "../../lib/supabaseClient";
import { deviceFingerprint } from "../../lib/deviceFingerprint";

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
  /** Account area (migration 0004): the plan, the credit meter and the company billing details. */
  plan: string | null;
  credits_total: number | null;
  credits_used: number | null;
  credits_reset_at: string | null;
  company_name: string | null;
  billing_email: string | null;
  /** Account area v2 (migration 0005): profile preferences and notification channels. */
  locale: string | null;
  timezone: string | null;
  notify_email: boolean | null;
  notify_inapp: boolean | null;
  /** Migration 0019: company profile, workspace identity and file defaults. */
  company_website: string | null;
  company_country: string | null;
  company_logo_url: string | null;
  workspace_description: string | null;
  workspace_icon: string | null;
  workspace_color: string | null;
  default_export: string | null;
  ocr_quality: string | null;
  /** Migration 0006: Enterprise workspaces are owned by an admin. */
  workspace_role: "admin" | "member" | null;
  created_at: string | null;
};

/** What the server needs to classify and check a company (Step 2). */
export type CompanyRegistrationPayload = {
  company_name: string;
  /** The one-sentence declaration; the server classifies it. */
  activity: string;
  /** Optional legacy classification and contact fields, still accepted by the RPC. */
  main_industry?: string;
  sub_industry?: string;
  other_main_industry?: string;
  other_sub_industry?: string;
  products?: string[];
  website?: string;
  phone?: string;
  tax_id?: string;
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
  company?: CompanyRegistrationPayload;
};

/** The server's answer to a company submission; only it may approve. */
export type CompanyDecision = {
  decision?: "accepted" | "rejected" | "manual_review" | "invalid" | "locked" | "reverification";
  code?: string;
  message?: string;
  industry_label?: string;
  status?: string;
  company_id?: string;
  field?: string;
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
  /** False until the profile row for this session has been read: until then nobody knows
   *  whether the account is finished, so nothing may treat it as done or as missing. */
  profileSettled: boolean;
  configured: boolean;
  displayName: string | null;
  avatarUrl: string | null;
  oauthError: string | null;
  clearOAuthError: () => void;
  /** Set when the signed-in address or device is on the blocklist, whichever provider signed in. */
  accountBlocked: string | null;
  clearAccountBlocked: () => void;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signUpWithPassword: (email: string, password: string, fullName: string) => Promise<{ needsEmailConfirmation: boolean }>;
  signInWithOAuth: (provider: "google" | "azure" | "github") => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendConfirmation: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  saveOnboarding: (payload: OnboardingPayload) => Promise<void>;
  /** Classify the Step 2 sentence without a session. Writes nothing; the RPC decides. */
  previewActivity: (activity: string, email?: string | null, fingerprint?: string | null) => Promise<{ decision: string; message?: string }>;
  retryProfile: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateProfileFields: (fields: Partial<Record<keyof Profile, unknown>>) => Promise<void>;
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

function companyErrorMessage(message: string): string {
  if (/could not find the function|schema cache|does not exist/i.test(message)) {
    return "Company verification is not enabled yet. Apply the compliance migrations (0007, 0008 and 0009) in the Supabase SQL editor, then retry.";
  }
  if (/sign in required|jwt/i.test(message)) {
    return "Your session expired. Sign in again and resubmit the company.";
  }
  return "We could not check the company right now. Try again in a moment.";
}

function redirectTo(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

/** The server's neutral refusal, used only when the block answer arrives without one. */
const BLOCKED_ACCOUNT_MESSAGE =
  "Sorry, this activity is not supported on our platform at this time.";

/** Ten innocuous characters, so the preflight answers about the identity, not the text. */
const NEUTRAL_GATE_TEXT = "consulting services";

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

type AuthCallback = {
  code: string | null;
  flowId: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  tokenHash: string | null;
  otpType: string | null;
  error: string | null;
};

/** Read once at import time: by the time React effects run, the router (or the URL
 *  cleanup) may already have rewritten the hash/query that carries the callback. */
const AUTH_CALLBACK_AT_LOAD: AuthCallback = readAuthCallback();

/** A callback is single-use and StrictMode mounts the effect twice, so it is consumed
 *  once per page load and every mount shares the outcome. */
let authRedirect: Promise<{ error: string | null }> | null = null;

/** A failed exchange leaves the PKCE verifier behind when the callback carried no flow
 *  id (the SDK only knows which slot to delete when it can name the flow), so clear it
 *  here: a stale verifier would be picked up by the next sign-in attempt. */
function clearOrphanedVerifiers() {
  if (typeof window === "undefined") return;
  try {
    const store = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key && key.startsWith(`${AUTH_STORAGE_KEY}-flow`) && key.endsWith("-code-verifier")) keys.push(key);
    }
    keys.push(`${AUTH_STORAGE_KEY}-flows-code-verifier`, `${AUTH_STORAGE_KEY}-code-verifier`);
    for (const key of keys) store.removeItem(key);
  } catch {
    /* storage can be blocked; the sign-in error is already being reported */
  }
}

function consumeAuthRedirect(client: SupabaseClient): Promise<{ error: string | null }> {
  if (!authRedirect) {
    authRedirect = (async () => {
      const cb = AUTH_CALLBACK_AT_LOAD;
      if (cb.error) return { error: cb.error };
      const failed = (message: string) => {
        // Kept on the console so a production report carries the real cause even after
        // the sheet has been dismissed.
        console.warn("[auth] sign-in callback failed:", message);
        clearOrphanedVerifiers();
        return { error: message };
      };
      if (cb.code) {
        let { error } = await client.auth.exchangeCodeForSession(cb.code, cb.flowId ? { flowId: cb.flowId } : undefined);
        // The SDK looks the verifier up in the slot named by ?sb_flow_id and fails fast
        // when that slot is missing. Retry once without the flow id: that path uses the
        // fixed key the SDK dual-writes, which recovers flow ids from older links.
        if (error && cb.flowId && /verifier|pkce|flow/i.test(error.message)) {
          ({ error } = await client.auth.exchangeCodeForSession(cb.code));
        }
        return error ? failed(error.message) : { error: null };
      }
      // Supabase also returns implicit callbacks (#access_token=...) and email links
      // (?token_hash=&type=). Both used to be dropped in silence: no session, no error.
      if (cb.accessToken && cb.refreshToken) {
        const { error } = await client.auth.setSession({ access_token: cb.accessToken, refresh_token: cb.refreshToken });
        return error ? failed(error.message) : { error: null };
      }
      if (cb.tokenHash && cb.otpType) {
        const { error } = await client.auth.verifyOtp({ token_hash: cb.tokenHash, type: cb.otpType as EmailOtpType });
        return error ? failed(error.message) : { error: null };
      }
      return { error: null };
    })().catch((err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }));
  }
  return authRedirect;
}

/** True when the page was loaded with a sign-in result to consume. */
export function hasAuthCallback(): boolean {
  const cb = AUTH_CALLBACK_AT_LOAD;
  return Boolean(cb.code || cb.error || (cb.accessToken && cb.refreshToken) || (cb.tokenHash && cb.otpType));
}

/**
 * The provider comes back as ?code=... (PKCE, with ?sb_flow_id= when several flows
 * were open), as #access_token=... (implicit) or with ?error_description=... on
 * failure. All are read once, before the URL is cleaned, so the sign-in is explicit
 * and any error is something the user can see rather than a header that quietly
 * stays signed out.
 */
export function readAuthCallback(): AuthCallback {
  const empty: AuthCallback = {
    code: null, flowId: null, accessToken: null, refreshToken: null, tokenHash: null, otpType: null, error: null,
  };
  if (typeof window === "undefined") return empty;
  const query = new URLSearchParams(window.location.search);
  const fragment = new URLSearchParams(window.location.hash.replace(/^#\/?/, ""));
  const pick = (key: string) => query.get(key) || fragment.get(key) || null;
  const raw = pick("error_description") || pick("error");
  return {
    ...empty,
    code: pick("code"),
    flowId: pick("sb_flow_id"),
    accessToken: pick("access_token"),
    refreshToken: pick("refresh_token"),
    tokenHash: pick("token_hash"),
    otpType: pick("type"),
    error: raw ? decodeURIComponent(raw.replace(/\+/g, " ")) : null,
  };
}

/** Leftover ?code= would be exchanged again on the next load; drop it once handled. */
function stripAuthParams() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  let touched = false;
  for (const key of ["code", "state", "sb_flow_id", "token_hash", "type", "error", "error_code", "error_description"]) {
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
  const [oauthError, setOauthError] = useState<string | null>(() => AUTH_CALLBACK_AT_LOAD.error);
  const [accountBlocked, setAccountBlocked] = useState<string | null>(null);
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
    const { data, error } = await client.from("profiles").select("*").eq("id", userId).maybeSingle();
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

  // The same blocklist applies to every provider: an address refused during email
  // sign-up cannot get back in through Google, Microsoft or GitHub. The database
  // answers; the client only reports it and ends the session.
  const checkAccountBlock = useCallback(async (): Promise<string | null> => {
    const client = supabase;
    if (!client) return null;
    const email = session?.user.email ?? null;
    const fingerprint = await deviceFingerprint();
    const { data, error } = await client.rpc("compliance_account_block", {
      p_fingerprint: fingerprint,
    });
    if (!error) {
      const answer = (data ?? {}) as { decision?: string; message?: string; blocked?: boolean };
      if (answer.blocked || answer.decision === "rejected") {
        return answer.message || BLOCKED_ACCOUNT_MESSAGE;
      }
      return null;
    }
    // 0014 may not be applied on the project yet. The preflight that already exists
    // reads the same address and device rows before it looks at the sentence, so a
    // neutral sentence turns it into the same answer without any new migration.
    const fallback = await client.rpc("compliance_preview_activity", {
      p_text: NEUTRAL_GATE_TEXT,
      p_email: email,
      p_fingerprint: fingerprint,
    });
    if (fallback.error) return null;
    const answer = (fallback.data ?? {}) as { message?: string; blocked?: boolean };
    return answer.blocked === true ? answer.message || BLOCKED_ACCOUNT_MESSAGE : null;
  }, [session?.user.email]);

  useEffect(() => {
    const client = supabase;
    if (!client) {
      setStatus("ready");
      setReady(true);
      return;
    }
    let cancelled = false;

    // PKCE callback, handled explicitly: swap ?code= for a session before anything
    // reads the URL, and report a failure instead of leaving a spent verifier behind.
    // Shared across mounts because StrictMode mounts this effect twice and a code is
    // single-use; the later mount still gets the result to show.
    void (async () => {
      const redirect = await consumeAuthRedirect(client);
      if (!cancelled && redirect.error) setOauthError(redirect.error);
      if (cancelled) return;
      let restored: Session | null = null;
      try {
        const { data } = await client.auth.getSession();
        restored = data.session;
      } catch {
        restored = null;
      }
      if (cancelled) return;
      setSession(restored);
      if (!restored) setStatus("ready");
      stripAuthParams();
      setReady(true);
    })();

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
    let cancelled = false;
    // The profile is what the header and the menu show, so it is read at once instead of
    // waiting behind the blocklist round trip. A failure in that gate must never leave
    // the account looking empty; a blocked account is signed out right after.
    void loadProfile(userId);
    void (async () => {
      let blocked: string | null = null;
      try {
        blocked = await checkAccountBlock();
      } catch {
        blocked = null;
      }
      if (cancelled) return;
      if (blocked) {
        setAccountBlocked(blocked);
        setProfile(null);
        setProfileError(null);
        setProfileUserId(null);
        setStatus("ready");
        setReady(true);
        await supabase?.auth.signOut();
        return;
      }
    })();
    // Only re-run when the signed-in user changes: a token refresh keeps the same profile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, loadProfile, checkAccountBlock]);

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

  const signInWithOAuth = useCallback(async (provider: "google" | "azure" | "github") => {
    if (!supabase) throw new Error(missingConfigMessage());
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: redirectTo() } });
    if (error) throw error;
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    if (!supabase) throw new Error(missingConfigMessage());
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: redirectTo() });
    if (error) throw error;
  }, []);

  const resendConfirmation = useCallback(async (email: string) => {
    if (!supabase) throw new Error(missingConfigMessage());
    const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: redirectTo() } });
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

      // Personal and Company finish through the same door, so both ask the blocklist.
      // The profiles trigger enforces this again on the database side.
      const blocked = await checkAccountBlock();
      if (blocked) throw new Error(blocked);

      // Two writes from the browser, kept only for a project that has not run 0016 yet.
      const writeFromBrowser = async () => {
        let industryLabel = payload.industry ?? null;
        if (payload.accountType === "enterprise" && payload.company) {
          const { data, error } = await client.rpc("submit_company_registration", {
            p_payload: payload.company,
            p_fingerprint: await deviceFingerprint(),
          });
          if (error) throw new Error(companyErrorMessage(error.message));
          const answer = (data ?? {}) as CompanyDecision;
          if (answer.decision === "rejected") {
            throw new Error(
              answer.message ||
                "We cannot create an account with this information at this time.",
            );
          }
          if (answer.decision === "invalid") throw new Error(answer.message || "Check the highlighted fields.");
          if (answer.decision === "locked" || answer.decision === "reverification") {
            throw new Error(answer.message || "This company needs support before it can change.");
          }
          industryLabel = answer.industry_label ?? industryLabel;
        }
        const { data, error } = await client
          .from("profiles")
          .upsert({
            id: session.user.id,
            email: session.user.email,
            account_type: payload.accountType,
            workspace_name: payload.workspaceName ?? null,
            full_name: payload.companyName ?? (session.user.user_metadata as { full_name?: string } | undefined)?.full_name ?? null,
            personal_purpose: payload.purpose ?? null,
            enterprise_industry: industryLabel,
            interests: payload.interests && payload.interests.length > 0 ? payload.interests : [],
            interest_other: payload.interestOther?.trim() ? payload.interestOther.trim() : null,
            onboarding_completed: true,
            updated_at: new Date().toISOString(),
          })
          .select("*")
          .single();
        if (error) throw new Error(friendlyProfileError(error.message));
        profileRequest.current += 1;
        setProfile(data as Profile);
        setStatus("ready");
      };

      // 0016 owns the whole finish: the shared blocklist (address and device), the
      // company classifier, and the profile row, all in one server-side call.
      const { data, error } = await client.rpc("complete_onboarding", {
        p_payload: payload,
        p_fingerprint: await deviceFingerprint(),
      });
      if (error && (error.code === "PGRST202" || /complete_onboarding/.test(error.message))) {
        await writeFromBrowser();
        return;
      }
      if (error) throw new Error(companyErrorMessage(error.message));
      const answer = (data ?? {}) as CompanyDecision & { profile?: Profile };
      if (answer.decision !== "accepted" || !answer.profile) {
        throw new Error(
          answer.message || "We cannot create an account with this information at this time.",
        );
      }
      profileRequest.current += 1;
      setProfile(answer.profile);
      setStatus("ready");
    },
    [session, checkAccountBlock],
  );

  const retryProfile = useCallback(async () => {
    if (!session) return;
    await loadProfile(session.user.id);
  }, [session, loadProfile]);

  /** Re-reads the profile row (plan, credits, company details) after the account pages
   *  write to it, so the header and the menu show what the database holds. */
  const refreshProfile = useCallback(async () => {
    const client = supabase;
    if (!client || !session) return;
    const { data } = await client.from("profiles").select("*").eq("id", session.user.id).maybeSingle();
    if (data) setProfile(data as Profile);
  }, [session]);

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
    [session],
  );

  const clearOAuthError = useCallback(() => setOauthError(null), []);
  const clearAccountBlocked = useCallback(() => setAccountBlocked(null), []);

  const displayName = useMemo(() => displayNameOf(session, profile), [session, profile]);
  const avatarUrl = useMemo(() => avatarUrlOf(session), [session]);

  const previewActivity = useCallback(async (activity: string, email?: string | null, fingerprint?: string | null) => {
    const client = supabase;
    if (!client) throw new Error(companyErrorMessage("Company verification is not enabled yet."));
    let { data, error } = await client.rpc("compliance_preview_activity", {
      p_text: activity,
      p_email: email ?? null,
      p_fingerprint: fingerprint ?? null,
    });
    // Until 0012 is applied the database only knows the two-argument form; the address
    // block still applies, the device block starts once the migration is in.
    if (error && fingerprint && (error as { code?: string }).code === "PGRST202") {
      ({ data, error } = await client.rpc("compliance_preview_activity", {
        p_text: activity,
        p_email: email ?? null,
      }));
    }
    if (error) throw new Error(companyErrorMessage(error.message));
    if (!data || typeof data.decision !== "string") {
      throw new Error("We could not check that description. Try again.");
    }
    return data as { decision: string; message?: string };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      profile,
      status,
      ready,
      profileError,
      needsOnboarding:
        Boolean(session) && profileUserId === session?.user.id && status !== "loading" && !profile?.onboarding_completed,
      // A session whose row has not been read yet is neither finished nor incomplete: the
      // provider return lands before the profile write, and reading it as "done" closed
      // the steps and dropped the user into a menu that knew no account type.
      profileSettled: !session || (profileUserId === session.user.id && status !== "loading"),
      configured: Boolean(supabase),
      displayName,
      avatarUrl,
      oauthError,
      clearOAuthError,
      accountBlocked,
      clearAccountBlocked,
      signInWithPassword,
      signUpWithPassword,
      signInWithOAuth,
      resetPassword,
      resendConfirmation,
      signOut,
      saveOnboarding,
      previewActivity,
      retryProfile,
      refreshProfile,
      updateProfileFields,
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
      accountBlocked,
      clearAccountBlocked,
      signInWithPassword,
      signUpWithPassword,
      signInWithOAuth,
      resetPassword,
      resendConfirmation,
      signOut,
      saveOnboarding,
      previewActivity,
      retryProfile,
      refreshProfile,
      updateProfileFields,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
