import { createPortal } from "react-dom";
import "../../styles/auth.css";
import { useModalA11y } from "./useModalA11y";
import { authErrorMessage, type AuthMode } from "./authValidation";
import { SheetBoundary } from "./modal/AuthSheetBoundary";
import { AuthSheetMount } from "./modal/AuthSheetMount";
import { OnboardingSteps } from "./modal/OnboardingSteps";
import { finishingScreen, profileErrorScreen } from "./modal/AuthSheetState";
import { useAuthModalState } from "./hooks/useAuthModalState";

export { authErrorMessage };
export type { AuthMode };
export { MISUSE_WARNING } from "./modal/SignUpForm";

type Props = {
  initialMode: AuthMode;
  onClose: () => void;
  /** Reopen the profile steps for a signed-in user (the Profile item in the header menu). */
  forceOnboarding?: boolean;
};

function AuthModalInner({
  initialMode,
  onClose,
  forceOnboarding = false,
}: Props) {
  const state = useAuthModalState({ initialMode, onClose, forceOnboarding });
  const {
    sheetRef,
    finishingOnboarding,
    signup,
    closeIfAllowed,
    onboardingGuard,
  } = state;
  useModalA11y(sheetRef, closeIfAllowed);

  const profileScreen = profileErrorScreen({
    ...onboardingGuard,
    sheetRef,
    closeIfAllowed,
    onClose,
  });
  if (profileScreen) return profileScreen;

  const { session, needsOnboarding, profileSettled, status } = onboardingGuard;
  const waitingForSession = status === "loading";
  if ((session && !profileSettled) || waitingForSession) {
    return createPortal(
      <div className="authOverlay">
        <div
          className="authSheet authSheet--dense"
          role="dialog"
          aria-modal="true"
          aria-labelledby="auth-title"
          aria-busy="true"
          ref={sheetRef}
        >
          <div className="authLogo">
            <img
              className="authLogoImg"
              src="/favicon.svg"
              alt="PDFlexi"
              width={44}
              height={44}
            />
          </div>
          <span className="authSpinner" aria-hidden="true" />
          <h2 className="authTitle authTitle--center" id="auth-title">
            Signing you in
          </h2>
          <p className="authSub authSub--center">
            Opening your account. This takes a moment.
          </p>
        </div>
      </div>,
      document.body,
    );
  }

  const finishingGate = finishingOnboarding && session && needsOnboarding;
  const finishing = finishingGate
    ? finishingScreen({
        finishingOnboarding,
        session,
        needsOnboarding,
        sheetRef,
        closeIfAllowed,
      })
    : null;
  if (finishing) return finishing;

  const { draftOnboarding } = signup;
  if (draftOnboarding || (session && (needsOnboarding || forceOnboarding))) {
    return (
      <OnboardingSteps
        steps={signup}
        sheetRef={sheetRef}
        closeIfAllowed={closeIfAllowed}
        signOut={onboardingGuard.signOut}
        onClose={onClose}
      />
    );
  }

  return <AuthSheetMount state={state} onClose={onClose} />;
}

export default function AuthModal(props: Props) {
  return (
    <SheetBoundary onClose={props.onClose}>
      <AuthModalInner {...props} />
    </SheetBoundary>
  );
}
