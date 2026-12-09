import { useRef, useState } from "react";
import { useAuth } from "../AuthProvider";
import { pickShowcase } from "../../../data/authShowcase";
import { passwordStrength } from "../passwordStrength";
import {
  mailAppHrefFor,
  type AuthFieldErrors,
  type AuthMode,
} from "../authValidation";
import { useOAuthFlow } from "./useOAuth";
import { useSignInFlow } from "./useSignIn";
import { peekOnboardingDraft, useSignUpFlow } from "./useSignUp";
import { useResetPasswordFlow } from "./useResetPassword";
import type { Busy, Screen } from "../modal/types";

export function useAuthModalState({
  initialMode,
  onClose,
  forceOnboarding = false,
}: {
  initialMode: AuthMode;
  onClose: () => void;
  forceOnboarding?: boolean;
}) {
  const auth = useAuth();
  const {
    session,
    needsOnboarding,
    profileSettled,
    profileError,
    status,
    oauthError,
    clearOAuthError,
    accountBlocked,
    clearAccountBlocked,
    signOut,
    retryProfile,
  } = auth;

  const sheetRef = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState<Screen>("providers");
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<AuthFieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  // prettier-ignore because tests/onboarding-resume.test.mjs asserts this line as single-line source text
  // prettier-ignore
  const [finishingOnboarding, setFinishingOnboarding] = useState(() => peekOnboardingDraft() !== null);
  const [showcase] = useState(() => pickShowcase());

  const passwordMeter = password.length > 0 ? passwordStrength(password) : null;
  const applyBusy = (value: string | null) => setBusy(value as Busy);

  const { beginOAuth } = useOAuthFlow({
    oauthError,
    clearOAuthError,
    accountBlocked,
    clearAccountBlocked,
    signInWithOAuth: auth.signInWithOAuth,
    setScreen,
    setBusy: applyBusy,
    setError,
    setNotice,
  });
  const signup = useSignUpFlow({
    auth,
    mode,
    name,
    email,
    password,
    forceOnboarding,
    onClose,
    beginOAuth,
    setError,
    setNotice,
    setFieldErrors,
    setBusy: applyBusy,
    setScreen,
    setFinishingOnboarding,
  });
  const { onForgot } = useResetPasswordFlow({
    email,
    resetPassword: auth.resetPassword,
    setError,
    setNotice,
    setBusy: applyBusy,
    setScreen,
  });
  const { submitSignIn } = useSignInFlow({
    mode,
    name,
    email,
    password,
    signInWithPassword: auth.signInWithPassword,
    setError,
    setNotice,
    setFieldErrors,
    setBusy: applyBusy,
    setDraftOnboarding: signup.setDraftOnboarding,
    setStage: signup.setStage,
    setEntryScreen: signup.setEntryScreen,
  });

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
    setFieldErrors({});
  };

  // prettier-ignore because tests/profiles-api.test.mjs asserts this line as single-line source text
  // prettier-ignore
  const onboardingLocked = Boolean(session) && needsOnboarding && !forceOnboarding;
  const closeIfAllowed = onboardingLocked ? () => {} : onClose;

  return {
    auth,
    sheetRef,
    screen,
    setScreen,
    mode,
    name,
    setName,
    email,
    setEmail,
    password,
    setPassword,
    showPassword,
    setShowPassword,
    fieldErrors,
    error,
    notice,
    busy,
    finishingOnboarding,
    showcase,
    passwordMeter,
    mailAppHref: mailAppHrefFor(email),
    signup,
    onForgot,
    submitSignIn,
    switchMode,
    closeIfAllowed,
    onboardingGuard: {
      session,
      needsOnboarding,
      profileSettled,
      profileError,
      status,
      signOut,
      retryProfile,
    },
  };
}
