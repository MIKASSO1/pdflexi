import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  type ReactNode,
} from "react";
import { supabase } from "../../lib/supabaseClient";
import { signInWithOAuth, signInWithPassword } from "./actions/signIn";
import { resendConfirmation, signUpWithPassword } from "./actions/signUp";
import { signOut as endSession } from "./actions/signOut";
import { resetPassword } from "./actions/resetPassword";
import { useOnboarding } from "./actions/onboarding";
import type { AuthContextValue } from "./authTypes";
import { useAccountBlock, useAccountBlockGate } from "./guards/accountBlock";
import { previewActivity } from "./guards/activityPreview";
import { avatarUrlOf, displayNameOf } from "./session/identity";
import { useProfileSession, useProfileState } from "./session/useProfile";
import { useSession } from "./session/useSession";

export type {
  AccountType,
  AuthStatus,
  AuthContextValue,
  CompanyDecision,
  CompanyRegistrationPayload,
  OnboardingPayload,
  Profile,
} from "./authTypes";

export { hasAuthCallback, readAuthCallback } from "./session/authCallback";
export type { AuthCallback } from "./session/authCallback";

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const profileState = useProfileState();
  const {
    profile,
    status,
    setStatus,
    profileError,
    profileUserId,
    loadProfile,
    writeProfile,
    resetProfile,
    forgetProfile,
    setProfile,
  } = profileState;
  const { session, ready, setReady, oauthError, clearOAuthError } = useSession({
    onSignedOut: resetProfile,
    setStatus,
  });
  const { retryProfile, refreshProfile, updateProfileFields } =
    useProfileSession(session, loadProfile, setProfile);
  const {
    accountBlocked,
    setAccountBlocked,
    checkAccountBlock,
    clearAccountBlocked,
  } = useAccountBlock(session);

  useAccountBlockGate({
    userId: session?.user.id,
    loadProfile,
    checkAccountBlock,
    resetProfile,
    setAccountBlocked,
    setReady,
  });

  const saveOnboarding = useOnboarding({
    session,
    checkAccountBlock,
    writeProfile,
  });
  const signOut = useCallback(() => endSession(forgetProfile), [forgetProfile]);

  const displayName = useMemo(
    () => displayNameOf(session, profile),
    [session, profile],
  );
  const avatarUrl = useMemo(() => avatarUrlOf(session), [session]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      profile,
      status,
      ready,
      profileError,
      needsOnboarding:
        Boolean(session) &&
        profileUserId === session?.user.id &&
        status !== "loading" &&
        !profile?.onboarding_completed,
      // A session whose row has not been read yet is neither finished nor incomplete: the
      // provider return lands before the profile write, and reading it as "done" closed
      // the steps and dropped the user into a menu that knew no account type.
      profileSettled:
        !session || (profileUserId === session.user.id && status !== "loading"),
      configured: Boolean(supabase),
      displayName,
      avatarUrl,
      oauthError,
      clearOAuthError,
      accountBlocked,
      clearAccountBlocked,
      signInWithPassword,
      signUpWithPassword,
      signInWithOAuth,
      resetPassword,
      resendConfirmation,
      signOut,
      saveOnboarding,
      previewActivity,
      retryProfile,
      refreshProfile,
      updateProfileFields,
    }),
    [
      session,
      profile,
      status,
      ready,
      profileError,
      profileUserId,
      displayName,
      avatarUrl,
      oauthError,
      clearOAuthError,
      accountBlocked,
      clearAccountBlocked,
      signInWithPassword,
      signUpWithPassword,
      signInWithOAuth,
      resetPassword,
      resendConfirmation,
      signOut,
      saveOnboarding,
      previewActivity,
      retryProfile,
      refreshProfile,
      updateProfileFields,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
