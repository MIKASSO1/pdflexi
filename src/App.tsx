import "./styles/mobile-homepage.css";
import React, { useState, useRef, useEffect, Suspense, lazy } from "react";
import Header, { UserMenu } from "./components/Header";
import { hasAuthCallback, useAuth } from "./features/auth/AuthProvider";
import AuthModal from "./features/auth/AuthModal";
import Sidebar from "./components/Sidebar";
import { WhyPrivatePage, LegalPage, HowPage, PlansPage } from "./features/pages/StaticPages";
import { ProfilePage, AccountSettingsPage, BillingPage, NotificationsPage, RecentFilesPage, CompanySettingsPage, DownloadAppPage, WorkspaceSettingsPage, TeamMembersPage, DeveloperApiPage, WorkspaceAdminOnlyPage } from "./features/account/AccountPages";
import BlockedIdentitiesPage from "./features/admin/BlockedIdentitiesPage";
import type { ViewName } from "./app/router";
import { loadNotifications, loadUserFiles, planOf } from "./lib/accountData";
import { supabase } from "./lib/supabaseClient";
import { HomePage } from "./features/home/HomePage";
import { RightBar } from "./features/shell/RightBar";
import { chatPlaceholders, proTools, getFileInfo } from "./data/showcase";
import { createRouter } from "./app/router";
import { consumeGuestRun, loadGuestFile, rememberGuestWork, saveGuestFile } from "./lib/guestSession";
import { isMergeTool, runMergeFromPicker } from "./features/home/mergeTool";
import { getPalette } from "./ui/theme";

// CODE-SPLIT: pdf.js (~1 MB worker) is only needed inside the workspace, so it
// is fetched on first navigation there instead of at first paint.
const Workspace = lazy(() => import("./features/workspace/Workspace"));

// The account pages are the only views that need a session; the workspace runs for
// guests too (free tools in a guest session), so it is not in this set.
const ACCOUNT_VIEWS: ReadonlySet<ViewName> = new Set<ViewName>([
  'profile', 'account-settings', 'billing', 'notifications', 'recent-files',
  'company-settings', 'workspace-settings', 'team-members', 'developer-api',
]);

const PRO_TOOL_NAMES = new Set(proTools.filter((tool: any) => !tool.more).map((tool: any) => tool.en as string));


