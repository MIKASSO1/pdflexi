import { AuthSheet } from "./AuthSheet";
import type { useAuthModalState } from "../hooks/useAuthModalState";

type State = ReturnType<typeof useAuthModalState>;

export function AuthSheetMount({
  state,
  onClose,
}: {
  state: State;
  onClose: () => void;
}) {
  return (
    <AuthSheet
      screen={state.screen}
      mode={state.mode}
      configured={state.auth.configured}
      busy={state.busy}
      error={state.error}
      notice={state.notice}
      fieldErrors={state.fieldErrors}
      name={state.name}
      email={state.email}
      password={state.password}
      showPassword={state.showPassword}
      passwordMeter={state.passwordMeter}
      mailAppHref={state.mailAppHref}
      showcase={state.showcase}
      sheetRef={state.sheetRef}
      signup={state.signup}
      submitSignIn={state.submitSignIn}
      onForgot={state.onForgot}
      onClose={onClose}
      onEmailScreen={() => state.setScreen("email")}
      onSwitchMode={state.switchMode}
      onName={state.setName}
      onEmail={state.setEmail}
      onPassword={state.setPassword}
      onToggleShow={() => state.setShowPassword((value) => !value)}
    />
  );
}
