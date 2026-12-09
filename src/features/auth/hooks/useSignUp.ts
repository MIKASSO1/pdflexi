import { useEffect, useState } from "react";
import { ACTIVITY_MAX, ACTIVITY_MIN } from "../CompanyComplianceStep";
import { deviceFingerprint } from "../../../lib/deviceFingerprint";
import {
  authErrorMessage,
  validateAuthFields,
  type AuthFieldErrors,
  type AuthMode,
} from "../authValidation";
import type { ObStage, OAuthProvider, Screen } from "../modal/types";
import type { useAuth } from "../AuthProvider";

type Auth = ReturnType<typeof useAuth>;

const REJECTED_SIGNUP_MESSAGE =
  "We cannot create an account with this information at this time.";

type SignUpOptions = {
  auth: Auth;
  mode: AuthMode;
  name: string;
  email: string;
  password: string;
  forceOnboarding: boolean;
  onClose: () => void;
  beginOAuth: (provider: OAuthProvider) => Promise<void>;
  setError: (message: string | null) => void;
  setNotice: (message: string | null) => void;
  setFieldErrors: (errors: AuthFieldErrors) => void;
  setBusy: (busy: string | null) => void;
  setScreen: (screen: Screen) => void;
  setFinishingOnboarding: (value: boolean) => void;
};