// FIX-V12-SHARP: mobile-only VECTOR page. The blur was NEVER about pixels:
// a bitmap (PNG/canvas) always blurs when CSS zoom shrinks it.
// This renders the REAL PDF page as SVG vector text (SVGGraphics) — the browser draws
// the letters fresh at the exact display size, so at 50% with the WHOLE page visible,
// the lines stay sharp and comfortable for the eye, never blurry.
export default function App() {
  // ROUTER: the view lives in the URL (#/how, #/workspace, ...), so back/forward
  // and deep links work. `setView` below is now a thin alias over the router.
  const routerRef = useRef<ReturnType<typeof createRouter> | null>(null);
  if (routerRef.current === null) routerRef.current = createRouter();
  const router = routerRef.current;
  // Landing: the homepage opens first. A leftover #/workspace now survives a refresh:
  // the free tools work for guests, so an editor deep link is a real destination.
  const [view, setView] = useState<ViewName>(() => {
    const initial = router.allowed(router.current()) ? router.current() : 'homepage';
    return initial;
  });
  useEffect(() => router.subscribe((next) => setView(next)), [router]);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [chat, setChat] = useState("");
  // BILLING: no subscription backend yet, so every visitor is on the free plan.
  // Wire this to the account session (or plans checkout) to unlock Cloud/Local modes.
  const isProPlan = false;
  const wsRef = useRef<import("./features/workspace/Workspace").WorkspaceHandle>(null);
  const lastPageViewRef = useRef<'homepage' | 'how' | 'privacy' | 'terms' | 'why-private'>('homepage');
  useEffect(() => {
    if (view === 'homepage' || view === 'how' || view === 'privacy' || view === 'terms' || view === 'why-private') lastPageViewRef.current = view;
  }, [view]);
  const [pendingFile, setPendingFile] = useState<any | null>(null);
  // Mirror of pendingFile for effects that must read it without re-running on every file.
  const pendingFileRef = useRef<any | null>(null);
  // The menu badge must be a real count: it is re-read from the user's notifications
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [recentFileCount, setRecentFileCount] = useState(0);
  const [pendingMsg, setPendingMsg] = useState<string | undefined>(undefined);
  const [fileName, setFileName] = useState("No file selected yet");
  const [dragOver, setDragOver] = useState(false);
  const [homePickerLoading, setHomePickerLoading] = useState(false); // HOMEPAGE ONLY — upload card: instant feedback while the native file picker opens.
  const [activeTool, setActiveTool] = useState("AI Tools");
  const [faqOpen, setFaqOpen] = useState(0);
  const [freeOpen, setFreeOpen] = useState(false);
  const [proOpen, setProOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false); // مغلوق عند فتح الموقع - يفتحه المستخدم بيده
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [circleOpen, setCircleOpen] = useState(false);
  const [sidebarRecentOpen, setSidebarRecentOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [typedText, setTypedText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [loopNum, setLoopNum] = useState(0);
  const [showAllPdfs, setShowAllPdfs] = useState(false);
  const { session, status: authStatus, ready: authReady, needsOnboarding, profileSettled, signOut, displayName, avatarUrl, oauthError, accountBlocked, profile } = useAuth();
  const isLoggedIn = Boolean(session); // GUEST BY DEFAULT - Sign In + Get Started show. Set by the Supabase session.
  // The menu badge must be a real count: it is re-read from the user's own rows
  // whenever the session changes or the account pages are left.
  useEffect(() => {
    if (!supabase || !session) { setUnreadNotifications(0); setRecentFileCount(0); return; }
    let active = true;
    loadNotifications(supabase, session.user.id)
      .then((rows) => { if (active) setUnreadNotifications(rows.filter((row) => !row.read).length); })
      .catch(() => { if (active) setUnreadNotifications(0); });
    loadUserFiles(supabase, session.user.id)
      .then((files) => { if (active) setRecentFileCount(files.length); })
      .catch(() => { if (active) setRecentFileCount(0); });
    return () => { active = false; };
  }, [session?.user.id, view]);
  const [authView, setAuthView] = useState<'login' | 'signup' | null>(null);
  const [profileEdit, setProfileEdit] = useState(false);
  const pendingIntentRef = useRef<{ name?: string; msg?: string; tool?: string } | null>(null);
  // PREPARATION ONLY — Account organization preview. No real backend yet. When real auth/DB is built, this state becomes the real account type.
  const [accountType, setAccountType] = useState<'personal' | 'professional' | 'company'>('personal');
  const [showHelpPopup, setShowHelpPopup] = useState(false);
  const [showSettingsPopup, setShowSettingsPopup] = useState(false);
  const [settingsLang, setSettingsLang] = useState("English");
  const [settingsNotifications, setSettingsNotifications] = useState(true);
  const [chatAttached, setChatAttached] = useState<string | null>(null);
  const [rightActive, setRightActive] = useState<string | null>(null);
  const [rightHover, setRightHover] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const chatFileRef = useRef<HTMLInputElement>(null);

  // AUTH GUARD: account pages need a session; the workspace does not, because the 25
  // free tools run in a guest session (PRO tools, saving and history ask for sign-in).
  useEffect(() => {
    if (!ACCOUNT_VIEWS.has(view)) return;
    if (authStatus === 'loading') return;
    if (session && !needsOnboarding) return;
    if (!session) router.navigate('homepage', { replace: true });
    setAuthView('login');
  }, [view, session, needsOnboarding, authStatus, router]);

  // OAUTH FAILURE: a provider that refuses the sign-in reports it in the callback URL.
  // Without this the sheet never opens and the error is invisible; open it with the message.
  // A blocked address is signed out the same way, from whichever provider let it in.
  useEffect(() => {
    if (oauthError || accountBlocked) setAuthView((current) => current ?? 'login');
  }, [oauthError, accountBlocked]);

  // OAUTH RETURN: open the sheet as soon as a ?code= arrives, not after the exchange
  // resolves, so the return from Google is never a blank page while the network runs.
  const [callbackReturn] = useState(() => hasAuthCallback());
  const signingIn = callbackReturn && !authReady;
  useEffect(() => {
    if (signingIn) setAuthView((current) => current ?? 'login');
  }, [signingIn]);
  // Close only once a session actually exists AND its profile is readable and finished.
  // Closing on "no error" tore the sheet down the moment the modal took the message,
  // which made every failed return look like it had silently done nothing — and
  // closing before the onboarding check let a provider return skip the steps.
  useEffect(() => {
    if (!callbackReturn || signingIn || !session) return;
    if (authStatus !== 'ready' || !profileSettled || needsOnboarding) return;
    setAuthView((current) => (current === 'login' ? null : current));
  }, [callbackReturn, signingIn, session, authStatus, profileSettled, needsOnboarding]);

  // AUTH: once signed in, finish onboarding or continue to the workspace.
  useEffect(() => {
    if (authView === null) return;
    if (authStatus !== 'ready' || !session || !profileSettled) return;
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
      if (kept) { setPendingFile(kept.file); setFileName(kept.file.name); }
      router.navigate('workspace');
      return;
    }
    // A plain sign-in lands on the site. A guest who was already inside the workspace
    // with a file keeps that file and tool: return them to it instead of the homepage.
    if (view === 'workspace' && !pendingFileRef.current) {
      const kept = loadGuestFile();
      if (kept) {
        if (kept.tool) setActiveTool(kept.tool);
        setPendingFile(kept.file);
        setFileName(kept.file.name);
        router.navigate('workspace');
        return;
      }
    }
    if (view === 'workspace' && callbackReturn) router.navigate('homepage');
  }, [authView, authStatus, session, profileSettled, needsOnboarding, router, view, callbackReturn]);

  // A return from a provider, or a page opened with a stored session, must not paint the
  // site in its signed-out shape for a frame: index.html covers the screen with a splash,
  // and this lifts the cover as soon as the session has been read (ready or failed).
  useEffect(() => {
    if (authStatus === 'loading') return;
    document.documentElement.classList.remove('auth-booting');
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
    if (window.location.hash !== '#/workspace') return;
    router.navigate('workspace', { replace: true });
  }, [session, needsOnboarding, router]);

  // The sheet floats over the page, which stays visible under a light scrim —
  // so the page is only removed from the a11y tree, never hidden visually.
  useEffect(() => {
    const root = document.getElementById('root');
    if (!root) return;
    if (authView === null) {
      root.removeAttribute('aria-hidden');
    } else {
      root.setAttribute('aria-hidden', 'true');
      root.inert = true;
    }
    return () => {
      root.removeAttribute('aria-hidden');
      root.inert = false;
    };
  }, [authView]);

  const isLight = theme === 'light';
  const {
    isSun, isCanvasSun, headerBg, outerBg, headerBorder, sideBg, sideBorder, sideText, sideMuted, sideFaint,
    sideCard, sideCardBorder, middleBg, middleText, middleMuted, middleCard, middleCardBorder, middleFaint,
  } = getPalette(theme === 'light' ? 'light' : 'dark');
  const hasFiles = fileName !== "No file selected yet";
  const fileInfo = getFileInfo(fileName);

  // FIX-SPLIT-UPLOAD: Workspace mounts only when view === 'workspace', so the ref is
  // null while the homepage is visible. Hand the file to Workspace via props it
  // consumes on mount, instead of the (previously dropped) imperative ref call.
  // ORIGINAL BEHAVIOR: picking a file on the homepage only stages it (name + viewer
  // state) and does NOT navigate; the first chat message or tool click routes.
  const loadFileForEdit = (f: any) => {
    setFileName(f.name || "");
    setPendingFile(f);
    pendingFileRef.current = f;
    setPendingMsg(undefined);
    // GUEST: the bytes must survive a Google redirect, so keep them until a session exists.
    if (!session) void saveGuestFile(f);
    // Prefetch the workspace chunk while the user is still on the homepage, so the
    // editor (and its pdf.js dependency) is already downloaded when they open it.
    import("./features/workspace/Workspace").catch(() => {});
  };
  const askToSignIn = (name: string, msg?: string, tool?: string) => {
    rememberGuestWork(name, tool ?? activeTool ?? null);
    pendingIntentRef.current = { name, msg, tool: tool ?? activeTool };
    setMobileMenuOpen(false);
    setAuthView('login');
  };
  const goWorkspace = (name: string, msg?: string) => {
    if (!session) {
      // Free tools run for guests. Only the free-run limit sends them to sign-in,
      // and the file + tool they were using are kept so they come back to them.
      const run = consumeGuestRun(name, activeTool ?? null);
      if (!run.allowed) {
        pendingIntentRef.current = { name, msg, tool: activeTool };
        setMobileMenuOpen(false);
        setAuthView('login');
        return;
      }
      setFileName(name);
      setPendingMsg(msg);
      router.navigate('workspace');
      setMobileMenuOpen(false);
      return;
    }
    setFileName(name);
    setPendingMsg(msg);
    router.navigate('workspace'); setMobileMenuOpen(false);
  };
  const handleDrop = (e: React.DragEvent) => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files[0]; if (f) { if (f.name.toLowerCase().match(/\.(pdf|txt|rtf|md|json|csv)$/)) { loadFileForEdit(f); } else { alert("Unsupported file type. Try PDF, TXT, RTF, MD, JSON or CSV."); } } };
  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => { setHomePickerLoading(false); const f = e.target.files?.[0]; if (f) { if (f.name.toLowerCase().match(/\.(pdf|txt|rtf|md|json|csv)$/)) { loadFileForEdit(f); } else { alert("Unsupported file type. Try PDF, TXT, RTF, MD, JSON or CSV."); } } };
  const openHomePicker = () => { setHomePickerLoading(true); const onFocus = () => { window.removeEventListener("focus", onFocus); window.setTimeout(() => setHomePickerLoading(false), 400); }; window.addEventListener("focus", onFocus); fileRef.current?.click(); window.setTimeout(() => { window.removeEventListener("focus", onFocus); setHomePickerLoading(false); }, 60000); }; // HOMEPAGE ONLY
  const handleSend = () => { if (!chat.trim()) return; goWorkspace(fileName === "No file selected yet" ? "My PDF.pdf" : fileName, chat); setChat(""); };
  const mobileAdCard = (
    <div className="mobileOnlyAd" key="ad-in-tools" style={{ background: "white", borderRadius: "16px", padding: "16px", flexDirection: "column", gap: "10px", border: "1px solid #E5E7EB" }}>
      <span style={{ fontSize: "9px", color: "#6B7280", border: "1px solid #E5E7EB", padding: "2px 5px", borderRadius: "4px", width: "fit-content" }}>Ad</span>
      <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
        <div style={{ width: "48px", height: "48px", background: "linear-gradient(135deg,#7C3AED,#EC4899)", borderRadius: "10px", display: "grid", placeItems: "center", fontSize: "22px", flexShrink: 0 }}>📦</div>
        <div>
          <div style={{ fontSize: "13px", fontWeight: 700, color: "#111" }}>Merge, Split & Compress PDFs in 1 Click</div>
          <div style={{ fontSize: "11px", color: "#6B7280" }}>Trusted by 2M+ users • 100% Free to try</div>
        </div>
      </div>
      <button style={{ background: "#2563EB", color: "white", border: "none", borderRadius: "999px", padding: "8px 16px", fontSize: "12px", fontWeight: 700, cursor: "pointer", width: "fit-content" }}>Try Free →</button>
    </div>
  );
  const handleToolClick = (tool: any) => {
    setActiveTool(tool.en); setMobileMenuOpen(false);
    const isPro = Boolean(tool.more) || PRO_TOOL_NAMES.has(tool.en);
    if (isPro) {
      // PRO tools need an account and a plan; ask in the sheet, never a bare alert, and
      // keep the file + tool so signing in returns to the same tool.
      if (!session) { askToSignIn(fileName === "No file selected yet" ? "My PDF.pdf" : fileName, `I want to ${tool.en}`, tool.en); return; }
      alert(`${tool.en}\n\nThis is a PRO feature. Upgrade to Pro to unlock it.`);
      return;
    }
    if (isMergeTool(tool)) { void runMergeFromPicker(); return; }
    goWorkspace(fileName === "No file selected yet" ? "My PDF.pdf" : fileName, `I want to ${tool.en}`);
  };
  const handleUserClick = () => { setUserMenuOpen(!userMenuOpen); setShowSettingsPopup(false); setShowHelpPopup(false); };
  const navTo = (v: ViewName) => { router.navigate(v); setMobileMenuOpen(false); setUserMenuOpen(false); setShowSettingsPopup(false); setShowHelpPopup(false); window.scrollTo(0,0); };
  const profilePlan = planOf(profile?.plan);
  // A company account shows the company menu even on the free plan: the badge says
  // Enterprise, while credits and billing still follow the real plan. An Enterprise
  // plan owner whose profile row carries the admin role keeps the WORKSPACE section.
  const isCompanyAccount = profile?.account_type === "enterprise";
  const isWorkspaceAdmin =
    Boolean(session) && (isCompanyAccount || (profilePlan === "enterprise" && profile?.workspace_role === "admin"));

  useEffect(() => {
    const current = chatPlaceholders[loopNum % chatPlaceholders.length];
    let timeout: any;
    if (!isDeleting && typedText.length < current.length) {
      timeout = setTimeout(() => setTypedText(current.slice(0, typedText.length + 1)), 70);
    } else if (!isDeleting && typedText.length === current.length) {
      timeout = setTimeout(() => setIsDeleting(true), 2800);
    } else if (isDeleting && typedText.length > 0) {
      timeout = setTimeout(() => setTypedText(current.slice(0, typedText.length - 1)), 28);
    } else if (isDeleting && typedText.length === 0) {
      timeout = setTimeout(() => { setIsDeleting(false); setLoopNum(l => l + 1); }, 600);
    }
    return () => clearTimeout(timeout);
  }, [typedText, isDeleting, loopNum]);


  // Between the provider return and the profile row being read, the menu knows neither
  // the plan nor the account type: it waits instead of claiming "Setup incomplete".
  // The menu must not claim "Setup complete" or "Setup incomplete" before the row is read.
  const profilePending = Boolean(session) && !profileSettled;
  const userMenu = (
    <UserMenu
      userMenuOpen={userMenuOpen}
      setUserMenuOpen={setUserMenuOpen}
      isSun={isSun}
      sideText={sideText}
      sideMuted={sideMuted}
      sideCard={sideCard}
      sideCardBorder={sideCardBorder}
      name={displayName}
      email={session?.user.email ?? null}
      plan={profile ? profilePlan : null}
      accountType={profile?.account_type ?? null}
      profilePending={profilePending}
      onFinishSetup={() => setAuthView('login')}
      unread={unreadNotifications}
      fileCount={recentFileCount}
      onClose={() => setUserMenuOpen(false)}
      onProfile={() => navTo('profile')}
      onAccountSettings={() => navTo('account-settings')}
      onRecentFiles={() => navTo('recent-files')}
      onBilling={() => navTo('billing')}
      onNotifications={() => navTo('notifications')}
      onPrivacy={() => navTo('privacy')}
      onCompanySettings={() => navTo('company-settings')}
      onDownloadApp={() => navTo('download-app')}
      isWorkspaceAdmin={isWorkspaceAdmin}
      onWorkspaceSettings={() => navTo('workspace-settings')}
      onTeamMembers={() => navTo('team-members')}
      onDeveloperApi={() => navTo('developer-api')}
      onHelp={() => { setUserMenuOpen(false); setShowHelpPopup(true); }}
      onLogout={() => setLogoutConfirmOpen(true)}
    />
  );

  // DESKTOP SHELL: the horizontal bar is phone-only now, so the desktop sidebar keeps one
  // fixed door under the scrolling list — Get Started for a visitor, the account menu otherwise.
  const sidebarFooter = !authReady ? null : isLoggedIn ? (
    <button onClick={handleUserClick} title="Account menu" style={{ display: "flex", alignItems: "center", gap: "8px", width: "100%", background: sideCard, border: `1px solid ${sideCardBorder}`, borderRadius: "10px", padding: "7px 10px", cursor: "pointer", color: sideText, fontFamily: "inherit", textAlign: "left" }}>
      {avatarUrl ? (
        <img src={avatarUrl} alt="" style={{ width: "26px", height: "26px", borderRadius: "999px", objectFit: "cover", flexShrink: 0 }} />
      ) : (
        <span style={{ width: "26px", height: "26px", borderRadius: "999px", background: "#7C3AED", color: "#FFFFFF", display: "grid", placeItems: "center", fontSize: "11px", fontWeight: 700, flexShrink: 0 }}>{(displayName || "Y").slice(0, 1).toUpperCase()}</span>
      )}
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "12.5px", fontWeight: 600 }}>{displayName || "Your account"}</span>
      <span style={{ color: sideMuted, fontSize: "10px" }}>▲</span>
    </button>
  ) : (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      <button onClick={() => setAuthView("signup")} style={{ background: "#22D3EE", color: "#0B3A56", borderRadius: "999px", padding: "9px 16px", fontSize: "13.5px", fontWeight: 700, border: "none", cursor: "pointer", letterSpacing: "-0.01em", boxShadow: "0 0 0 1px rgba(34,211,238,0.5), 0 4px 16px rgba(34,211,238,0.35)" }}>Get Started</button>
      <button onClick={() => setAuthView("login")} style={{ background: "transparent", border: `1px solid ${sideCardBorder}`, borderRadius: "999px", padding: "7px 16px", fontSize: "12px", fontWeight: 600, color: sideText, cursor: "pointer", fontFamily: "inherit" }}>Sign In</button>
    </div>
  );
  const withStickyCta = (inner: React.ReactNode) => (
    <div className="sidebarShell" style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <div className="leftSidebarScroll" style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", overflowX: "hidden", overscrollBehaviorY: "contain", WebkitOverflowScrolling: "touch" }}>{inner}</div>
      {sidebarFooter ? <div className="sidebarStickyFooter" style={{ flexShrink: 0, borderTop: `1px solid ${sideCardBorder}`, background: sideBg, boxShadow: "0 -8px 18px rgba(0,0,0,0.05)", padding: "12px 16px" }}>{sidebarFooter}</div> : null}
    </div>
  );
  const sidebarContent = withStickyCta(<Sidebar isSun={true} sideText={sideText} sideMuted={sideMuted} sideFaint={sideFaint} sideCard={sideCard} sideCardBorder={sideCardBorder} setMobileMenuOpen={setMobileMenuOpen} accountType={accountType} setAccountType={setAccountType} setChat={setChat} freeOpen={freeOpen} setFreeOpen={setFreeOpen} proOpen={proOpen} setProOpen={setProOpen} handleToolClick={handleToolClick} goWorkspace={goWorkspace} navTo={navTo} sidebarRecentOpen={sidebarRecentOpen} setSidebarRecentOpen={setSidebarRecentOpen} activeTool={activeTool} />);

  // Mobile drawers (left menu and Tools menu) invert the side panel: Sun = dark, Moon = light.
  // The desktop panels keep the palette above; only the phone versions read these.
  const mobileSideBg = isCanvasSun ? "#0F0F14" : "#FFFFFF";
  const mobileSideBorder = isCanvasSun ? "rgba(255,255,255,0.12)" : "#E5E7EB";
  const mobileSideText = isCanvasSun ? "#F9FAFB" : "#111111";
  const mobileSideMuted = isCanvasSun ? "#9CA3AF" : "#4B5563";
  const mobileSidebarContent = <Sidebar isSun={!isCanvasSun} sideText={mobileSideText} sideMuted={mobileSideMuted} sideFaint={isCanvasSun ? "#6B7280" : "#6B7280"} sideCard={isCanvasSun ? "#1C1C22" : "#F3F4F6"} sideCardBorder={mobileSideBorder} setMobileMenuOpen={setMobileMenuOpen} accountType={accountType} setAccountType={setAccountType} setChat={setChat} freeOpen={freeOpen} setFreeOpen={setFreeOpen} proOpen={proOpen} setProOpen={setProOpen} handleToolClick={handleToolClick} goWorkspace={goWorkspace} navTo={navTo} sidebarRecentOpen={sidebarRecentOpen} setSidebarRecentOpen={setSidebarRecentOpen} activeTool={activeTool} />;

  const header = <Header isSun={isSun} isCanvasSun={isCanvasSun} setTheme={setTheme} headerBg={headerBg} headerBorder={headerBorder} sideBg={mobileSideBg} sideBorder={mobileSideBorder} sideText={mobileSideText} sideMuted={mobileSideMuted} isLoggedIn={isLoggedIn} authReady={authReady} userName={displayName ?? undefined} userAvatar={avatarUrl} onAuthRequest={setAuthView} view={view} handleUserClick={handleUserClick} navTo={navTo} userMenuOpen={userMenuOpen} setUserMenuOpen={setUserMenuOpen} setMobileMenuOpen={setMobileMenuOpen} circleOpen={circleOpen} setCircleOpen={setCircleOpen} rightActive={rightActive} setRightActive={setRightActive} rightHover={rightHover} setRightHover={setRightHover} setShowHelpPopup={setShowHelpPopup} setShowSettingsPopup={setShowSettingsPopup} />;

  const footer = (
    <div style={{ textAlign: "center", padding: "0 0 16px", fontSize: "11px", color: middleMuted }}>
      PDFlexi © 2026 • <span onClick={() => navTo('privacy')} style={{ cursor: "pointer", textDecoration: "underline" }}>Privacy</span> • <span onClick={() => navTo('terms')} style={{ cursor: "pointer", textDecoration: "underline" }}>Terms</span>
    </div>
  );

  const leftSidebarStyle: React.CSSProperties = { width: "280px", background: sideBg, borderRight: `1px solid ${sideBorder}`, flexDirection: "column", position: "fixed", top: 0, left: 0, bottom: 0, height: "100vh", minHeight: 0, overflow: "hidden", overflowX: "hidden", overscrollBehaviorY: "contain", flexShrink: 0, display: "flex", zIndex: 90 };
  const rightBar = (
    <RightBar
      sideBg={sideBg}
      sideBorder={sideBorder}
      isSun={isSun}
      isCanvasSun={isCanvasSun}
      isLight={isLight}
      rightActive={rightActive}
      setRightActive={setRightActive}
      rightHover={rightHover}
      setRightHover={setRightHover}
      setTheme={setTheme}
      setShowSettingsPopup={setShowSettingsPopup}
      setShowHelpPopup={setShowHelpPopup}
      setUserMenuOpen={setUserMenuOpen}
      copiedEmail={copiedEmail}
      setCopiedEmail={setCopiedEmail}
      settingsLang={settingsLang}
      setSettingsLang={setSettingsLang}
      settingsNotifications={settingsNotifications}
      setSettingsNotifications={setSettingsNotifications}
      middleCard={middleCard}
      middleCardBorder={middleCardBorder}
      middleBg={middleBg}
      middleText={middleText}
      middleMuted={middleMuted}
      showSettingsPopup={showSettingsPopup}
      showHelpPopup={showHelpPopup}
      navTo={navTo}
      view={view}
    />
  );
  // Plans is a modal over the site: the page underneath stays mounted and visible
  // at the edges, so closing it returns to the page the user came from.
  const baseView = view === 'plans' ? lastPageViewRef.current : view === 'workspace' ? 'homepage' : view;
  const pageProps = { view: baseView as typeof view, isSun: isCanvasSun, isLight, outerBg, middleBg, middleText, middleMuted, middleCard, middleCardBorder, sideBg, header, sidebarContent, rightBar, userMenu, leftSidebarStyle, mobileMenuOpen, setMobileMenuOpen, navTo, setRightActive, setShowHelpPopup };
  const plansModal = view === 'plans' ? <PlansPage {...pageProps} view="plans" onClosePlans={() => navTo(lastPageViewRef.current)} /> : null;
  // AUTH: sign-in sheet over whatever page is open; the same sheet continues
  // into onboarding stages while the account is incomplete. With a session it also
  // opens as the profile editor from the header menu.
  const closeAuth = () => {
    if (profileEdit) setProfileEdit(false);
    else setAuthView(null);
  };
  const authModal = authStatus === 'loading' && (authView !== null || profileEdit)
    ? null
    : !session
      ? (authView === null ? null : <AuthModal initialMode={authView} onClose={closeAuth} />)
      : (authView !== null || profileEdit)
        ? <AuthModal key={profileEdit ? 'profile-edit' : 'onboarding'} initialMode={authView ?? 'login'} forceOnboarding={profileEdit} onClose={closeAuth} />
        : null;
  // The site behind the plans modal is decorative while it is open: no clicks, hidden from screen readers.
  const behind = (node: React.ReactElement) => plansModal ? <div aria-hidden="true" style={{ pointerEvents: 'none' }}>{node}</div> : node;
  // The file studio keeps its own chrome, and it renders the auth gate too: a sign-in
  // or onboarding sheet opened here must be visible, otherwise #root is inert with no
  // way to close the gate and the whole page looks frozen.
  // Guests reach it too: the 25 free tools run in a guest session, and only PRO tools,
  // saving or the free-run limit open the sign-in sheet — over the editor, not instead.
  if (view === 'workspace') {
    return (
      <>
        <Suspense fallback={<div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: middleBg, color: middleMuted, fontSize: 14 }}>Opening the workspace…</div>}>
          <Workspace ref={wsRef} activeTool={activeTool} fileName={fileName} setFileName={setFileName} setView={setView as (v: string) => void} initialFile={pendingFile} initialMsg={pendingMsg} onConsumed={() => setPendingMsg(undefined)} onLogout={() => { void signOut(); router.navigate('homepage'); }} signedIn={usableSession} onRequireSignIn={() => { rememberGuestWork(fileName, activeTool); setAuthView('login'); }} />
        </Suspense>
        {authModal}
      </>
    );
  }
  // Account pages are full pages of their own: the site chrome would duplicate the
  // "Back to site" control they already carry.
  const accountPage = (() => {
    const params = { onBack: () => navTo('homepage'), onNavigate: navTo } as const;
    switch (view) {
      case 'profile': return <ProfilePage {...params} />;
      case 'account-settings': return <AccountSettingsPage {...params} />;
      case 'billing': return <BillingPage {...params} />;
      case 'notifications': return <NotificationsPage {...params} />;
      case 'recent-files': return <RecentFilesPage {...params} />;
      case 'company-settings': return <CompanySettingsPage {...params} />;
      case 'download-app': return <DownloadAppPage {...params} />;
      case 'workspace-settings': return isWorkspaceAdmin ? <WorkspaceSettingsPage {...params} /> : <WorkspaceAdminOnlyPage {...params} />;
      case 'team-members': return isWorkspaceAdmin ? <TeamMembersPage {...params} /> : <WorkspaceAdminOnlyPage {...params} />;
      case 'developer-api': return isWorkspaceAdmin ? <DeveloperApiPage {...params} /> : <WorkspaceAdminOnlyPage {...params} />;
      case 'admin-blocked': return <BlockedIdentitiesPage onBack={() => navTo('homepage')} />;
      default: return null;
    }
  })();
  if (accountPage) return <>{accountPage}{authModal}</>;

  if (baseView === 'why-private') return <>{behind(<WhyPrivatePage {...pageProps} />)}{plansModal}{authModal}</>;
  if (baseView === 'privacy' || baseView === 'terms') return <>{behind(<LegalPage {...pageProps} />)}{plansModal}{authModal}</>;
  if (baseView === 'how') return <>{behind(<HowPage {...pageProps} />)}{plansModal}{authModal}</>;



  // ===== HOMEPAGE =====
  return (
    <>
    {behind(
    <HomePage
      isSun={isCanvasSun}
      isLight={isLight}
      outerBg={outerBg}
      middleBg={middleBg}
      middleText={middleText}
      middleMuted={middleMuted}
      middleFaint={middleFaint}
      middleCard={middleCard}
      middleCardBorder={middleCardBorder}
      sideBg={sideBg}
      header={header}
      sidebarContent={sidebarContent}
      mobileSidebarContent={mobileSidebarContent}
      mobileSideBg={mobileSideBg}
      rightBar={rightBar}
      userMenu={userMenu}
      footer={footer}
      leftSidebarStyle={leftSidebarStyle}
      mobileMenuOpen={mobileMenuOpen}
      setMobileMenuOpen={setMobileMenuOpen}
      navTo={navTo}
      fileName={fileName}
      hasFiles={hasFiles}
      fileInfo={fileInfo}
      fileRef={fileRef}
      chatFileRef={chatFileRef}
      dragOver={dragOver}
      setDragOver={setDragOver}
      homePickerLoading={homePickerLoading}
      openHomePicker={openHomePicker}
      handleDrop={handleDrop}
      handleFile={handleFile}
      chat={chat}
      setChat={setChat}
      chatAttached={chatAttached}
      setChatAttached={setChatAttached}
      isProPlan={isProPlan}
      typedText={typedText}
      handleSend={handleSend}
      handleToolClick={handleToolClick}
      goWorkspace={goWorkspace}
      mobileAdCard={mobileAdCard}
      faqOpen={faqOpen}
      setFaqOpen={setFaqOpen}
      showAllPdfs={showAllPdfs}
      setShowAllPdfs={setShowAllPdfs}
    />
    )}
    {plansModal}
    {authModal}
    {logoutConfirmOpen && (
      <div onClick={() => setLogoutConfirmOpen(false)} role="presentation" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 400, display: "grid", placeItems: "center", padding: "20px" }}>
        <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Confirm log out" style={{ background: isSun ? "#FFFFFF" : "#1A1A24", border: `1px solid ${sideCardBorder}`, borderRadius: "14px", padding: "22px", width: "100%", maxWidth: "360px", display: "grid", gap: "12px", color: sideText, fontFamily: "inherit" }}>
          <p style={{ margin: 0, fontSize: "15px", fontWeight: 700 }}>Are you sure you want to log out?</p>
          <p style={{ margin: 0, fontSize: "12.5px", color: sideMuted }}>You will need to sign in again to reach your files and credits.</p>
          <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}>
            <button type="button" onClick={() => setLogoutConfirmOpen(false)} style={{ background: "transparent", border: `1px solid ${sideCardBorder}`, borderRadius: "9px", color: sideText, cursor: "pointer", fontFamily: "inherit", fontSize: "13px", fontWeight: 600, padding: "10px 16px" }}>Cancel</button>
            <button type="button" onClick={async () => { setLogoutConfirmOpen(false); setProfileEdit(false); setAuthView(null); await signOut(); router.navigate('homepage'); }} style={{ background: "#7F1D1D", border: "none", borderRadius: "9px", color: "#FFFFFF", cursor: "pointer", fontFamily: "inherit", fontSize: "13px", fontWeight: 600, padding: "10px 16px" }}>Log out</button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}
