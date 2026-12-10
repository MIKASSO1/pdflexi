import { passwordStrength } from "../passwordStrength";
import type { AuthMode } from "../authValidation";
import { t } from "../../../i18n/index.ts";

type Meter = ReturnType<typeof passwordStrength>;

export function AuthField({
  label,
  type,
  name,
  autoComplete,
  value,
  onChange,
  placeholder,
  error,
  errorId,
  autoFocus,
  inputMode,
}: {
  label: string;
  type: "text" | "email";
  name: string;
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  error?: string;
  errorId: string;
  autoFocus?: boolean;
  inputMode?: "email";
}) {
  return (
    <label className="authField">
      <span className="authLabel">{label}</span>
      <input
        className="authInput"
        type={type}
        name={name}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        {...(autoFocus ? { "data-autofocus": true } : {})}
        {...(inputMode ? { inputMode } : {})}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
      />
      {error && (
        <span className="authFieldError" id={errorId} role="alert">
          {error}
        </span>
      )}
    </label>
  );
}

export function PasswordField({
  mode,
  password,
  onChange,
  showPassword,
  onToggleShow,
  passwordMeter,
  error,
}: {
  mode: AuthMode;
  password: string;
  onChange: (value: string) => void;
  showPassword: boolean;
  onToggleShow: () => void;
  passwordMeter: Meter | null;
  error?: string;
}) {
  return (
    <label className="authField">
      <span className="authLabel">{t("auth.password.label")}</span>
      <span className="authPasswordWrap">
        <input
          className="authInput"
          type={showPassword ? "text" : "password"}
          name="password"
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          value={password}
          onChange={(e) => onChange(e.target.value)}
          placeholder={
            mode === "signup"
              ? t("auth.password.placeholderSignup")
              : t("auth.password.placeholderLogin")
          }
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "auth-password-error" : undefined}
        />
        <button
          type="button"
          className="authShow"
          onClick={onToggleShow}
          aria-label={
            showPassword ? t("auth.password.hide") : t("auth.password.show")
          }
        >
          {showPassword
            ? t("auth.password.hideShort")
            : t("auth.password.showShort")}
        </button>
      </span>
      {passwordMeter && mode === "signup" && (
        <span className="authStrength" data-level={passwordMeter.level}>
          <span className="authStrengthTrack" aria-hidden="true">
            <span className="authStrengthFill" />
          </span>
          <span className="authStrengthLabel" role="status" aria-live="polite">
            {passwordMeter.label}
          </span>
        </span>
      )}
      {error && (
        <span className="authFieldError" id="auth-password-error" role="alert">
          {error}
        </span>
      )}
    </label>
  );
}