// The sign-up flow: the email branch, the answers collected after it, the preflight
// that scans the field of work, and the draft that survives an email confirmation.
export function useSignUpFlow(options: SignUpOptions) {
  const {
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
    setBusy,
    setScreen,
    setFinishingOnboarding,
  } = options;
  const {
    session,
    configured,
    needsOnboarding,
    profile,
    status,
    saveOnboarding,
    previewActivity,
    signUpWithPassword,
    signInWithPassword,
    resendConfirmation,
  } = auth;

  const prefill = forceOnboarding ? profile : null;
  // Answers given before the email is confirmed have no session to save into; they
  // ride in localStorage and are written the moment the confirmed session lands.
  const [draftOnboarding, setDraftOnboarding] = useState(false);
  // Where the account was created, so step 1 can go back to it.
  const [entryScreen, setEntryScreen] = useState<Screen>("providers");
  const [stage, setStage] = useState<ObStage>("accountType");
  const [accountType, setAccountType] = useState<
    "personal" | "enterprise" | null
  >(() =>
    prefill?.account_type === "enterprise" ||
    prefill?.account_type === "personal"
      ? prefill.account_type
      : null,
  );
  const [workspaceName, setWorkspaceName] = useState(
    () => prefill?.workspace_name ?? "",
  );
  const [companyName, setCompanyName] = useState(
    () => prefill?.workspace_name ?? "",
  );
  const [purpose, setPurpose] = useState(
    () => prefill?.personal_purpose || "work",
  );
  const [remember, setRemember] = useState(true);
  // Company verification (Step 2): one declared field of work. The server scans
  // it, so the form collects the words and nothing else.
  const [activity, setActivity] = useState("");
  const [activityError, setActivityError] = useState<string | null>(null);
  // A refusal is final for this sign-up: once the database rejects the field of
  // work, the sentence cannot be edited into an accepted one, so the box locks.
  const [activityLocked, setActivityLocked] = useState(false);
  const [warningOpen, setWarningOpen] = useState(true);
  const [interests, setInterests] = useState<string[]>(
    () => prefill?.interests ?? [],
  );
  const [interestOther, setInterestOther] = useState(
    () => prefill?.interest_other ?? "",
  );
  const [otherActive, setOtherActive] = useState(() =>
    Boolean(prefill?.interest_other),
  );
  // A provider chosen on the sign-up screen: the steps run first, and the round trip
  // starts only after they pass, so nothing is created with Google/GitHub/Microsoft
  // before the activity has been checked.
  const [pendingProvider, setPendingProvider] = useState<OAuthProvider | null>(
    null,
  );
  const [obError, setObError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resendLeft, setResendLeft] = useState(0);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendNote, setResendNote] = useState<string | null>(null);

  useEffect(() => {
    if (!session || !configured) return;
    if (!needsOnboarding) {
      // A draft left behind by an earlier attempt must never be written into a later
      // account: drop it as soon as the profile is complete.
      try {
        window.localStorage.removeItem(ONBOARDING_DRAFT_KEY);
      } catch {
        /* storage blocked */
      }
      setFinishingOnboarding(false);
      return;
    }
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(ONBOARDING_DRAFT_KEY);
    } catch {
      raw = null;
    }
    if (!raw) {
      setFinishingOnboarding(false);
      return;
    }
    setFinishingOnboarding(true);
    try {
      const draft = JSON.parse(raw) as Parameters<typeof saveOnboarding>[0];
      window.localStorage.removeItem(ONBOARDING_DRAFT_KEY);
      saveOnboarding(draft).catch((err) => {
        setFinishingOnboarding(false);
        setObError(authErrorMessage(err));
      });
    } catch {
      setFinishingOnboarding(false);
    }
  }, [
    session,
    configured,
    needsOnboarding,
    saveOnboarding,
    status,
    profile?.onboarding_completed,
  ]);

  useEffect(() => {
    if (resendLeft <= 0) return;
    const timer = window.setTimeout(
      () => setResendLeft((value) => value - 1),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [resendLeft]);

  // A session that has not finished the steps cannot close the sheet: the account
  // exists at the provider, and these steps are the only way into the site.
  const onboardingLocked =
    Boolean(session) && needsOnboarding && !forceOnboarding;
  const stageIndex =
    stage === "accountType"
      ? 1
      : stage === "company" || stage === "details"
        ? 2
        : 3;
  // The email path runs three steps (type → about → inbox); a provider sign-up runs
  // the first two and then leaves for the consent screen.
  const totalSteps = pendingProvider ? 2 : 3;

  const activityLength = activity.trim().length;
  const activityValid =
    activityLength >= ACTIVITY_MIN && activityLength <= ACTIVITY_MAX;
  const companyComplete = companyName.trim().length >= 2 && activityValid;

  const saveCompany = async () => {
    if (activityLocked) return;
    if (companyName.trim().length < 2) {
      setObError("Tell us the company name.");
      return;
    }
    if (otherActive && interestOther.trim().length < 2) {
      setObError("Write your field, or tap Other again to hide the box.");
      return;
    }
    if (activityLength < ACTIVITY_MIN) {
      setActivityError("Write your field of work.");
      return;
    }
    if (activityLength > ACTIVITY_MAX) {
      setActivityError(
        `Keep your field of work within ${ACTIVITY_MAX} characters.`,
      );
      return;
    }
    setActivityError(null);
    setObError(null);
    // Before the email is confirmed there is no session, so the write-side RPC cannot
    // run yet. Ask the database to scan the sentence now; the email step is only
    // reached for an accepted answer. The preflight writes nothing.
    // prettier-ignore because tests/device-fingerprint.test.mjs asserts this line as single-line source text
    if (!session) {
      setSaving(true);
      try {
        // prettier-ignore
        const answer = await previewActivity(activity.trim(), email.trim() || null, await deviceFingerprint());
        if (answer.decision === "rejected") {
          setActivityLocked(true);
          setObError(answer.message || REJECTED_SIGNUP_MESSAGE);
          return;
        }
        if (answer.decision === "invalid") {
          setActivityError(answer.message || "Write your field of work.");
          return;
        }
      } catch (err) {
        // Fail closed: if the classifier cannot answer, the signup does not advance.
        setObError(authErrorMessage(err));
        return;
      } finally {
        setSaving(false);
      }
    }
    const answers = {
      accountType: "enterprise" as const,
      workspaceName: workspaceName.trim() || undefined,
      companyName: companyName.trim(),
      purpose: undefined,
      industry: undefined,
      remember,
      interests,
      interestOther: otherActive ? interestOther : undefined,
      company: {
        company_name: companyName.trim(),
        activity: activity.trim(),
      },
    };
    if (!session) {
      try {
        window.localStorage.setItem(
          ONBOARDING_DRAFT_KEY,
          JSON.stringify(answers),
        );
      } catch {
        /* storage blocked */
      }
      setDraftOnboarding(false);
      setStage("accountType");
      if (pendingProvider) {
        // The checked answers ride in storage; the session the provider returns with
        // writes them in one go, so the steps are not asked again.
        const provider = pendingProvider;
        setPendingProvider(null);
        await beginOAuth(provider);
        return;
      }
      setScreen("checkEmail");
      return;
    }
    setSaving(true);
    try {
      await saveOnboarding(answers);
      if (forceOnboarding) onClose();
    } catch (err) {
      const message = authErrorMessage(err);
      if (/not supported on our platform/i.test(message))
        setActivityLocked(true);
      setObError(message);
    } finally {
      setSaving(false);
    }
  };

  const saveDetails = async () => {
    setObError(null);
    const answers = {
      accountType: accountType ?? "personal",
      workspaceName: workspaceName.trim() || undefined,
      companyName: undefined,
      purpose,
      industry: undefined,
      remember,
      interests: [],
      interestOther: undefined,
    };
    if (!session) {
      // Draft mode: keep the answers, then either wait for the confirmation link or
      // start the provider round trip when a provider was chosen.
      try {
        window.localStorage.setItem(
          ONBOARDING_DRAFT_KEY,
          JSON.stringify(answers),
        );
      } catch {
        /* storage blocked */
      }
      setDraftOnboarding(false);
      setStage("accountType");
      if (pendingProvider) {
        const provider = pendingProvider;
        setPendingProvider(null);
        await beginOAuth(provider);
        return;
      }
      setScreen("checkEmail");
      return;
    }
    setSaving(true);
    try {
      await saveOnboarding(answers);
      // App closes the sheet and opens the workspace once onboarding_completed lands.
      if (forceOnboarding) onClose();
    } catch (err) {
      setObError(authErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  // Step 1 goes back to where the account was created, so the flow can start over.
  const backToStart = () => {
    setObError(null);
    if (onboardingLocked) return;
    if (draftOnboarding) {
      setDraftOnboarding(false);
      setPendingProvider(null);
      setStage("accountType");
      setScreen(entryScreen);
      return;
    }
    onClose();
  };

  // "Back" on the inbox screen returns one step, never to the sign-in form.
  const backFromCheckEmail = () => {
    setResendNote(null);
    if (mode === "signup") {
      setStage(accountType === "enterprise" ? "company" : "details");
      setDraftOnboarding(true);
      return;
    }
    setScreen("email");
  };

  const resendEmail = async () => {
    if (resendLeft > 0 || resendBusy || !email.trim()) return;
    setResendBusy(true);
    setResendNote(null);
    try {
      await resendConfirmation(email.trim());
      setResendLeft(60);
      setResendNote("Sent again. It can take a minute to arrive.");
    } catch (err) {
      setResendNote(authErrorMessage(err));
    } finally {
      setResendBusy(false);
    }
  };

  const runOAuth = async (provider: OAuthProvider) => {
    // Signing up collects the same two answers first; the provider consent screen
    // opens only for an accepted activity. Signing in to an existing account is
    // unchanged and goes straight to the provider.
    if (mode === "signup" && !session) {
      setPendingProvider(provider);
      setError(null);
      setNotice(null);
      setObError(null);
      setActivityError(null);
      setDraftOnboarding(true);
      setStage("accountType");
      return;
    }
    await beginOAuth(provider);
  };

  const submitSignUp = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const next = validateAuthFields({ mode, name, email, password });
    setFieldErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy("email");
    try {
      const { needsEmailConfirmation } = await signUpWithPassword(
        email.trim(),
        password,
        name.trim(),
      );
      // Show the steps straight away in both cases: with a session they save as they
      // go; without one (confirm email on) they hold the answers until the link
      // brings the session. Waiting on the App-level effect left the sheet blank
      // whenever the session did not arrive.
      setDraftOnboarding(true);
      setStage("accountType");
      setEntryScreen("email");
      if (needsEmailConfirmation)
        setNotice(
          "We emailed you a confirmation link — finish the steps below in the meantime.",
        );
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err ?? "");
      // Supabase stops sending confirmation mail after a few tries per hour. That is
      // not something the person typed wrong, so it is a calm note: the form stays
      // filled in and Create account can be pressed again right away.
      if (/rate limit|too many/i.test(raw)) {
        if (mode === "signup") {
          // A retried signup for an email that already made it in still has to work:
          // try the password the person just typed before asking them to do anything.
          try {
            await signInWithPassword(email.trim(), password);
            return;
          } catch {
            /* fall through to the note */
          }
        }
        setNotice(
          "The email service is taking a short break. The steps below are open — your answers are kept and saved the moment the account is confirmed.",
        );
        setStage("accountType");
        setEntryScreen("email");
        setDraftOnboarding(true);
      } else if (mode === "signup" && /user already registered/i.test(raw)) {
        try {
          await signInWithPassword(email.trim(), password);
        } catch {
          setError(authErrorMessage(err));
        }
      } else {
        setError(authErrorMessage(err));
      }
    } finally {
      setBusy(null);
    }
  };

  return {
    draftOnboarding,
    setDraftOnboarding,
    entryScreen,
    setEntryScreen,
    stage,
    setStage,
    accountType,
    setAccountType,
    workspaceName,
    setWorkspaceName,
    companyName,
    setCompanyName,
    purpose,
    setPurpose,
    remember,
    setRemember,
    activity,
    setActivity,
    activityError,
    setActivityError,
    activityLocked,
    setActivityLocked,
    warningOpen,
    setWarningOpen,
    interests,
    setInterests,
    interestOther,
    setInterestOther,
    otherActive,
    setOtherActive,
    pendingProvider,
    setPendingProvider,
    obError,
    setObError,
    saving,
    resendLeft,
    resendBusy,
    resendNote,
    setResendNote,
    onboardingLocked,
    stageIndex,
    totalSteps,
    activityLength,
    activityValid,
    companyComplete,
    saveCompany,
    saveDetails,
    backToStart,
    backFromCheckEmail,
    resendEmail,
    submitSignUp,
    runOAuth,
  };
}

const ONBOARDING_DRAFT_KEY = "pdflexi-onboarding-draft";

/** The answers saved before the provider round trip, read without side effects. */
function peekOnboardingDraft() {
  try {
    const raw =
      typeof window === "undefined"
        ? null
        : window.localStorage.getItem(ONBOARDING_DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export { ONBOARDING_DRAFT_KEY, peekOnboardingDraft };
