import React, { Suspense } from "react";
import type { RefObject } from "react";
import type { Session } from "@supabase/supabase-js";
import { WhyPrivatePage, LegalPage, HowPage } from "../pages/StaticPages";
import {
  ProfilePage,
  AccountSettingsPage,
  BillingPage,
  NotificationsPage,
  RecentFilesPage,
  CompanySettingsPage,
  DownloadAppPage,
  WorkspaceSettingsPage,
  TeamMembersPage,
  DeveloperApiPage,
  WorkspaceAdminOnlyPage,
} from "../account/AccountPages";
import BlockedIdentitiesPage from "../admin/BlockedIdentitiesPage";
import { HomePage } from "../home/HomePage";
import type { ViewName } from "../../app/router";
import type { WorkspaceHandle } from "../workspace/Workspace";
import type { ThemeState } from "../../ui/ThemeProvider";
import type { ShellElements } from "./shellElements";
import { rememberGuestWork } from "../../lib/guestSession";

const Workspace = React.lazy(() => import("../workspace/Workspace"));

export type RoutesInput = {
  view: ViewName;
  baseView: ViewName;
  shell: ShellElements;
  theme: ThemeState;
  isWorkspaceAdmin: boolean;
  isLight: boolean;
  navTo: (v: ViewName) => void;
  navigateHomepage: () => void;
  workspace: {
    wsRef: RefObject<WorkspaceHandle | null>;
    activeTool: string | null;
    fileName: string;
    setFileName: (value: string) => void;
    setView: (v: string) => void;
    initialFile: File | null;
    initialMsg: string | undefined;
    setPendingMsg: (value: string | undefined) => void;
    signOut: () => Promise<void>;
    usableSession: boolean;
    setAuthView: (view: "login" | "signup" | null) => void;
    session: Session | null;
  };
  home: {
    fileName: string;
    hasFiles: boolean;
    fileInfo: ReturnType<typeof import("../../data/showcase").getFileInfo>;
    fileRef: React.RefObject<HTMLInputElement | null>;
    chatFileRef: React.RefObject<HTMLInputElement | null>;
    dragOver: boolean;
    setDragOver: (value: boolean) => void;
    homePickerLoading: boolean;
    openHomePicker: () => void;
    handleDrop: (e: React.DragEvent) => void;
    handleFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
    chat: string;
    setChat: (value: string) => void;
    chatAttached: string | null;
    setChatAttached: (value: string | null) => void;
    isProPlan: boolean;
    typedText: string;
    handleSend: () => void;
    handleToolClick: (tool: {
      en: string;
      more?: boolean;
      id?: number;
    }) => void;
    goWorkspace: (name: string, msg?: string) => void;
    faqOpen: number;
    setFaqOpen: (value: number) => void;
    showAllPdfs: boolean;
    setShowAllPdfs: (value: boolean) => void;
    mobileMenuOpen: boolean;
    setMobileMenuOpen: (value: boolean) => void;
  };
};

