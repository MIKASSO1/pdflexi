import { EMAIL_RE, authErrorMessage } from "../authValidation";
import type { Screen } from "../modal/types";

type ResetOptions = {
  email: string;
  resetPassword: (email: string) => Promise<unknown>;
  setError: (message: string | null) => void;
  setNotice: (message: string | null) => void;
  setBusy: (busy: string | null) => void;
  setScreen: (screen: Screen) => void;
};

// The reset flow starts from the sign-in form and ends on the inbox screen.
export function useResetPasswordFlow(options: ResetOptions) {
  const { email, resetPassword, setError, setNotice, setBusy, setScreen } =
    options;

  const onForgot = async () => {
    setError(null);
    setNotice(null);
    if (!EMAIL_RE.test(email.trim())) {
      setNotice("Type your email above first, then press “Forgot password?”.");
      return;
    }
    setBusy("reset");
    try {
      await resetPassword(email.trim());
      setScreen("checkEmail");
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return { onForgot };
}
