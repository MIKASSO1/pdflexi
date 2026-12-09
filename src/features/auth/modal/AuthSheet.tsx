import { createPortal } from "react-dom";
import AuthAside from "../AuthAside";
import { sheetClassName } from "./authModalStyles";
import { OAuthButtons } from "./OAuthButtons";
import { CheckEmailScreen } from "./CheckEmailScreen";
import { SignInForm } from "./SignInForm";
import { SignUpForm } from "./SignUpForm";
import type { AuthFieldErrors, AuthMode } from "../authValidation";
import type { passwordStrength } from "../passwordStrength";
import type { Busy, Screen } from "./types";
import type { AuthShowcaseItem } from "../../../data/authShowcase";
import type { useSignUpFlow } from "../hooks/useSignUp";

type Meter = ReturnType<typeof passwordStrength>;

export function AuthSheet({
  screen,
  mode,
  configured,
  busy,
  error,
  notice,
  fieldErrors,
  name,
  email,
  password,
  showPassword,
  passwordMeter,
  mailAppHref,
  showcase,
  sheetRef,
  signup,
  submitSignIn,
  onForgot,
  onClose,
  onEmailScreen,
  onSwitchMode,
  onName,
  onEmail,
  onPassword,
  onToggleShow,
}: {
  screen: Screen;
  mode: AuthMode;
  configured: boolean;
  busy: Busy;
  error: string | null;
  notice: string | null;
  fieldErrors: AuthFieldErrors;
  name: string;
  email: string;
  password: string;
  showPassword: boolean;
  passwordMeter: Meter | null;
  mailAppHref: string;
  showcase: AuthShowcaseItem;
  sheetRef: React.RefObject<HTMLDivElement | null>;
  signup: ReturnType<typeof useSignUpFlow>;
  submitSignIn: (event: React.FormEvent<HTMLFormElement>) => Promise<void>;
  onForgot: () => Promise<void>;
  onClose: () => void;
  onEmailScreen: () => void;
  onSwitchMode: (mode: AuthMode) => void;
  onName: (value: string) => void;
  onEmail: (value: string) => void;
  onPassword: (value: string) => void;
  onToggleShow: () => void;
}) {
  return createPortal(
    <div
      className="authOverlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={sheetClassName(screen)}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        aria-describedby="auth-sub"
        ref={sheetRef}
      >
        <button
          type="button"
          className="authClose"
          onClick={onClose}
          aria-label="Close sign in"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>

        {screen !== "checkEmail" && <AuthAside item={showcase} />}

        {screen === "checkEmail" ? (
          <CheckEmailScreen
            mode={mode}
            email={email}
            mailAppHref={mailAppHref}
            resendLeft={signup.resendLeft}
            resendBusy={signup.resendBusy}
            resendNote={signup.resendNote}
            onResend={signup.resendEmail}
            onBack={signup.backFromCheckEmail}
          />
        ) : screen === "providers" ? (
          <OAuthButtons
            mode={mode}
            configured={configured}
            busy={busy}
            error={error}
            onRunOAuth={signup.runOAuth}
            onEmailScreen={onEmailScreen}
            onSwitchMode={onSwitchMode}
          />
        ) : mode === "signup" ? (
          <SignUpForm
            mode={mode}
            name={name}
            email={email}
            password={password}
            onName={onName}
            onEmail={onEmail}
            onPassword={onPassword}
            showPassword={showPassword}
            onToggleShow={onToggleShow}
            passwordMeter={passwordMeter}
            warningOpen={signup.warningOpen}
            onDismissWarning={() => signup.setWarningOpen(false)}
            fieldErrors={fieldErrors}
            error={error}
            notice={notice}
            busy={busy}
            configured={configured}
            onSubmit={signup.submitSignUp}
            onSwitchMode={onSwitchMode}
          />
        ) : (
          <SignInForm
            mode={mode}
            email={email}
            password={password}
            onEmail={onEmail}
            onPassword={onPassword}
            showPassword={showPassword}
            onToggleShow={onToggleShow}
            passwordMeter={passwordMeter}
            fieldErrors={fieldErrors}
            error={error}
            notice={notice}
            busy={busy}
            configured={configured}
            onForgot={onForgot}
            onSubmit={submitSignIn}
            onSwitchMode={onSwitchMode}
          />
        )}
      </div>
    </div>,
    document.body,
  );
}
