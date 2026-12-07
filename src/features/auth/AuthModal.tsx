import { Component, useEffect, useRef, useState, type ErrorInfo, type ReactNode } from "react";
import { createPortal } from "react-dom";
import "../../styles/auth.css";
import { useAuth } from "./AuthProvider";
import { useModalA11y } from "./useModalA11y";
import AccountTypeStep from "./AccountTypeStep";
import PersonalPurposeStep from "./PersonalPurposeStep";
import CompanyComplianceStep, { ACTIVITY_MAX, ACTIVITY_MIN } from "./CompanyComplianceStep";
import { passwordStrength } from "./passwordStrength";
import AuthAside from "./AuthAside";
import { pickShowcase } from "../../data/authShowcase";
import { deviceFingerprint } from "../../lib/deviceFingerprint";

export type AuthMode = "login" | "signup";

type Props = {
  initialMode: AuthMode;
  onClose: () => void;
  /** Reopen the profile steps for a signed-in user (the Profile item in the header menu). */
  forceOnboarding?: boolean;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ONBOARDING_DRAFT_KEY = "pdflexi-onboarding-draft";

/** The answers saved before the provider round trip, read without side effects. */
function peekOnboardingDraft(): unknown {
  try {
    const raw = window.localStorage.getItem(ONBOARDING_DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function authErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  if (/invalid api key/i.test(raw)) {
    return "Sign-in is unavailable: the Supabase key in this build was rejected. Save a valid anon key in Vault and rebuild.";
  }
  if (/provider is not enabled|unsupported provider/i.test(raw)) {
    return "That sign-in provider is not enabled on this Supabase project yet. Turn it on under Authentication → Providers in Supabase, then try again.";
  }
  if (/invalid login credentials/i.test(raw)) return "That email and password do not match an account.";
  if (/email not confirmed/i.test(raw)) return "Confirm your email first — check the inbox we sent the link to.";
  if (/user already registered/i.test(raw)) return "An account already exists for that email. Sign in instead.";
  if (/password should be at least/i.test(raw)) return "Passwords need at least 6 characters.";
  if (/rate limit|too many/i.test(raw)) return "Too many attempts. Wait a minute and try again.";
  if (/unable to exchange external code|exchange external code/i.test(raw)) {
    return `Sign-in could not be completed (${raw}). Supabase swapped your Google code and Google refused it: in Supabase → Authentication → Providers → Google the Authorized redirect URI must be https://<your-project>.supabase.co/auth/v1/callback and the client secret must match. Then sign in again.`;
  }
  if (/code verifier|pkce|flow state/i.test(raw)) {
    return `Sign-in could not be completed (${raw}). The code verifier saved when the Google window opened is missing from this browser: retry here without clearing site data, and allow local storage for pdflexi.vercel.app.`;
  }
  if (/failed to fetch|network/i.test(raw)) return "Could not reach the server. Check your connection and try again.";
  return raw || "Something went wrong. Try again.";
}

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.6 9.2c0-.6-.1-1.2-.2-1.8H9v3.4h4.8a4.1 4.1 0 0 1-1.8 2.7v2.2h2.9c1.7-1.6 2.7-3.9 2.7-6.5Z" />
      <path fill="#34A853" d="M9 18c2.4 0 4.5-.8 6-2.2l-2.9-2.2c-.8.5-1.9.9-3.1.9a5.4 5.4 0 0 1-5.1-3.7H.9v2.3A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.9 10.8a5.4 5.4 0 0 1 0-3.5V5H.9a9 9 0 0 0 0 8l3-2.2Z" />
      <path fill="#EA4335" d="M9 3.6c1.3 0 2.5.5 3.4 1.3l2.6-2.6A9 9 0 0 0 .9 5l3 2.3A5.4 5.4 0 0 1 9 3.6Z" />
    </svg>
  );
}

function MicrosoftMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#F25022" d="M0 0h8.5v8.5H0z" />
      <path fill="#7FBA00" d="M9.5 0H18v8.5H9.5z" />
      <path fill="#00A4EF" d="M0 9.5h8.5V18H0z" />
      <path fill="#FFB900" d="M9.5 9.5H18V18H9.5z" />
    </svg>
  );
}

