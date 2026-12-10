import type { AuthFieldErrors, AuthMode } from "../authValidation";
import type { passwordStrength } from "../passwordStrength";
import { t } from "../../../i18n/index.ts";
import { AuthField, PasswordField } from "./AuthField";
import { AuthError, AuthNotice } from "./AuthError";

export const MISUSE_WARNING =
  "⚠️ PDFlexi must not be used for forgery, falsifying official documents, or any unlawful activity. " +
  "You are solely responsible for the files you upload and edit. Accounts found to be involved in such misuse will be permanently banned.";

type Meter = ReturnType<typeof passwordStrength>;

export function SignUpForm({
  mode,
  name,
  email,
  password,
  onName,
  onEmail,
  onPassword,
  showPassword,
  onToggleShow,
  passwordMeter,
  warningOpen,
  onDismissWarning,
  fieldErrors,
  error,
  notice,
  busy,
  configured,
  onSubmit,
  onSwitchMode,
}: {
  mode: AuthMode;
  name: string;
  email: string;
  password: string;
  onName: (value: string) => void;
  onEmail: (value: string) => void;
  onPassword: (value: string) => void;
  showPassword: boolean;
  onToggleShow: () => void;
  passwordMeter: Meter | null;
  warningOpen: boolean;
  onDismissWarning: () => void;
  fieldErrors: AuthFieldErrors;
  error: string | null;
  notice: string | null;
  busy: string | null;
  configured: boolean;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onSwitchMode: (mode: AuthMode) => void;
}) {
  return (
    <>
      <div className="authLogo">
        <span className="authMark authMark--lg" aria-hidden="true">
          P
        </span>
      </div>
      <h2 className="authTitle authTitle--center" id="auth-title">
        Create your account
      </h2>
      <p className="authSub authSub--center" id="auth-sub">
        One account for every PDF tool, Lexi included.
      </p>

      {mode === "signup" && warningOpen && (
        <div className="authWarning" role="note">
          <span className="authWarningText">{MISUSE_WARNING}</span>
          <button
            type="button"
            className="authWarningClose"
            onClick={onDismissWarning}
            aria-label="Dismiss warning"
          >
            <svg
              viewBox="0 0 12 12"
              width="12"
              height="12"
              aria-hidden="true"
              focusable="false"
            >
              <path
                d="M2 2l8 8M10 2l-8 8"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      )}

      <form onSubmit={onSubmit} noValidate>
        <AuthField
          label={t("auth.name.label")}
          type="text"
          name="name"
          autoComplete="name"
          value={name}
          onChange={onName}
          placeholder={t("auth.name.placeholder")}
          error={fieldErrors.name}
          errorId="auth-name-error"
        />
        <AuthField
          label={t("auth.email.label")}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={onEmail}
          placeholder={t("auth.email.placeholder")}
          error={fieldErrors.email}
          errorId="auth-email-error"
        />
        <PasswordField
          mode={mode}
          password={password}
          onChange={onPassword}
          showPassword={showPassword}
          onToggleShow={onToggleShow}
          passwordMeter={passwordMeter}
          error={fieldErrors.password}
        />

        <AuthError message={error} />
        <AuthNotice message={notice} />

        <button
          type="submit"
          className="authPrimary"
          disabled={busy !== null || !configured}
        >
          {busy === "email" ? "Creating…" : "Create account"}
        </button>
      </form>

      <p className="authSwitch">
        Already have an account?{" "}
        <button
          type="button"
          className="authSwitchBtn"
          onClick={() => onSwitchMode("login")}
        >
          Sign in
        </button>
      </p>
      <p className="authTerms">
        By continuing, you agree to our Terms of Service and Privacy Policy.
      </p>
    </>
  );
}
