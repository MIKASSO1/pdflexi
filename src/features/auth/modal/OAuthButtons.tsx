import type { AuthMode } from "../authValidation";
import type { OAuthProvider } from "./types";
import { AuthError } from "./AuthError";

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M17.6 9.2c0-.6-.1-1.2-.2-1.8H9v3.4h4.8a4.1 4.1 0 0 1-1.8 2.7v2.2h2.9c1.7-1.6 2.7-3.9 2.7-6.5Z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.4 0 4.5-.8 6-2.2l-2.9-2.2c-.8.5-1.9.9-3.1.9a5.4 5.4 0 0 1-5.1-3.7H.9v2.3A9 9 0 0 0 9 18Z"
      />
      <path
        fill="#FBBC05"
        d="M3.9 10.8a5.4 5.4 0 0 1 0-3.5V5H.9a9 9 0 0 0 0 8l3-2.2Z"
      />
      <path
        fill="#EA4335"
        d="M9 3.6c1.3 0 2.5.5 3.4 1.3l2.6-2.6A9 9 0 0 0 .9 5l3 2.3A5.4 5.4 0 0 1 9 3.6Z"
      />
    </svg>
  );
}

function MicrosoftMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#F25022" d="M0 0h8.5v8.5H0z" />
      <path fill="#7FBA00" d="M9.5 0H18v8.5H9.5z" />
      <path fill="#00A4EF" d="M0 9.5h8.5V18H0z" />
      <path fill="#FFB900" d="M9.5 9.5H18V18H9.5z" />
    </svg>
  );
}

function GitHubMark() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M12 .5A11.5 11.5 0 0 0 8.4 22.9c.6.1.8-.2.8-.6v-2c-3.2.7-3.9-1.4-3.9-1.4-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.1.1 1.7 1.2 1.7 1.2 1 1.7 2.7 1.2 3.3.9.1-.7.4-1.2.7-1.5-2.6-.3-5.3-1.3-5.3-5.8 0-1.3.5-2.3 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.4 11.4 0 0 1 6 0C17.5 4.9 18.5 5.2 18.5 5.2c.6 1.7.2 2.9.1 3.2.8.9 1.2 1.9 1.2 3.2 0 4.5-2.7 5.5-5.3 5.8.4.4.8 1.1.8 2.2v3.3c0 .4.2.7.8.6A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  );
}

export function OAuthButtons({
  mode,
  configured,
  busy,
  error,
  onRunOAuth,
  onEmailScreen,
  onSwitchMode,
}: {
  mode: AuthMode;
  configured: boolean;
  busy: string | null;
  error: string | null;
  onRunOAuth: (provider: OAuthProvider) => void;
  onEmailScreen: () => void;
  onSwitchMode: (mode: AuthMode) => void;
}) {
  return (
    <>
      <div className="authLogo">
        <img
          className="authLogoImg"
          src="/favicon.svg"
          alt="PDFlexi"
          width={44}
          height={44}
        />
      </div>
      <h2 className="authTitle authTitle--hero" id="auth-title">
        {mode === "signup" ? (
          <>
            Create your
            <br />
            <span className="authTitleAccent">PDFlexi account</span>
          </>
        ) : (
          <>
            Welcome back
            <br />
            <span className="authTitleAccent">to PDFlexi</span>
          </>
        )}
      </h2>
      <p className="authSub authSub--center" id="auth-sub">
        {mode === "signup"
          ? "One account for every PDF tool, Lexi included."
          : "Sign in to open your workspace."}
      </p>

      {!configured && (
        <p className="authNotice" role="status">
          Sign-in is not configured in this build. Add the Supabase anon key to
          the Vault and rebuild.
        </p>
      )}

      <div className="authProviders">
        <button
          type="button"
          className="authProvider authProvider--google"
          onClick={() => onRunOAuth("google")}
          disabled={busy !== null || !configured}
        >
          <GoogleMark />{" "}
          {busy === "google" ? "Opening…" : "Continue with Google"}
        </button>
      </div>
      <div className="authProviders authProviders--row">
        <button
          type="button"
          className="authProvider authProvider--compact"
          onClick={() => onRunOAuth("github")}
          disabled={busy !== null || !configured}
        >
          <GitHubMark /> {busy === "github" ? "Opening…" : "GitHub"}
        </button>
        <button
          type="button"
          className="authProvider authProvider--compact"
          onClick={() => onRunOAuth("azure")}
          disabled={busy !== null || !configured}
        >
          <MicrosoftMark /> {busy === "azure" ? "Opening…" : "Microsoft"}
        </button>
      </div>

      <AuthError message={error} />

      <div className="authDivider">OR</div>

      <button
        type="button"
        className="authProvider authProvider--email"
        onClick={onEmailScreen}
        disabled={busy !== null}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <path d="m3 7 9 6 9-6" />
        </svg>
        Continue with an email code
      </button>

      <p className="authSwitch">
        {mode === "signup" ? "Already have an account?" : "New to PDFlexi?"}{" "}
        <button
          type="button"
          className="authSwitchBtn"
          onClick={() => onSwitchMode(mode === "signup" ? "login" : "signup")}
        >
          {mode === "signup" ? "Sign in" : "Create an account"}
        </button>
      </p>
      <p className="authTerms">
        By continuing, you agree to our Terms of Service and Privacy Policy.
      </p>
    </>
  );
}
