import React from "react";
import Header from "../../components/Header";
import type { ShellElementsInput } from "./shellTypes";
import { buildSidebarElements } from "./sidebarElements";
import { buildShellOverlays } from "./shellOverlays";

export type ShellElements = ReturnType<typeof buildShellElements>;

// Everything the site chrome is made of: header, sidebar column, right rail, user
// menu, footer, the plans sheet, the auth sheet and the log-out confirmation.
export function buildShellElements(input: ShellElementsInput) {
  const {
    view,
    theme,
    chrome,
    flow,
    auth,
    isLoggedIn,
    navTo,
    handleUserClick,
  } = input;
  const { displayName, avatarUrl, ready: authReady } = auth;
  const { setAuthView } = flow;
  const {
    setUserMenuOpen,
    setMobileMenuOpen,
    circleOpen,
    setCircleOpen,
    rightActive,
    setRightActive,
    rightHover,
    setRightHover,
    setShowHelpPopup,
    setShowSettingsPopup,
  } = chrome;
  const {
    isSun,
    isCanvasSun,
    headerBg,
    headerBorder,
    sideBg,
    sideBorder,
    middleMuted,
  } = theme.palette;
  const { setTheme } = theme;

  const mobileAdCard = (
    <div
      className="mobileOnlyAd"
      key="ad-in-tools"
      style={{
        background: "white",
        borderRadius: "16px",
        padding: "16px",
        flexDirection: "column",
        gap: "10px",
        border: "1px solid #E5E7EB",
      }}
    >
      <span
        style={{
          fontSize: "9px",
          color: "#6B7280",
          border: "1px solid #E5E7EB",
          padding: "2px 5px",
          borderRadius: "4px",
          width: "fit-content",
        }}
      >
        Ad
      </span>
      <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
        <div
          style={{
            width: "48px",
            height: "48px",
            background: "linear-gradient(135deg,#7C3AED,#EC4899)",
            borderRadius: "10px",
            display: "grid",
            placeItems: "center",
            fontSize: "22px",
            flexShrink: 0,
          }}
        >
          📦
        </div>
        <div>
          <div style={{ fontSize: "13px", fontWeight: 700, color: "#111" }}>
            Merge, Split &amp; Compress PDFs in 1 Click
          </div>
          <div style={{ fontSize: "11px", color: "#6B7280" }}>
            Trusted by 2M+ users • 100% Free to try
          </div>
        </div>
      </div>
      <button
        style={{
          background: "#2563EB",
          color: "white",
          border: "none",
          borderRadius: "999px",
          padding: "8px 16px",
          fontSize: "12px",
          fontWeight: 700,
          cursor: "pointer",
          width: "fit-content",
        }}
      >
        Try Free →
      </button>
    </div>
  );

  const sidebar = buildSidebarElements(input);
  const { mobileSideBg, mobileSideBorder, mobileSideText, mobileSideMuted } =
    sidebar;

  const header = (
    <Header
      isSun={isSun}
      isCanvasSun={isCanvasSun}
      setTheme={setTheme}
      headerBg={headerBg}
      headerBorder={headerBorder}
      sideBg={mobileSideBg}
      sideBorder={mobileSideBorder}
      sideText={mobileSideText}
      sideMuted={mobileSideMuted}
      isLoggedIn={isLoggedIn}
      authReady={authReady}
      userName={displayName ?? undefined}
      userAvatar={avatarUrl}
      onAuthRequest={setAuthView}
      view={view}
      handleUserClick={handleUserClick}
      navTo={navTo}
      userMenuOpen={chrome.userMenuOpen}
      setUserMenuOpen={setUserMenuOpen}
      setMobileMenuOpen={setMobileMenuOpen}
      circleOpen={circleOpen}
      setCircleOpen={setCircleOpen}
      rightActive={rightActive}
      setRightActive={setRightActive}
      rightHover={rightHover}
      setRightHover={setRightHover}
      setShowHelpPopup={setShowHelpPopup}
      setShowSettingsPopup={setShowSettingsPopup}
    />
  );

  const footer = (
    <div
      style={{
        textAlign: "center",
        padding: "0 0 16px",
        fontSize: "11px",
        color: middleMuted,
      }}
    >
      PDFlexi © 2026 •{" "}
      <span
        onClick={() => navTo("privacy")}
        style={{ cursor: "pointer", textDecoration: "underline" }}
      >
        Privacy
      </span>{" "}
      •{" "}
      <span
        onClick={() => navTo("terms")}
        style={{ cursor: "pointer", textDecoration: "underline" }}
      >
        Terms
      </span>
    </div>
  );

  const leftSidebarStyle: React.CSSProperties = {
    width: "280px",
    background: sideBg,
    borderRight: `1px solid ${sideBorder}`,
    flexDirection: "column",
    position: "fixed",
    top: 0,
    left: 0,
    bottom: 0,
    height: "100vh",
    minHeight: 0,
    overflow: "hidden",
    overflowX: "hidden",
    overscrollBehaviorY: "contain",
    flexShrink: 0,
    display: "flex",
    zIndex: 90,
  };

  const overlays = buildShellOverlays({
    ...input,
    header,
    sidebarContent: sidebar.sidebarContent,
    userMenu: sidebar.userMenu,
    leftSidebarStyle,
  });

  return {
    mobileAdCard,
    userMenu: sidebar.userMenu,
    sidebarContent: sidebar.sidebarContent,
    mobileSidebarContent: sidebar.mobileSidebarContent,
    mobileSideBg,
    mobileSideBorder,
    mobileSideText,
    mobileSideMuted,
    header,
    footer,
    leftSidebarStyle,
    rightBar: overlays.rightBar,
    pageProps: overlays.pageProps,
    plansModal: overlays.plansModal,
    authModal: overlays.authModal,
    behind: overlays.behind,
    logoutConfirm: overlays.logoutConfirm,
  };
}