function GitHubMark() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 .5A11.5 11.5 0 0 0 8.4 22.9c.6.1.8-.2.8-.6v-2c-3.2.7-3.9-1.4-3.9-1.4-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.1.1 1.7 1.2 1.7 1.2 1 1.7 2.7 1.2 3.3.9.1-.7.4-1.2.7-1.5-2.6-.3-5.3-1.3-5.3-5.8 0-1.3.5-2.3 1.2-3.2-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.4 11.4 0 0 1 6 0C17.5 4.9 18.5 5.2 18.5 5.2c.6 1.7.2 2.9.1 3.2.8.9 1.2 1.9 1.2 3.2 0 4.5-2.7 5.5-5.3 5.8.4.4.8 1.1.8 2.2v3.3c0 .4.2.7.8.6A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  );
}

class SheetBoundary extends Component<{ onClose: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Auth sheet failed to render", error, info.componentStack);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="authOverlay" role="alertdialog" aria-label="Sign in">
        <div className="authSheet">
          <h2 className="authTitle">Something went wrong</h2>
          <p className="authSub">The sign-in sheet could not be shown. Close it and try again.</p>
          <button type="button" className="authPrimary" onClick={this.props.onClose}>
            Close
          </button>
        </div>
      </div>
    );
  }
}

type Screen = "providers" | "email" | "checkEmail";
type ObStage = "accountType" | "company" | "details" | "interests";

export const MISUSE_WARNING =
  "⚠️ PDFlexi must not be used for forgery, falsifying official documents, or any unlawful activity. " +
  "You are solely responsible for the files you upload and edit. Accounts found to be involved in such misuse will be permanently banned.";

