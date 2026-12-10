import { useEffect, useState } from "react";
import { hasAuthCallback } from "./AuthProvider";
import type { AuthContextValue } from "./authTypes";
import { loadGuestFile } from "../../lib/guestSession";
import { createRouter } from "../../app/router";
import type { ViewName } from "../../app/router";
import type { FileIntakeState } from "../../lib/fileIntake";

export type AuthView = "login" | "signup" | null;

// The account pages are the only views that need a session; the workspace runs for
// guests too (free tools in a guest session), so it is not in this set.
const ACCOUNT_VIEWS: ReadonlySet<ViewName> = new Set<ViewName>([
  "profile",
  "account-settings",
  "billing",
  "notifications",
  "recent-files",
  "company-settings",
  "workspace-settings",
  "team-members",
  "developer-api",
]);

type AuthFlowParams = {
  auth: AuthContextValue;
  router: ReturnType<typeof createRouter>;
  view: ViewName;
  file: FileIntakeState;
  setActiveTool: (tool: string | null) => void;
};

// Every effect that reacts to the session: the account gate, provider returns,
// the sheet's open/close rules, the sign-in hand-off and the splash lift.
export function useAuthFlow({
  auth,
  router,
  view,
  file,
  setActiveTool,
}: AuthFlowParams) {
  const {
    session,
    status: authStatus,
    ready: authReady,
    needsOnboarding,
    profileSettled,
    oauthError,
    accountBlocked,
  } = auth;
  const {
    pendingFileRef,
    pendingIntentRef,
    setPendingFile,
    setFileName,
    setPendingMsg,
  } = file;
  const [authView, setAuthView] = useState<AuthView>(null);
  const [profileEdit, setProfileEdit] = useState(false);

  // AUTH GUARD: account pages need a session; the workspace does not, because the 25
  // free tools run in a guest session (PRO tools, saving and history ask for sign-in).
  useEffect(() => {
    if (!ACCOUNT_VIEWS.has(view)) return;
    if (authStatus === "loading") return;
    if (session && !needsOnboarding) return;
    if (!session) router.navigate("homepage", { replace: true });
    setAuthView("login");
  }, [view, session, needsOnboarding, authStatus, router]);

  // OAUTH FAILURE: a provider that refuses the sign-in reports it in the callback URL.
  // Without this the sheet never opens and the error is invisible; open it with the message.
  // A blocked address is signed out the same way, from whichever provider let it in.
  useEffect(() => {
    if (oauthError || accountBlocked)
      setAuthView((current) => current ?? "login");
  }, [oauthError, accountBlocked]);

  // OAUTH RETURN: open the sheet as soon as a ?code= arrives, not after the exchange
  // resolves, so the return from Google is never a blank page while the network runs.
  const [callbackReturn] = useState(() => hasAuthCallback());
  const signingIn = callbackReturn && !authReady;
  useEffect(() => {
    if (signingIn) setAuthView((current) => current ?? "login");
  }, [signingIn]);
  // Close only once a session actually exists AND its profile is readable and finished.
  // Closing on "no error" tore the sheet down the moment the modal took the message,
  // which made every failed return look like it had silently done nothing — and
  // closing before the onboarding check let a provider return skip the steps.
  useEffect(() => {
    if (!callbackReturn || signingIn || !session) return;
    if (authStatus !== "ready" || !profileSettled || needsOnboarding) return;
    setAuthView((current) => (current === "login" ? null : current));
  }, [
    callbackReturn,
    signingIn,
    session,
    authStatus,
    profileSettled,
    needsOnboarding,
  ]);

  // AUTH: once signed in, finish onboarding or continue to the workspace.
  useEffect(() => {
    if (authView === null) return;
    if (authStatus !== "ready" || !session || !profileSettled) return;
    if (needsOnboarding) return;
    setAuthView(null);
    const intent = pendingIntentRef.current;
    pendingIntentRef.current = null;
    if (intent?.name) {
      if (intent.tool) setActiveTool(intent.tool);
      setFileName(intent.name);
      setPendingMsg(intent.msg);
      // The file a guest picked before signing in comes back with the session.
      const kept = pendingFileRef.current ? null : loadGuestFile();
      if (kept) {
        setPendingFile(kept.file);
        setFileName(kept.file.name);
      }
      router.navigate("workspace");
      return;
    }
    // A plain sign-in lands on the site. A guest who was already inside the workspace
    // with a file keeps that file and tool: return them to it instead of the homepage.
    if (view === "workspace" && !pendingFileRef.current) {
      const kept = loadGuestFile();
      if (kept) {
        if (kept.tool) setActiveTool(kept.tool);
        setPendingFile(kept.file);
        setFileName(kept.file.name);
        router.navigate("workspace");
        return;
      }
    }
    if (view === "workspace" && callbackReturn) router.navigate("homepage");
  }, [
    authView,
    authStatus,
    session,
    profileSettled,
    needsOnboarding,
    router,
    view,
    callbackReturn,
  ]);

  // A return from a provider, or a page opened with a stored session, must not paint the
  // site in its signed-out shape for a frame: index.html covers the screen with a splash,
  // and this lifts the cover as soon as the session has been read (ready or failed).
  useEffect(() => {
    if (authStatus === "loading") return;
    document.documentElement.classList.remove("auth-booting");
  }, [authStatus]);

  // A page load with an unfinished session shows the site, not the steps: the gate
  // belongs to a sign-in attempt (the return from a provider opens it above), and a
  // visitor who never asked to sign in must not be trapped in a sheet they cannot
  // close. Any account action still opens it, and it is not dismissible from there.
  // An unfinished account gets the guest workspace: saving or a PRO tool asks to sign
  // in, which lands in the same steps.
  const usableSession = Boolean(session) && !needsOnboarding;

  // Logging out must leave no onboarding gate or profile sheet behind.
  useEffect(() => {
    if (session) return;
    setProfileEdit(false);
  }, [session]);

  // A deep link to #/workspace resolves before the session is restored; honour it after.
  useEffect(() => {
    if (!session || needsOnboarding) return;
    if (window.location.hash !== "#/workspace") return;
    router.navigate("workspace", { replace: true });
  }, [session, needsOnboarding, router]);

  // The sheet floats over the page, which stays visible under a light scrim —
  // so the page is only removed from the a11y tree, never hidden visually.
  useEffect(() => {
    const root = document.getElementById("root");
    if (!root) return;
    if (authView === null) {
      root.removeAttribute("aria-hidden");
    } else {
      root.setAttribute("aria-hidden", "true");
      root.inert = true;
    }
    return () => {
      root.removeAttribute("aria-hidden");
      root.inert = false;
    };
  }, [authView]);

  return { authView, setAuthView, profileEdit, setProfileEdit, usableSession };
}

export type AuthFlowState = ReturnType<typeof useAuthFlow>;