// Route branches of the shell: workspace, account pages, static pages, homepage.
export function renderAppRoutes(input: RoutesInput): React.ReactElement {
  const {
    view,
    baseView,
    shell,
    theme,
    isWorkspaceAdmin,
    isLight,
    navTo,
    navigateHomepage,
    workspace,
    home,
  } = input;
  const { pageProps, plansModal, authModal, behind, logoutConfirm } = shell;
  const {
    isCanvasSun,
    outerBg,
    middleBg,
    middleText,
    middleMuted,
    middleFaint,
    middleCard,
    middleCardBorder,
    sideBg,
  } = theme.palette;
  // The file studio keeps its own chrome, and it renders the auth gate too: a sign-in
  // or onboarding sheet opened here must be visible, otherwise #root is inert with no
  // way to close the gate and the whole page looks frozen.
  // Guests reach it too: the 25 free tools run in a guest session, and only PRO tools,
  // saving or the free-run limit open the sign-in sheet — over the editor, not instead.
  if (view === "workspace") {
    return (
      <>
        <Suspense
          fallback={
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                height: "100vh",
                background: middleBg,
                color: middleMuted,
                fontSize: 14,
              }}
            >
              Opening the workspace…
            </div>
          }
        >
          <Workspace
            ref={workspace.wsRef}
            activeTool={workspace.activeTool}
            fileName={workspace.fileName}
            setFileName={workspace.setFileName}
            setView={workspace.setView}
            initialFile={workspace.initialFile}
            initialMsg={workspace.initialMsg}
            onConsumed={() => workspace.setPendingMsg(undefined)}
            onLogout={() => {
              void workspace.signOut();
              navigateHomepage();
            }}
            signedIn={workspace.usableSession}
            onRequireSignIn={() => {
              rememberGuestWork(workspace.fileName, workspace.activeTool);
              workspace.setAuthView("login");
            }}
          />
        </Suspense>
        {authModal}
      </>
    );
  }
  // Account pages are full pages of their own: the site chrome would duplicate the
  // "Back to site" control they already carry.
  const accountPage = (() => {
    const params = {
      onBack: () => navTo("homepage"),
      onNavigate: navTo,
    } as const;
    switch (view) {
      case "profile":
        return <ProfilePage {...params} />;
      case "account-settings":
        return <AccountSettingsPage {...params} />;
      case "billing":
        return <BillingPage {...params} />;
      case "notifications":
        return <NotificationsPage {...params} />;
      case "recent-files":
        return <RecentFilesPage {...params} />;
      case "company-settings":
        return <CompanySettingsPage {...params} />;
      case "download-app":
        return <DownloadAppPage {...params} />;
      case "workspace-settings":
        return isWorkspaceAdmin ? (
          <WorkspaceSettingsPage {...params} />
        ) : (
          <WorkspaceAdminOnlyPage {...params} />
        );
      case "team-members":
        return isWorkspaceAdmin ? (
          <TeamMembersPage {...params} />
        ) : (
          <WorkspaceAdminOnlyPage {...params} />
        );
      case "developer-api":
        return isWorkspaceAdmin ? (
          <DeveloperApiPage {...params} />
        ) : (
          <WorkspaceAdminOnlyPage {...params} />
        );
      case "admin-blocked":
        return <BlockedIdentitiesPage onBack={() => navTo("homepage")} />;
      default:
        return null;
    }
  })();
  if (accountPage)
    return (
      <>
        {accountPage}
        {authModal}
      </>
    );

  if (baseView === "why-private")
    return (
      <>
        {behind(<WhyPrivatePage {...pageProps} />)}
        {plansModal}
        {authModal}
      </>
    );
  if (baseView === "privacy" || baseView === "terms")
    return (
      <>
        {behind(<LegalPage {...pageProps} />)}
        {plansModal}
        {authModal}
      </>
    );
  if (baseView === "how")
    return (
      <>
        {behind(<HowPage {...pageProps} />)}
        {plansModal}
        {authModal}
      </>
    );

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
          header={shell.header}
          sidebarContent={shell.sidebarContent}
          mobileSidebarContent={shell.mobileSidebarContent}
          mobileSideBg={shell.mobileSideBg}
          rightBar={shell.rightBar}
          userMenu={shell.userMenu}
          footer={shell.footer}
          leftSidebarStyle={shell.leftSidebarStyle}
          mobileMenuOpen={home.mobileMenuOpen}
          setMobileMenuOpen={home.setMobileMenuOpen}
          navTo={navTo}
          fileName={home.fileName}
          hasFiles={home.hasFiles}
          fileInfo={home.fileInfo}
          fileRef={home.fileRef}
          chatFileRef={home.chatFileRef}
          dragOver={home.dragOver}
          setDragOver={home.setDragOver}
          homePickerLoading={home.homePickerLoading}
          openHomePicker={home.openHomePicker}
          handleDrop={home.handleDrop}
          handleFile={home.handleFile}
          chat={home.chat}
          setChat={home.setChat}
          chatAttached={home.chatAttached}
          setChatAttached={home.setChatAttached}
          isProPlan={home.isProPlan}
          typedText={home.typedText}
          handleSend={home.handleSend}
          handleToolClick={home.handleToolClick}
          goWorkspace={home.goWorkspace}
          mobileAdCard={shell.mobileAdCard}
          faqOpen={home.faqOpen}
          setFaqOpen={home.setFaqOpen}
          showAllPdfs={home.showAllPdfs}
          setShowAllPdfs={home.setShowAllPdfs}
        />,
      )}
      {plansModal}
      {authModal}
      {logoutConfirm}
    </>
  );
}