function AuthModalInner({ initialMode, onClose, forceOnboarding = false }: Props) {
  const { configured, session, needsOnboarding, profileSettled, profile, oauthError, clearOAuthError, accountBlocked, clearAccountBlocked, signInWithPassword, signUpWithPassword, signInWithOAuth, resetPassword, resendConfirmation, saveOnboarding, previewActivity, status, profileError, retryProfile, signOut } = useAuth();
  const sheetRef = useRef<HTMLDivElement>(null);

  // Auth half
  const [screen, setScreen] = useState<Screen>("providers");
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; email?: string; password?: string }>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "email" | "google" | "azure" | "github" | "reset">(null);
  // Answers saved before the Google/GitHub/Microsoft round trip are written on return.
  // While that write runs the steps must not reappear: the sheet shows a finishing
  // screen instead, and it starts that way on the very first paint after the return.
  const [finishingOnboarding, setFinishingOnboarding] = useState(() => peekOnboardingDraft() !== null);
  // One service per opening, drawn once so it stays put while the sheet is open.
  const [showcase] = useState(() => pickShowcase());

  // Onboarding half (same sheet, later stages)
  // Profile edit prefills the steps from the saved profile instead of starting blank.
  const prefill = forceOnboarding ? profile : null;
  const [stage, setStage] = useState<ObStage>("accountType");
  const [accountType, setAccountType] = useState<"personal" | "enterprise" | null>(() =>
    prefill?.account_type === "enterprise" || prefill?.account_type === "personal" ? prefill.account_type : null,
  );
  const [workspaceName, setWorkspaceName] = useState(() => prefill?.workspace_name ?? "");
  const [companyName, setCompanyName] = useState(() => prefill?.workspace_name ?? "");
  const [purpose, setPurpose] = useState(() => prefill?.personal_purpose || "work");
  const [remember, setRemember] = useState(true);
  // Company verification (Step 2): one declared field of work. The server scans
  // it, so the form collects the words and nothing else.
  const [activity, setActivity] = useState("");
  const [activityError, setActivityError] = useState<string | null>(null);
  // A refusal is final for this sign-up: once the database rejects the field of work,
  // the box and Continue lock, so an accepted sentence typed over it proves nothing.
  const [activityLocked, setActivityLocked] = useState(false);
  const [warningOpen, setWarningOpen] = useState(true);
  const [interests, setInterests] = useState<string[]>(() => prefill?.interests ?? []);
  const [interestOther, setInterestOther] = useState(() => prefill?.interest_other ?? "");
  const [otherActive, setOtherActive] = useState(() => Boolean(prefill?.interest_other));
  const [obError, setObError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Where the account was created, so step 1 can go back to it.
  const [entryScreen, setEntryScreen] = useState<Screen>("providers");
  const [resendLeft, setResendLeft] = useState(0);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendNote, setResendNote] = useState<string | null>(null);
  // Answers given before the email is confirmed have no session to save into; they
  // ride in localStorage and are written the moment the confirmed session lands.
  const [draftOnboarding, setDraftOnboarding] = useState(false);
  // A provider chosen on the sign-up screen: the steps run first, and the round trip
  // starts only after they pass, so nothing is created with Google/GitHub/Microsoft
  // before the activity has been checked.
  const [pendingProvider, setPendingProvider] = useState<"google" | "azure" | "github" | null>(null);
  // A session that has not finished the steps cannot close the sheet: the account
  // exists at the provider, and these steps are the only way into the site.
  const onboardingLocked = Boolean(session) && needsOnboarding && !forceOnboarding;
  const closeIfAllowed = onboardingLocked ? () => {} : onClose;

  useModalA11y(sheetRef, closeIfAllowed);

  useEffect(() => {
    if (!session || !configured) return;
    if (!needsOnboarding) {
      // A draft left behind by an earlier attempt must never be written into a later
      // account. Only drop it once the profile is known to be complete: while the row is
      // still being read the finishing screen keeps its place, so no step screen flashes.
      if (status === "ready" && profile?.onboarding_completed) {
        try { window.localStorage.removeItem(ONBOARDING_DRAFT_KEY); } catch { /* storage blocked */ }
        setFinishingOnboarding(false);
      }
      return;
    }
    let raw: string | null = null;
    try { raw = window.localStorage.getItem(ONBOARDING_DRAFT_KEY); } catch { setFinishingOnboarding(false); return; }
    if (!raw) { setFinishingOnboarding(false); return; }
    setFinishingOnboarding(true);
    try {
      const draft = JSON.parse(raw) as Parameters<typeof saveOnboarding>[0];
      window.localStorage.removeItem(ONBOARDING_DRAFT_KEY);
      saveOnboarding(draft).catch((err) => {
        // A refused draft (for example a restricted sentence saved by an older build)
        // is dropped instead of being retried on every page load, and the reason is shown.
        try { window.localStorage.removeItem(ONBOARDING_DRAFT_KEY); } catch { /* storage blocked */ }
        setFinishingOnboarding(false);
        setObError(authErrorMessage(err));
      });
    } catch {
      window.localStorage.removeItem(ONBOARDING_DRAFT_KEY);
      setFinishingOnboarding(false);
    }
  }, [session, configured, needsOnboarding, saveOnboarding, status, profile?.onboarding_completed]);

  // A failed Google/Microsoft round trip comes back as ?error_description=...; show it once.
  useEffect(() => {
    if (!oauthError) return;
    // The providers screen is the only one that shows this message, so land there
    // before handing the text over.
    setScreen("providers");
    setBusy(null);
    setError(authErrorMessage(oauthError));
    clearOAuthError();
  }, [oauthError, clearOAuthError]);

  // A blocked address or device is signed out by the provider; say why, once, on the
  // providers screen — whatever button signed in.
  useEffect(() => {
    if (!accountBlocked) return;
    setScreen("providers");
    setBusy(null);
    setError(authErrorMessage(accountBlocked));
    clearAccountBlocked();
  }, [accountBlocked, clearAccountBlocked]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
    setFieldErrors({});
  };

  const beginOAuth = async (provider: "google" | "azure" | "github") => {
    setError(null);
    setNotice(null);
    setBusy(provider);
    try {
      await signInWithOAuth(provider);
      // The browser leaves for the provider; keep the spinner until it does.
    } catch (err) {
      setError(authErrorMessage(err));
      setBusy(null);
    }
  };

  const runOAuth = async (provider: "google" | "azure" | "github") => {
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

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    const next: { name?: string; email?: string; password?: string } = {};
    if (mode === "signup" && name.trim().length < 2) next.name = "Tell us your name (2 characters or more).";
    if (!EMAIL_RE.test(email.trim())) next.email = "Enter a valid email address.";
    if (mode === "signup" && password.length < 8) next.password = "Use at least 8 characters.";
    if (mode === "login" && password.length === 0) next.password = "Enter your password.";
    setFieldErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy("email");
    try {
      if (mode === "login") {
        await signInWithPassword(email.trim(), password);
        // The App-level effect closes the sheet once the session lands.
      } else {
        const { needsEmailConfirmation } = await signUpWithPassword(email.trim(), password, name.trim());
        // Show the steps straight away in both cases: with a session they save as they
        // go; without one (confirm email on) they hold the answers until the link
        // brings the session. Waiting on the App-level effect left the sheet blank
        // whenever the session did not arrive.
        setDraftOnboarding(true);
        setStage("accountType");
        setEntryScreen("email");
        if (needsEmailConfirmation) setNotice("We emailed you a confirmation link — finish the steps below in the meantime.");
      }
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
        setNotice("The email service is taking a short break. The steps below are open — your answers are kept and saved the moment the account is confirmed.");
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

  const stageIndex =
    stage === "accountType" ? 1 : stage === "company" || stage === "details" ? 2 : 3;
  // The email path runs three steps (type → about → inbox); a provider sign-up runs
  // the first two and then leaves for the consent screen.
  const totalSteps = pendingProvider ? 2 : 3;

  const activityLength = activity.trim().length;
  const activityValid = activityLength >= ACTIVITY_MIN && activityLength <= ACTIVITY_MAX;
  const passwordMeter = password.length > 0 ? passwordStrength(password) : null;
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
      setActivityError(`Keep your field of work within ${ACTIVITY_MAX} characters.`);
      return;
    }
    setActivityError(null);
    setObError(null);
    // Before the email is confirmed there is no session, so the write-side RPC cannot
    // run yet. Ask the database to scan the sentence now; the email step is only
    // reached for an accepted answer. The preflight writes nothing.
    if (!session) {
      setSaving(true);
      try {
        const answer = await previewActivity(activity.trim(), email.trim() || null, await deviceFingerprint());
        if (answer.decision === "rejected") {
          setActivityLocked(true);
          setObError(answer.message || "We cannot create an account with this information at this time.");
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
      try { window.localStorage.setItem(ONBOARDING_DRAFT_KEY, JSON.stringify(answers)); } catch { /* storage blocked */ }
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
      if (/not supported on our platform/i.test(message)) setActivityLocked(true);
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
      try { window.localStorage.setItem(ONBOARDING_DRAFT_KEY, JSON.stringify(answers)); } catch { /* storage blocked */ }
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

  useEffect(() => {
    if (resendLeft <= 0) return;
    const timer = window.setTimeout(() => setResendLeft((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendLeft]);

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

  const mailAppHref = (() => {
    const domain = email.trim().split("@")[1]?.toLowerCase() ?? "";
    if (domain === "gmail.com" || domain === "googlemail.com") return "https://mail.google.com/";
    if (/outlook\.|hotmail\.|live\.|msn\./.test(domain)) return "https://outlook.live.com/mail/0/";
    if (/yahoo\./.test(domain)) return "https://mail.yahoo.com/";
    if (/icloud\.|me\.com$|mac\.com$/.test(domain)) return "https://www.icloud.com/mail";
    if (/proton\./.test(domain)) return "https://mail.proton.me/";
    return `mailto:${email.trim()}`;
  })();

  // A profile that could not be read is not an unfinished sign-up. Say so and give the
  // two ways out: read it again, or drop the session that cannot be opened.
  if (session && needsOnboarding && status === "error" && profileError) {
    return createPortal(
      <div
        className="authOverlay"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div className="authSheet authSheet--dense" role="dialog" aria-modal="true" aria-labelledby="auth-title" ref={sheetRef}>
          <button type="button" className="authClose" onClick={onClose} aria-label="Close sign in">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
          <h2 className="authTitle authTitle--center" id="auth-title">We could not open your account</h2>
          <p className="authSub authSub--center">{profileError}</p>
          <button type="button" className="authPrimary" onClick={() => void retryProfile()}>Try again</button>
          <button
            type="button"
            className="authBackLink"
            onClick={async () => {
              await signOut();
              onClose();
            }}
          >
            Sign out
          </button>
        </div>
      </div>,
      document.body,
    );
  }

  // A session just landed and its profile has not been read yet: show neither the steps
  // (they may already be done) nor the sign-in form (nothing to type). One short wait
  // removes the flash of both before the real screen appears. It also covers the return
  // from a provider, where the answers are waiting and the session is still being read.
  // While the stored session is still being read, the sheet never shows the sign-in or
  // sign-up form: the person may already be signed in, and a form that vanishes half a
  // second later is exactly the flicker this wait screen removes.
  const waitingForSession = status === "loading";
  if ((session && !profileSettled) || waitingForSession) {
    return createPortal(
      <div className="authOverlay">
        <div className="authSheet authSheet--dense" role="dialog" aria-modal="true" aria-labelledby="auth-title" aria-busy="true" ref={sheetRef}>
          <div className="authLogo">
            <img className="authLogoImg" src="/favicon.svg" alt="PDFlexi" width={44} height={44} />
          </div>
          <span className="authSpinner" aria-hidden="true" />
          <h2 className="authTitle authTitle--center" id="auth-title">
            Signing you in
          </h2>
          <p className="authSub authSub--center">Opening your account. This takes a moment.</p>
        </div>
      </div>,
      document.body,
    );
  }

  // The answers saved before the provider round trip are being written now: show a
  // short finishing screen, never the steps the user already answered.
  if (finishingOnboarding && session && needsOnboarding) {
    return createPortal(
      <div
        className="authOverlay"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeIfAllowed();
        }}
      >
        <div className="authSheet authSheet--dense" role="dialog" aria-modal="true" aria-labelledby="auth-title" aria-busy="true" ref={sheetRef}>
          <div className="authLogo">
            <img className="authLogoImg" src="/favicon.svg" alt="PDFlexi" width={44} height={44} />
          </div>
          <span className="authSpinner" aria-hidden="true" />
          <h2 className="authTitle authTitle--center" id="auth-title">
            Finishing your account
          </h2>
          <p className="authSub authSub--center">Saving the details you chose. This takes a moment.</p>
        </div>
      </div>,
      document.body,
    );
  }

  // The same sheet continues into onboarding once the session exists, and it is the
  // profile editor when reopened from the account menu.
  if (draftOnboarding || (session && (needsOnboarding || forceOnboarding))) {
    return createPortal(
      <div
        className="authOverlay"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeIfAllowed();
        }}
      >
        <div className="authSheet authSheet--wide authSheet--dense" role="dialog" aria-modal="true" aria-labelledby="auth-title" ref={sheetRef}>
          {!onboardingLocked && (
            <button type="button" className="authClose" onClick={closeIfAllowed} aria-label="Close sign in">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          )}

          <div className="authSheetTop">
            {stage === "accountType" && (
              <button type="button" className="authBackBtn" onClick={backToStart} aria-label="Back to the start">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M19 12H5M11 6l-6 6 6 6" />
                </svg>
              </button>
            )}
            <span className="authStepLabel">Step {stageIndex} of {totalSteps}</span>
          </div>
          <div className="authStepBar" aria-hidden="true">
            {Array.from({ length: totalSteps }, (_, index) => index + 1).map((n) => (
              <span key={n} className={n <= stageIndex ? "authStepBarSeg is-done" : "authStepBarSeg"} />
            ))}
          </div>
          {stage === "accountType" && (
            <>
              <h2 className="authTitle authTitle--center" id="auth-title">How will you use PDFlexi?</h2>
              <p className="authSub authSub--center">You can invite people anytime.</p>
              <AccountTypeStep value={accountType} onChange={setAccountType} workspaceName={workspaceName} onWorkspaceName={setWorkspaceName} />
              <button
                type="button"
                className="authPrimary"
                disabled={!accountType}
                onClick={() => setStage(accountType === "enterprise" ? "company" : "details")}
                style={{ marginTop: 18 }}
              >
                Continue
              </button>
            </>
          )}

          {stage === "company" && (
            <>
              <h2 className="authTitle authTitle--center" id="auth-title">About your company</h2>
              <p className="authSub authSub--center">Tell us what the company does. This is checked before approval.</p>
              <CompanyComplianceStep
                companyName={companyName}
                onCompanyName={setCompanyName}
                activity={activity}
                onActivity={(value) => {
                  setActivity(value);
                  if (activityError) setActivityError(null);
                }}
                activityError={activityError}
                locked={activityLocked}
                work={interests}
                onToggleWork={(item) =>
                  setInterests((prev) => (prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]))
                }
                workOther={interestOther}
                onWorkOther={setInterestOther}
                workOtherActive={otherActive}
                onWorkOtherActive={(value) => {
                  setOtherActive(value);
                  if (!value) setInterestOther("");
                }}
              />
              {obError && (
                <p className="authError" role="alert">
                  {obError}
                </p>
              )}
              <div className="authActions">
                <button type="button" className="authGhost" onClick={() => setStage("accountType")}>
                  Back
                </button>
                <button
                  type="button"
                  className="authPrimary"
                  onClick={() => void saveCompany()}
                  disabled={saving || activityLocked || !companyComplete}
                >
                  {saving ? "Checking…" : "Continue"}
                </button>
              </div>
            </>
          )}

          {stage === "details" && (
            <>
              <h2 className="authTitle" id="auth-title">What brings you here?</h2>
              <p className="authSub">We tailor Lexi's help to your goal.</p>
              <PersonalPurposeStep purpose={purpose} onChange={setPurpose} remember={remember} onRemember={setRemember} />
              {obError && (
                <p className="authError" role="alert">
                  {obError}
                </p>
              )}
              <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
                <button type="button" className="authGhost" onClick={() => setStage("accountType")}>
                  Back
                </button>
                <button type="button" className="authPrimary" onClick={saveDetails} disabled={saving}>
                  Continue
                </button>
              </div>
            </>
          )}

          {accountType !== "enterprise" && (
            <p className="authTerms">You can update these answers anytime from your workspace.</p>
          )}
          {/* The gate cannot be dismissed, but a session that cannot finish must be
              droppable — otherwise a broken profile blocks the site for good. */}
          {onboardingLocked && (
            <button
              type="button"
              className="authBackLink"
              onClick={async () => {
                await signOut();
                onClose();
              }}
            >
              Sign out
            </button>
          )}
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      className="authOverlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={
          screen === "checkEmail"
            ? "authSheet authSheet--dense"
            : screen === "providers"
              ? "authSheet authSheet--split"
              : "authSheet authSheet--dense authSheet--split"
        }
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-title"
        aria-describedby="auth-sub"
        ref={sheetRef}
      >
        <button type="button" className="authClose" onClick={onClose} aria-label="Close sign in">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>

        {screen !== "checkEmail" && <AuthAside item={showcase} />}

        {screen === "checkEmail" ? (
          <>
            <div className="authLogo">
              <span className="authMark authMark--lg" aria-hidden="true">P</span>
            </div>
            <h2 className="authTitle authTitle--center" id="auth-title">Check your email</h2>
            <p className="authSub authSub--center" id="auth-sub">
              We sent a link to {email.trim()}. Open it{mode === "signup" ? " to activate your account" : " to reset your password"} — this sheet continues where you left off.
            </p>
            <a className="authPrimary authPrimary--link" href={mailAppHref} target="_blank" rel="noreferrer">
              Open email app
            </a>
            {mode === "signup" && (
              <div className="authStack">
                <button
                  type="button"
                  className="authGhost"
                  onClick={resendEmail}
                  disabled={resendLeft > 0 || resendBusy || !email.trim()}
                >
                  {resendBusy ? "Sending…" : resendLeft > 0 ? `Resend email in ${resendLeft}s` : "Resend email"}
                </button>
              </div>
            )}
            {resendNote && (
              <p className="authNotice" role="status">
                {resendNote}
              </p>
            )}
            <p className="authTerms">You can update these answers anytime from your workspace.</p>
            <button type="button" className="authBackLink" onClick={backFromCheckEmail}>
              Back
            </button>
          </>
        ) : screen === "providers" ? (
          <>
            <div className="authLogo">
              <img className="authLogoImg" src="/favicon.svg" alt="PDFlexi" width={44} height={44} />
            </div>
            <h2 className="authTitle authTitle--hero" id="auth-title">
              {mode === "signup" ? (
                <>
                  Create your
                  <br />
                  <span className="authTitleAccent">PDFlexi account</span>
                </>
              ) : (
                <>
                  Welcome back
                  <br />
                  <span className="authTitleAccent">to PDFlexi</span>
                </>
              )}
            </h2>
            <p className="authSub authSub--center" id="auth-sub">
              {mode === "signup" ? "One account for every PDF tool, Lexi included." : "Sign in to open your workspace."}
            </p>

            {!configured && (
              <p className="authNotice" role="status">
                Sign-in is not configured in this build. Add the Supabase anon key to the Vault and rebuild.
              </p>
            )}

            <div className="authProviders">
              <button type="button" className="authProvider authProvider--google" onClick={() => runOAuth("google")} disabled={busy !== null || !configured}>
                <GoogleMark /> {busy === "google" ? "Opening…" : "Continue with Google"}
              </button>
            </div>
            <div className="authProviders authProviders--row">
              <button type="button" className="authProvider authProvider--compact" onClick={() => runOAuth("github")} disabled={busy !== null || !configured}>
                <GitHubMark /> {busy === "github" ? "Opening…" : "GitHub"}
              </button>
              <button type="button" className="authProvider authProvider--compact" onClick={() => runOAuth("azure")} disabled={busy !== null || !configured}>
                <MicrosoftMark /> {busy === "azure" ? "Opening…" : "Microsoft"}
              </button>
            </div>

            {error && (
              <p className="authError" role="alert">
                {error}
              </p>
            )}

            <div className="authDivider">OR</div>

            <button type="button" className="authProvider authProvider--email" onClick={() => setScreen("email")} disabled={busy !== null}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path d="m3 7 9 6 9-6" />
              </svg>
              Continue with an email code
            </button>

            <p className="authSwitch">
              {mode === "signup" ? "Already have an account?" : "New to PDFlexi?"}{" "}
              <button type="button" className="authSwitchBtn" onClick={() => switchMode(mode === "signup" ? "login" : "signup")}>
                {mode === "signup" ? "Sign in" : "Create an account"}
              </button>
            </p>
            <p className="authTerms">By continuing, you agree to our Terms of Service and Privacy Policy.</p>
          </>
        ) : (
          <>
            <div className="authLogo">
              <span className="authMark authMark--lg" aria-hidden="true">P</span>
            </div>
            <h2 className="authTitle authTitle--center" id="auth-title">
              {mode === "signup" ? "Create your account" : "Welcome back"}
            </h2>
            <p className="authSub authSub--center" id="auth-sub">
              {mode === "signup" ? "One account for every PDF tool, Lexi included." : "Sign in to open your workspace."}
            </p>

            {mode === "signup" && warningOpen && (
              <div className="authWarning" role="note">
                <span className="authWarningText">{MISUSE_WARNING}</span>
                <button
                  type="button"
                  className="authWarningClose"
                  onClick={() => setWarningOpen(false)}
                  aria-label="Dismiss warning"
                >
                  <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
                    <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" />
                  </svg>
                </button>
              </div>
            )}

            <form onSubmit={onSubmit} noValidate>
              {mode === "signup" && (
                <label className="authField">
                  <span className="authLabel">Full name</span>
                  <input
                    className="authInput"
                    type="text"
                    name="name"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Sara Mansour"
                    aria-invalid={Boolean(fieldErrors.name)}
                    aria-describedby={fieldErrors.name ? "auth-name-error" : undefined}
                  />
                  {fieldErrors.name && (
                    <span className="authFieldError" id="auth-name-error" role="alert">
                      {fieldErrors.name}
                    </span>
                  )}
                </label>
              )}

              <label className="authField">
                <span className="authLabel">Email</span>
                <input
                  className="authInput"
                  type="email"
                  name="email"
                  autoComplete="email"
                  inputMode="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  data-autofocus
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? "auth-email-error" : undefined}
                />
                {fieldErrors.email && (
                  <span className="authFieldError" id="auth-email-error" role="alert">
                    {fieldErrors.email}
                  </span>
                )}
              </label>

              <label className="authField">
                <span className="authLabel">Password</span>
                <span className="authPasswordWrap">
                  <input
                    className="authInput"
                    type={showPassword ? "text" : "password"}
                    name="password"
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                    aria-invalid={Boolean(fieldErrors.password)}
                    aria-describedby={fieldErrors.password ? "auth-password-error" : undefined}
                  />
                  <button
                    type="button"
                    className="authShow"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? "HIDE" : "SHOW"}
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
                {fieldErrors.password && (
                  <span className="authFieldError" id="auth-password-error" role="alert">
                    {fieldErrors.password}
                  </span>
                )}
              </label>

              {mode === "login" && (
                <div className="authForgotRow">
                  <button type="button" className="authForgot" onClick={onForgot} disabled={busy !== null}>
                    {busy === "reset" ? "Sending…" : "Forgot password?"}
                  </button>
                </div>
              )}

              {error && (
                <p className="authError" role="alert">
                  {error}
                </p>
              )}
              {notice && (
                <p className="authNotice" role="status">
                  {notice}
                </p>
              )}

              <button type="submit" className="authPrimary" disabled={busy !== null || !configured}>
                {busy === "email" ? "Working…" : mode === "signup" ? "Create account" : "Sign in"}
              </button>
            </form>

            <p className="authSwitch">
              {mode === "signup" ? "Already have an account?" : "New to PDFlexi?"}{" "}
              <button type="button" className="authSwitchBtn" onClick={() => switchMode(mode === "signup" ? "login" : "signup")}>
                {mode === "signup" ? "Sign in" : "Create an account"}
              </button>
            </p>
            <p className="authTerms">By continuing you agree to our Terms and Privacy Policy.</p>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

export default function AuthModal(props: Props) {
  return (
    <SheetBoundary onClose={props.onClose}>
      <AuthModalInner {...props} />
    </SheetBoundary>
  );
}
