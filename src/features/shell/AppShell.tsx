import { useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import type { ViewName } from "../../app/router";
import { createRouter } from "../../app/router";
import { planOf } from "../../lib/accountData";
import { getFileInfo } from "../../data/showcase";
import { consumeGuestRun, rememberGuestWork } from "../../lib/guestSession";
import {
  isMergeTool,
  isRunnablePdfTool,
  runMergeFromPicker,
  runPdfToolFromPicker,
} from "../home/mergeTool";
import type { WorkspaceHandle } from "../workspace/Workspace";
import { toFileRef } from "../workspace/constants";
import { useTheme } from "../../ui/ThemeProvider";
import { usePlan } from "../billing/PlanProvider";
import { t } from "../../i18n/index.ts";
import { useChrome } from "./useChrome";
import { useNotifications } from "./useNotifications";
import { useFileIntake } from "../../lib/fileIntake";
import { useAuthFlow } from "../auth/useAuthFlow";
import { useTypewriter } from "../home/useTypewriter";
import { buildShellElements } from "./shellElements";
import { renderAppRoutes } from "./AppRoutes";

// FIX-V12-SHARP: mobile-only VECTOR page. The blur was NEVER about pixels:
// a bitmap (PNG/canvas) always blurs when CSS zoom shrinks it.
// This renders the REAL PDF page as SVG vector text (SVGGraphics) — the browser draws
// the letters fresh at the exact display size, so at 50% with the WHOLE page visible,
// the lines stay sharp and comfortable for the eye, never blurry.
export function AppShell() {
  // ROUTER: the view lives in the URL (#/how, #/workspace, ...), so back/forward
  // and deep links work. `setView` below is now a thin alias over the router.
  const routerRef = useRef<ReturnType<typeof createRouter> | null>(null);
  if (routerRef.current === null) routerRef.current = createRouter();
  const router = routerRef.current;
  // Landing: the homepage opens first. A leftover #/workspace now survives a refresh:
  // the free tools work for guests, so an editor deep link is a real destination.
  const [view, setView] = useState<ViewName>(() => {
    const initial = router.allowed(router.current())
      ? router.current()
      : "homepage";
    return initial;
  });
  useEffect(() => router.subscribe((next) => setView(next)), [router]);
  const lastPageViewRef = useRef<
    "homepage" | "how" | "privacy" | "terms" | "why-private"
  >("homepage");
  useEffect(() => {
    if (
      view === "homepage" ||
      view === "how" ||
      view === "privacy" ||
      view === "terms" ||
      view === "why-private"
    )
      lastPageViewRef.current = view;
  }, [view]);
  const theme = useTheme();
  const plan = usePlan();
  const chrome = useChrome();
  const [chat, setChat] = useState("");
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [faqOpen, setFaqOpen] = useState(0);
  const [freeOpen, setFreeOpen] = useState(false);
  const [proOpen, setProOpen] = useState(false);
  const [showAllPdfs, setShowAllPdfs] = useState(false);
  const [chatAttached, setChatAttached] = useState<string | null>(null);
  const wsRef = useRef<WorkspaceHandle>(null);
  const auth = useAuth();
  const { session, profile, signOut } = auth;
  // GUEST BY DEFAULT: only a real session counts as signed in; an anonymous visitor is a guest.
  const isLoggedIn = Boolean(session);
  const { unreadNotifications, recentFileCount } = useNotifications(auth, view);
  const file = useFileIntake({ session });
  const flow = useAuthFlow({ auth, router, view, file, setActiveTool });
  const { typedText } = useTypewriter();
  const {
    fileName,
    setFileName,
    pendingFile,
    pendingMsg,
    setPendingMsg,
    dragOver,
    setDragOver,
    homePickerLoading,
    openHomePicker,
    handleDrop,
    handleFile,
    fileRef,
    chatFileRef,
    pendingIntentRef,
  } = file;
  const { setAuthView, usableSession } = flow;
  const {
    userMenuOpen,
    setUserMenuOpen,
    mobileMenuOpen,
    setMobileMenuOpen,
    setShowSettingsPopup,
    setShowHelpPopup,
  } = chrome;
  const isLight = theme.theme === "light";
  const hasFiles = toFileRef(fileName) !== null;
  const fileInfo = getFileInfo(fileName);
  const askToSignIn = (name: string, msg?: string, tool?: string) => {
    rememberGuestWork(name, tool ?? activeTool ?? null);
    pendingIntentRef.current = {
      name,
      msg,
      tool: tool ?? activeTool ?? undefined,
    };
    setMobileMenuOpen(false);
    setAuthView("login");
  };
  const goWorkspace = (name: string, msg?: string) => {
    if (!session) {
      // Free tools run for guests. Only the free-run limit sends them to sign-in,
      // and the file + tool they were using are kept so they come back to them.
      const run = consumeGuestRun(name, activeTool ?? null);
      if (!run.allowed) {
        pendingIntentRef.current = { name, msg, tool: activeTool ?? undefined };
        setMobileMenuOpen(false);
        setAuthView("login");
        return;
      }
      setFileName(name);
      setPendingMsg(msg);
      router.navigate("workspace");
      setMobileMenuOpen(false);
      return;
    }
    setFileName(name);
    setPendingMsg(msg);
    router.navigate("workspace");
    setMobileMenuOpen(false);
  };
  const handleSend = () => {
    if (!chat.trim()) return;
    goWorkspace(fileName, chat);
    setChat("");
  };
  const handleToolClick = (tool: {
    en: string;
    more?: boolean;
    capabilityId?: string;
    tier?: string;
  }) => {
    setActiveTool(tool.capabilityId ?? null);
    setMobileMenuOpen(false);
    const isPro = Boolean(tool.more) || tool.tier === "pro";
    if (isPro) {
      // PRO tools need an account and a plan; ask in the sheet, never a bare alert, and
      // keep the file + tool so signing in returns to the same tool.
      if (!session) {
        askToSignIn(
          fileName,
          t("workspace.intent", undefined, { tool: tool.en }),
          tool.capabilityId,
        );
        return;
      }
      alert(t("workspace.proLock", undefined, { tool: tool.en }));
      return;
    }
    if (isRunnablePdfTool(tool) && tool.capabilityId !== "merge") {
      // split, rotate, watermark, page numbers and repair share one picker + engine path.
      void runPdfToolFromPicker(tool.capabilityId);
      return;
    }
    if (isMergeTool(tool)) {
      void runMergeFromPicker();
      return;
    }
    goWorkspace(fileName, t("workspace.intent", undefined, { tool: tool.en }));
  };
  const handleUserClick = () => {
    setUserMenuOpen(!userMenuOpen);
    setShowSettingsPopup(false);
    setShowHelpPopup(false);
  };
  const navTo = (v: ViewName) => {
    router.navigate(v);
    setMobileMenuOpen(false);
    setUserMenuOpen(false);
    setShowSettingsPopup(false);
    setShowHelpPopup(false);
    window.scrollTo(0, 0);
  };
  const profilePlan = planOf(profile?.plan);
  // A company account shows the company menu even on the free plan: the badge says
  // Enterprise, while credits and billing still follow the real plan. An Enterprise
  // plan owner whose profile row carries the admin role keeps the WORKSPACE section.
  const isCompanyAccount = profile?.account_type === "enterprise";
  const isWorkspaceAdmin =
    Boolean(session) &&
    (isCompanyAccount ||
      (profilePlan === "enterprise" && profile?.workspace_role === "admin"));
  // Plans is a modal over the site: the page underneath stays mounted and visible
  // at the edges, so closing it returns to the page the user came from.
  const baseView =
    view === "plans"
      ? lastPageViewRef.current
      : view === "workspace"
        ? "homepage"
        : view;
  const navigateHomepage = () => router.navigate("homepage");
  const shell = buildShellElements({
    view,
    baseView,
    lastPageViewRef,
    activeTool,
    profilePlan,
    theme,
    plan,
    chrome,
    flow,
    auth,
    isLoggedIn,
    isWorkspaceAdmin,
    setChat,
    freeOpen,
    setFreeOpen,
    proOpen,
    setProOpen,
    unreadNotifications,
    recentFileCount,
    navTo,
    handleUserClick,
    handleToolClick,
    goWorkspace,
    signOut,
    navigateHomepage,
  });
  return renderAppRoutes({
    view,
    baseView,
    shell,
    theme,
    isWorkspaceAdmin,
    isLight,
    navTo,
    navigateHomepage,
    workspace: {
      wsRef,
      activeTool,
      fileName,
      setFileName,
      setView: setView as (v: string) => void,
      initialFile: pendingFile,
      initialMsg: pendingMsg,
      setPendingMsg,
      signOut,
      usableSession,
      setAuthView,
      session,
    },
    home: {
      fileName,
      hasFiles,
      fileInfo,
      fileRef,
      chatFileRef,
      dragOver,
      setDragOver,
      homePickerLoading,
      openHomePicker,
      handleDrop,
      handleFile,
      chat,
      setChat,
      chatAttached,
      setChatAttached,
      isProPlan: plan.isProPlan,
      typedText,
      handleSend,
      handleToolClick,
      goWorkspace,
      faqOpen,
      setFaqOpen,
      showAllPdfs,
      setShowAllPdfs,
      mobileMenuOpen,
      setMobileMenuOpen,
    },
  });
}
