import type { AuthFieldErrors, AuthMode } from "../authValidation";
import type { passwordStrength } from "../passwordStrength";
import { t } from "../../../i18n/index.ts";
import { AuthField, PasswordField } from "./AuthField";
import { AuthError, AuthNotice } from "./AuthError";

type Meter = ReturnType<typeof passwordStrength>;

export function SignInForm({
  mode,
  email,
  password,
  onEmail,
  onPassword,
  showPassword,
  onToggleShow,
  passwordMeter,
  fieldErrors,
  error,
  notice,
  busy,
  configured,
  onForgot,
  onSubmit,
  onSwitchMode,
}: {
  mode: AuthMode;
  email: string;
  password: string;
  onEmail: (value: string) => void;
  onPassword: (value: string) => void;
  showPassword: boolean;
  onToggleShow: () => void;
  passwordMeter: Meter | null;
  fieldErrors: AuthFieldErrors;
  error: string | null;
  notice: string | null;
  busy: string | null;
  configured: boolean;
  onForgot: () => void;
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
        Welcome back
      </h2>
      <p className="authSub authSub--center" id="auth-sub">
        Sign in to open your workspace.
      </p>

      <form onSubmit={onSubmit} noValidate>
        <AuthField
          label={t("auth.email.label")}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          autoFocus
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

        <div className="authForgotRow">
          <button
            type="button"
            className="authForgot"
            onClick={onForgot}
            disabled={busy !== null}
          >
            {busy === "reset" ? t("auth.forgot.sending") : t("auth.forgot")}
          </button>
        </div>

        <AuthError message={error} />
        <AuthNotice message={notice} />

        <button
          type="submit"
          className="authPrimary"
          disabled={busy !== null || !configured}
        >
          {busy === "email" ? "Signing in…" : "Sign in"}
        </button>
      </form>

      <p className="authSwitch">
        New to PDFlexi?{" "}
        <button
          type="button"
          className="authSwitchBtn"
          onClick={() => onSwitchMode("signup")}
        >
          Create an account
        </button>
      </p>
      <p className="authTerms">
        By continuing, you agree to our Terms of Service and Privacy Policy.
      </p>
    </>
  );
}
