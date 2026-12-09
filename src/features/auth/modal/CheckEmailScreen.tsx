import type { AuthMode } from "../authValidation";

export function CheckEmailScreen({
  mode,
  email,
  mailAppHref,
  resendLeft,
  resendBusy,
  resendNote,
  onResend,
  onBack,
}: {
  mode: AuthMode;
  email: string;
  mailAppHref: string;
  resendLeft: number;
  resendBusy: boolean;
  resendNote: string | null;
  onResend: () => void;
  onBack: () => void;
}) {
  return (
    <>
      <div className="authLogo">
        <span className="authMark authMark--lg" aria-hidden="true">
          P
        </span>
      </div>
      <h2 className="authTitle authTitle--center" id="auth-title">
        Check your email
      </h2>
      <p className="authSub authSub--center" id="auth-sub">
        We sent a link to {email.trim()}. Open it
        {mode === "signup"
          ? " to activate your account"
          : " to reset your password"}{" "}
        — this sheet continues where you left off.
      </p>
      <a
        className="authPrimary authPrimary--link"
        href={mailAppHref}
        target="_blank"
        rel="noreferrer"
      >
        Open email app
      </a>
      {mode === "signup" && (
        <div className="authStack">
          <button
            type="button"
            className="authGhost"
            onClick={onResend}
            disabled={resendLeft > 0 || resendBusy || !email.trim()}
          >
            {resendBusy
              ? "Sending…"
              : resendLeft > 0
                ? `Resend email in ${resendLeft}s`
                : "Resend email"}
          </button>
        </div>
      )}
      {resendNote && (
        <p className="authNotice" role="status">
          {resendNote}
        </p>
      )}
      <p className="authTerms">
        You can update these answers anytime from your workspace.
      </p>
      <button type="button" className="authBackLink" onClick={onBack}>
        Back
      </button>
    </>
  );
}
