import React from "react";
import { UserMenu } from "../../components/Header";
import Sidebar from "../../components/Sidebar";
import type { ShellElementsInput } from "./shellTypes";

// The left column: account menu, its sticky footer and both Sidebar instances
// (desktop column and phone drawer). Props are unchanged, so consumers stay put.
export function buildSidebarElements(input: ShellElementsInput) {
  const {
    theme,
    plan,
    chrome,
    flow,
    auth,
    isLoggedIn,
    isWorkspaceAdmin,
    profilePlan,
    activeTool,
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
  } = input;
  const {
    session,
    profile,
    displayName,
    avatarUrl,
    profileSettled,
    ready: authReady,
  } = auth;
  const { setAuthView } = flow;
  const { accountType, setAccountType } = plan;
  const {
    userMenuOpen,
    setUserMenuOpen,
    setLogoutConfirmOpen,
    sidebarRecentOpen,
    setSidebarRecentOpen,
    setMobileMenuOpen,
    setShowHelpPopup,
  } = chrome;
  const {
    isSun,
    isCanvasSun,
    sideBg,
    sideText,
    sideMuted,
    sideFaint,
    sideCard,
    sideCardBorder,
  } = theme.palette;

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
      onFinishSetup={() => setAuthView("login")}
      unread={unreadNotifications}
      fileCount={recentFileCount}
      onClose={() => setUserMenuOpen(false)}
      onProfile={() => navTo("profile")}
      onAccountSettings={() => navTo("account-settings")}
      onRecentFiles={() => navTo("recent-files")}
      onBilling={() => navTo("billing")}
      onNotifications={() => navTo("notifications")}
      onPrivacy={() => navTo("privacy")}
      onCompanySettings={() => navTo("company-settings")}
      onDownloadApp={() => navTo("download-app")}
      isWorkspaceAdmin={isWorkspaceAdmin}
      onWorkspaceSettings={() => navTo("workspace-settings")}
      onTeamMembers={() => navTo("team-members")}
      onDeveloperApi={() => navTo("developer-api")}
      onHelp={() => {
        setUserMenuOpen(false);
        setShowHelpPopup(true);
      }}
      onLogout={() => setLogoutConfirmOpen(true)}
    />
  );

  // DESKTOP SHELL: the horizontal bar is phone-only now, so the desktop sidebar keeps one
  // fixed door under the scrolling list — Get Started for a visitor, the account menu otherwise.
  // Office grey keeps the account row distinct from the white sidebar list.
  const accountCard = isSun ? "#E5E7EB" : "#2B2D34";
  const sidebarFooter = !authReady ? null : isLoggedIn ? (
    <button
      onClick={handleUserClick}
      title="Account menu"
      style={{
        display: "flex",
        alignItems: "center",
        gap: "8px",
        width: "100%",
        background: accountCard,
        border: `1px solid ${sideCardBorder}`,
        borderRadius: "10px",
        padding: "7px 10px",
        cursor: "pointer",
        color: sideText,
        fontFamily: "inherit",
        textAlign: "left",
      }}
    >
      {avatarUrl ? (
        <img
          src={avatarUrl}
          alt=""
          style={{
            width: "26px",
            height: "26px",
            borderRadius: "999px",
            objectFit: "cover",
            flexShrink: 0,
          }}
        />
      ) : (
        <span
          style={{
            width: "26px",
            height: "26px",
            borderRadius: "999px",
            background: "#7C3AED",
            color: "#FFFFFF",
            display: "grid",
            placeItems: "center",
            fontSize: "11px",
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          {(displayName || "Y").slice(0, 1).toUpperCase()}
        </span>
      )}
      <span
        style={{
          flex: 1,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          fontSize: "12.5px",
          fontWeight: 600,
        }}
      >
        {displayName || "Your account"}
      </span>
      <span style={{ color: sideMuted, fontSize: "10px" }}>▲</span>
    </button>
  ) : (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      <button
        onClick={() => setAuthView("signup")}
        style={{
          background: "#22D3EE",
          color: "#0B3A56",
          borderRadius: "999px",
          padding: "9px 16px",
          fontSize: "13.5px",
          fontWeight: 700,
          border: "none",
          cursor: "pointer",
          letterSpacing: "-0.01em",
          boxShadow:
            "0 0 0 1px rgba(34,211,238,0.5), 0 4px 16px rgba(34,211,238,0.35)",
        }}
      >
        Get Started
      </button>
      <button
        onClick={() => setAuthView("login")}
        style={{
          background: "transparent",
          border: `1px solid ${sideCardBorder}`,
          borderRadius: "999px",
          padding: "7px 16px",
          fontSize: "12px",
          fontWeight: 600,
          color: sideText,
          cursor: "pointer",
          fontFamily: "inherit",
        }}
      >
        Sign In
      </button>
    </div>
  );
  const withStickyCta = (inner: React.ReactNode) => (
    <div
      className="sidebarShell"
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
      }}
    >
      <div
        className="leftSidebarScroll"
        style={{
          flex: "1 1 auto",
          minHeight: 0,
          overflowY: "auto",
          overflowX: "hidden",
          overscrollBehaviorY: "contain",
          WebkitOverflowScrolling: "touch",
        }}
      >
        {inner}
      </div>
      {sidebarFooter ? (
        <div
          className="sidebarStickyFooter"
          style={{
            flexShrink: 0,
            borderTop: `1px solid ${sideCardBorder}`,
            background: sideBg,
            boxShadow: "0 -8px 18px rgba(0,0,0,0.05)",
            padding: "12px 16px",
          }}
        >
          {sidebarFooter}
        </div>
      ) : null}
    </div>
  );
  const sidebarContent = withStickyCta(
    <Sidebar
      isSun={true}
      sideText={sideText}
      sideMuted={sideMuted}
      sideFaint={sideFaint}
      sideCard={sideCard}
      sideCardBorder={sideCardBorder}
      setMobileMenuOpen={setMobileMenuOpen}
      accountType={accountType}
      setAccountType={setAccountType}
      setChat={setChat}
      freeOpen={freeOpen}
      setFreeOpen={setFreeOpen}
      proOpen={proOpen}
      setProOpen={setProOpen}
      handleToolClick={handleToolClick}
      goWorkspace={goWorkspace}
      navTo={navTo}
      sidebarRecentOpen={sidebarRecentOpen}
      setSidebarRecentOpen={setSidebarRecentOpen}
      activeTool={activeTool}
    />,
  );

  // Mobile drawers (left menu and Tools menu) invert the side panel: Sun = dark, Moon = light.
  // The desktop panels keep the palette above; only the phone versions read these.
  const mobileSideBg = isCanvasSun ? "#0F0F14" : "#FFFFFF";
  const mobileSideBorder = isCanvasSun ? "rgba(255,255,255,0.12)" : "#E5E7EB";
  const mobileSideText = isCanvasSun ? "#F9FAFB" : "#111111";
  const mobileSideMuted = isCanvasSun ? "#9CA3AF" : "#4B5563";
  const mobileSidebarContent = (
    <Sidebar
      isSun={!isCanvasSun}
      sideText={mobileSideText}
      sideMuted={mobileSideMuted}
      sideFaint={isCanvasSun ? "#6B7280" : "#6B7280"}
      sideCard={isCanvasSun ? "#1C1C22" : "#F3F4F6"}
      sideCardBorder={mobileSideBorder}
      setMobileMenuOpen={setMobileMenuOpen}
      accountType={accountType}
      setAccountType={setAccountType}
      setChat={setChat}
      freeOpen={freeOpen}
      setFreeOpen={setFreeOpen}
      proOpen={proOpen}
      setProOpen={setProOpen}
      handleToolClick={handleToolClick}
      goWorkspace={goWorkspace}
      navTo={navTo}
      sidebarRecentOpen={sidebarRecentOpen}
      setSidebarRecentOpen={setSidebarRecentOpen}
      activeTool={activeTool}
    />
  );
  return {
    userMenu,
    sidebarFooter,
    sidebarContent,
    mobileSideBg,
    mobileSideBorder,
    mobileSideText,
    mobileSideMuted,
    mobileSidebarContent,
    profilePending,
  };
}
