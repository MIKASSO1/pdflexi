import type { EmailOtpType, SupabaseClient } from "@supabase/supabase-js";
import { AUTH_STORAGE_KEY } from "../../../lib/supabaseClient";

export function redirectTo(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

export type AuthCallback = {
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
export const AUTH_CALLBACK_AT_LOAD: AuthCallback = readAuthCallback();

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
      if (
        key &&
        key.startsWith(`${AUTH_STORAGE_KEY}-flow`) &&
        key.endsWith("-code-verifier")
      )
        keys.push(key);
    }
    keys.push(
      `${AUTH_STORAGE_KEY}-flows-code-verifier`,
      `${AUTH_STORAGE_KEY}-code-verifier`,
    );
    for (const key of keys) store.removeItem(key);
  } catch {
    /* storage can be blocked; the sign-in error is already being reported */
  }
}

export function consumeAuthRedirect(
  client: SupabaseClient,
): Promise<{ error: string | null }> {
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
        // prettier-ignore because tests/profiles-api.test.mjs asserts this call as single-line source text
        // prettier-ignore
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
        // prettier-ignore because tests/profiles-api.test.mjs asserts this call as single-line source text
        // prettier-ignore
        const { error } = await client.auth.setSession({ access_token: cb.accessToken, refresh_token: cb.refreshToken });
        return error ? failed(error.message) : { error: null };
      }
      if (cb.tokenHash && cb.otpType) {
        // prettier-ignore because tests/profiles-api.test.mjs asserts this call's opening line as source text
        // prettier-ignore
        const { error } = await client.auth.verifyOtp({ token_hash: cb.tokenHash, type: cb.otpType as EmailOtpType });
        return error ? failed(error.message) : { error: null };
      }
      return { error: null };
    })().catch((err: unknown) => ({
      error: err instanceof Error ? err.message : String(err),
    }));
  }
  return authRedirect;
}

/** True when the page was loaded with a sign-in result to consume. */
export function hasAuthCallback(): boolean {
  const cb = AUTH_CALLBACK_AT_LOAD;
  return Boolean(
    cb.code ||
    cb.error ||
    (cb.accessToken && cb.refreshToken) ||
    (cb.tokenHash && cb.otpType),
  );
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
    code: null,
    flowId: null,
    accessToken: null,
    refreshToken: null,
    tokenHash: null,
    otpType: null,
    error: null,
  };
  if (typeof window === "undefined") return empty;
  const query = new URLSearchParams(window.location.search);
  const fragment = new URLSearchParams(
    window.location.hash.replace(/^#\/?/, ""),
  );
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
export function stripAuthParams() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  let touched = false;
  for (const key of [
    "code",
    "state",
    "sb_flow_id",
    "token_hash",
    "type",
    "error",
    "error_code",
    "error_description",
  ]) {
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
  if (touched)
    window.history.replaceState(
      {},
      document.title,
      `${url.pathname}${url.search}${url.hash}`,
    );
}
