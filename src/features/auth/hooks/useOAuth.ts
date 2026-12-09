import { useEffect } from "react";
import { authErrorMessage } from "../authValidation";
import type { Busy, OAuthProvider, Screen } from "../modal/types";

type OAuthOptions = {
  oauthError: string | null;
  clearOAuthError: () => void;
  accountBlocked: string | null;
  clearAccountBlocked: () => void;
  signInWithOAuth: (provider: OAuthProvider) => Promise<unknown>;
  setScreen: (screen: Screen) => void;
  setBusy: (busy: Busy) => void;
  setError: (message: string | null) => void;
  setNotice: (message: string | null) => void;
};

// The OAuth flow: the provider round trip and the two errors a provider or the
// blocklist can hand back through the URL.
export function useOAuthFlow(options: OAuthOptions) {
  const {
    oauthError,
    clearOAuthError,
    accountBlocked,
    clearAccountBlocked,
    signInWithOAuth,
    setScreen,
    setBusy,
    setError,
    setNotice,
  } = options;

  // A failed Google/Microsoft round trip comes back as ?error_description=...; show
  // it once, on the providers screen, before handing the text over.
  useEffect(() => {
    if (!oauthError) return;
    setScreen("providers");
    setBusy(null);
    setError(authErrorMessage(oauthError));
    clearOAuthError();
  }, [oauthError, clearOAuthError]);

  useEffect(() => {
    if (!accountBlocked) return;
    setScreen("providers");
    setBusy(null);
    setError(authErrorMessage(accountBlocked));
    clearAccountBlocked();
  }, [accountBlocked, clearAccountBlocked]);

  const beginOAuth = async (provider: OAuthProvider) => {
    setError(null);
    setNotice(null);
    setBusy(provider);
    try {
      await signInWithOAuth(provider);
      // The browser leaves for the provider; keep the spinner until it does.
    } catch (err) {
      setError(authErrorMessage(err));
      setBusy(null);
    }
  };

  return { beginOAuth };
}
