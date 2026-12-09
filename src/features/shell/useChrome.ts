import { useState } from "react";

// Menus, popups and the settings sheet: the chrome's open/closed state, nothing else.
// Each flag is independent, exactly as it was inside the shell.
export function useChrome() {
  const [userMenuOpen, setUserMenuOpen] = useState(false); // مغلوق عند فتح الموقع - يفتحه المستخدم بيده
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [circleOpen, setCircleOpen] = useState(false);
  const [sidebarRecentOpen, setSidebarRecentOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showHelpPopup, setShowHelpPopup] = useState(false);
  const [showSettingsPopup, setShowSettingsPopup] = useState(false);
  const [settingsLang, setSettingsLang] = useState("English");
  const [settingsNotifications, setSettingsNotifications] = useState(true);
  const [rightActive, setRightActive] = useState<string | null>(null);
  const [rightHover, setRightHover] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  return {
    userMenuOpen,
    setUserMenuOpen,
    logoutConfirmOpen,
    setLogoutConfirmOpen,
    circleOpen,
    setCircleOpen,
    sidebarRecentOpen,
    setSidebarRecentOpen,
    mobileMenuOpen,
    setMobileMenuOpen,
    showHelpPopup,
    setShowHelpPopup,
    showSettingsPopup,
    setShowSettingsPopup,
    settingsLang,
    setSettingsLang,
    settingsNotifications,
    setSettingsNotifications,
    rightActive,
    setRightActive,
    rightHover,
    setRightHover,
    copiedEmail,
    setCopiedEmail,
  };
}

export type ChromeState = ReturnType<typeof useChrome>;
