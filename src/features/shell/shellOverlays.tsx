import React from "react";
import AuthModal from "../auth/AuthModal";
import { PlansPage } from "../pages/StaticPages";
import { RightBar } from "./RightBar";
import type { ShellElementsInput } from "./shellTypes";

export type OverlayInput = ShellElementsInput & {
  header: React.ReactElement;
  sidebarContent: React.ReactElement;
  userMenu: React.ReactElement;
  leftSidebarStyle: React.CSSProperties;
};

// The right rail and the three sheets that float over the page: plans, auth and
// the log-out confirmation. None of them owns state; the shell hands it in.
export function buildShellOverlays(input: OverlayInput) {
  const {
    view,
    baseView,
    lastPageViewRef,
    theme,
    chrome,
    flow,
    auth,
    navTo,
    navigateHomepage,
    header,
    sidebarContent,
    userMenu,
    leftSidebarStyle,
  } = input;
  const { session, status: authStatus } = auth;
  const { authView, setAuthView, profileEdit, setProfileEdit } = flow;
  const {
    setUserMenuOpen,
    logoutConfirmOpen,
    setLogoutConfirmOpen,
    rightActive,
    setRightActive,
    rightHover,
    setRightHover,
    showHelpPopup,
    setShowHelpPopup,
    showSettingsPopup,
    setShowSettingsPopup,
    settingsLang,
    setSettingsLang,
    settingsNotifications,
    setSettingsNotifications,
    copiedEmail,
    setCopiedEmail,
    mobileMenuOpen,
    setMobileMenuOpen,
  } = chrome;
  const { theme: activeTheme, setTheme } = theme;
  const {
    isSun,
    isCanvasSun,
    outerBg,
    sideBg,
    sideBorder,
    sideText,
    sideMuted,
    sideCardBorder,
    middleBg,
    middleText,
    middleMuted,
    middleCard,
    middleCardBorder,
  } = theme.palette;
  const isLight = activeTheme === "light";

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
  const pageProps = {
    view: baseView as typeof view,
    isSun: isCanvasSun,
    isLight,
    outerBg,
    middleBg,
    middleText,
    middleMuted,
    middleCard,
    middleCardBorder,
    sideBg,
    header,
    sidebarContent,
    rightBar,
    userMenu,
    leftSidebarStyle,
    mobileMenuOpen,
    setMobileMenuOpen,
    navTo,
    setRightActive,
    setShowHelpPopup,
  };
  const plansModal =
    view === "plans" ? (
      <PlansPage
        {...pageProps}
        view="plans"
        onClosePlans={() => navTo(lastPageViewRef.current)}
      />
    ) : null;
  // AUTH: sign-in sheet over whatever page is open; the same sheet continues
  // into onboarding stages while the account is incomplete. With a session it also
  // opens as the profile editor from the header menu.
  const closeAuth = () => {
    if (profileEdit) setProfileEdit(false);
    else setAuthView(null);
  };
  const authModal =
    authStatus === "loading" &&
    (authView !== null || profileEdit) ? null : !session ? (
      authView === null ? null : (
        <AuthModal initialMode={authView} onClose={closeAuth} />
      )
    ) : authView !== null || profileEdit ? (
      <AuthModal
        key={profileEdit ? "profile-edit" : "onboarding"}
        initialMode={authView ?? "login"}
        forceOnboarding={profileEdit}
        onClose={closeAuth}
      />
    ) : null;
  // The site behind the plans modal is decorative while it is open: no clicks, hidden from screen readers.
  const behind = (node: React.ReactElement) =>
    plansModal ? (
      <div aria-hidden="true" style={{ pointerEvents: "none" }}>
        {node}
      </div>
    ) : (
      node
    );

  const logoutConfirm = logoutConfirmOpen && (
    <div
      onClick={() => setLogoutConfirmOpen(false)}
      role="presentation"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.6)",
        zIndex: 400,
        display: "grid",
        placeItems: "center",
        padding: "20px",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Confirm log out"
        style={{
          background: isSun ? "#FFFFFF" : "#1A1A24",
          border: `1px solid ${sideCardBorder}`,
          borderRadius: "14px",
          padding: "22px",
          width: "100%",
          maxWidth: "360px",
          display: "grid",
          gap: "12px",
          color: sideText,
          fontFamily: "inherit",
        }}
      >
        <p style={{ margin: 0, fontSize: "15px", fontWeight: 700 }}>
          Are you sure you want to log out?
        </p>
        <p style={{ margin: 0, fontSize: "12.5px", color: sideMuted }}>
          You will need to sign in again to reach your files and credits.
        </p>
        <div
          style={{ display: "flex", gap: "10px", justifyContent: "flex-end" }}
        >
          <button
            type="button"
            onClick={() => setLogoutConfirmOpen(false)}
            style={{
              background: "transparent",
              border: `1px solid ${sideCardBorder}`,
              borderRadius: "9px",
              color: sideText,
              cursor: "pointer",
              fontFamily: "inherit",
              fontSize: "13px",
              fontWeight: 600,
              padding: "10px 16px",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={async () => {
              setLogoutConfirmOpen(false);
              setProfileEdit(false);
              setAuthView(null);
              await auth.signOut();
              navigateHomepage();
            }}
            style={{
              background: "#7F1D1D",
              border: "none",
              borderRadius: "9px",
              color: "#FFFFFF",
              cursor: "pointer",
              fontFamily: "inherit",
              fontSize: "13px",
              fontWeight: 600,
              padding: "10px 16px",
            }}
          >
            Log out
          </button>
        </div>
      </div>
    </div>
  );

  return { rightBar, pageProps, plansModal, authModal, behind, logoutConfirm };
}
