import { authErrorMessage, validateAuthFields } from "../authValidation";
import type { AuthFieldErrors, AuthMode } from "../authValidation";
import type { ObStage, Screen } from "../modal/types";

type SignInOptions = {
  mode: AuthMode;
  name: string;
  email: string;
  password: string;
  signInWithPassword: (email: string, password: string) => Promise<unknown>;
  setError: (message: string | null) => void;
  setNotice: (message: string | null) => void;
  setFieldErrors: (errors: AuthFieldErrors) => void;
  setBusy: (busy: string | null) => void;
  setDraftOnboarding: (value: boolean) => void;
  setStage: (stage: ObStage) => void;
  setEntryScreen: (screen: Screen) => void;
};

// The sign-in branch of the email form. The rate-limit branch is the same one the
// single form ran in login mode: it offers the steps rather than a retry.
export function useSignInFlow(options: SignInOptions) {
  const submitSignIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const {
      mode,
      name,
      email,
      password,
      signInWithPassword,
      setError,
      setNotice,
      setFieldErrors,
      setBusy,
      setDraftOnboarding,
      setStage,
      setEntryScreen,
    } = options;

    setError(null);
    setNotice(null);

    const next = validateAuthFields({ mode, name, email, password });
    setFieldErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy("email");
    try {
      await signInWithPassword(email.trim(), password);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err ?? "");
      if (/rate limit|too many/i.test(raw)) {
        setNotice(
          "The email service is taking a short break. The steps below are open — your answers are kept and saved the moment the account is confirmed.",
        );
        setStage("accountType");
        setEntryScreen("email");
        setDraftOnboarding(true);
      } else {
        setError(authErrorMessage(err));
      }
    } finally {
      setBusy(null);
    }
  };

  return { submitSignIn };
}
