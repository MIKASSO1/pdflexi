import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { setRouterAuthenticated } from "../../../app/router";
import { supabase } from "../../../lib/supabaseClient";
import {
  AUTH_CALLBACK_AT_LOAD,
  consumeAuthRedirect,
  stripAuthParams,
} from "./authCallback";
import type { AuthStatus } from "../authTypes";

type SessionOptions = {
  /** Clears the profile state and marks the status ready when no session is left. */
  onSignedOut: () => void;
  setStatus: (status: AuthStatus) => void;
};

export function useSession({ onSignedOut, setStatus }: SessionOptions) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(
    () => AUTH_CALLBACK_AT_LOAD.error,
  );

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
        if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED")
          stripAuthParams();
        return;
      }
      onSignedOut();
      setReady(true);
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [onSignedOut, setStatus]);

  useEffect(() => {
    setRouterAuthenticated(Boolean(session));
  }, [session]);

  const clearOAuthError = useCallback(() => setOauthError(null), []);

  return { session, ready, setReady, oauthError, clearOAuthError };
}
