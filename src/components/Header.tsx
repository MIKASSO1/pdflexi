import { useEffect, useState } from "react";
import { themeForToggle } from "../ui/themeToggle.mjs";

interface HeaderProps {
  isSun: boolean;
  isCanvasSun: boolean;
  setTheme: (v: 'light' | 'dark') => void;
  headerBg: string;
  headerBorder: string;
  sideBg: string;
  sideBorder: string;
  sideText: string;
  sideMuted: string;
  isLoggedIn: boolean;
  userName?: string;
  userAvatar?: string | null;
  /** False while the stored session is still being restored — the auth slot stays empty so it never flashes "Sign In". */
  authReady?: boolean;
  onAuthRequest?: (mode: 'login' | 'signup') => void;
  view: string;
  handleUserClick: () => void;
  navTo: (v: 'homepage' | 'how' | 'plans' | 'privacy' | 'terms' | 'why-private') => void;
  userMenuOpen: boolean;
  setUserMenuOpen: (v: boolean) => void;
  setMobileMenuOpen: (v: boolean) => void;
  circleOpen: boolean;
  setCircleOpen: (v: boolean) => void;
  rightActive: string | null;
  setRightActive: (v: string | null) => void;
  rightHover: string | null;
  setRightHover: (v: string | null) => void;
  setShowHelpPopup: (v: boolean) => void;
  setShowSettingsPopup: (v: boolean) => void;
}

export default function Header({ isSun, isCanvasSun, setTheme, headerBg, headerBorder, sideBg, sideBorder, sideText, sideMuted, isLoggedIn, userName, userAvatar, authReady = true, onAuthRequest, view, handleUserClick, navTo, userMenuOpen, setUserMenuOpen, setMobileMenuOpen, circleOpen, setCircleOpen, rightActive, setRightActive, rightHover, setRightHover, setShowHelpPopup, setShowSettingsPopup }: HeaderProps) {
  const headerText = isCanvasSun ? '#FFFFFF' : '#1D4ED8';
  const displayName = (userName ?? '').trim() || 'Your account';
  const initial = displayName.charAt(0).toUpperCase() || 'U';
  const [bellOpen, setBellOpen] = useState(false);
  const [notifications, setNotifications] = useState<{ id: number; title: string; time: string; read: boolean }[]>([]);
  const unreadCount = notifications.filter((n) => !n.read).length;
  return (
    <div className="headerFixed siteTopBar" style={{ height: "57px", boxSizing: "border-box", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", padding: "0 16px", background: headerBg, borderBottom: `1px solid ${headerBorder}`, position: "fixed", top: 0, left: "280px", right: "56px", zIndex: 100, fontFamily: "'Inter',sans-serif", letterSpacing: "-0.01em" }}>
      <div style={{ display: "flex", alignItems: "center", flexShrink: 0 }}>
        <button onClick={() => { setCircleOpen(false); setMobileMenuOpen(true); }} aria-label="Menu" style={{ width: "40px", height: "40px", borderRadius: "8px", background: "transparent", border: "none", cursor: "pointer", display: "grid", placeItems: "center" }} className="hamburgerBtn">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={headerText} strokeWidth="1.5" strokeLinecap="round"><path d="M4 6h16" /><path d="M4 12h16" /><path d="M4 18h16" /></svg>
        </button>
      </div>
      <header style={{ display: "flex", gap: "28px", alignItems: "center", whiteSpace: "nowrap", flexShrink: 0, margin: "0 auto" }}>
        <button type="button" className="wsNav" onClick={() => navTo('homepage')} style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "13.5px", fontWeight: 600, fontFamily: "inherit", color: headerText, background: "none", border: "none", borderBottom: view === 'homepage' || view === 'workspace' ? `2px solid ${headerText}` : "2px solid transparent", cursor: "pointer", padding: "6px 0" }}>
          <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
          <span className="hideOnSmall">Workspace</span>
        </button>
        <button type="button" onClick={() => navTo('how')} className="hideOnSmall" style={{ fontSize: "13.5px", fontWeight: 500, fontFamily: "inherit", color: headerText, background: "none", border: "none", borderBottom: view === 'how' ? `2px solid ${headerText}` : "2px solid transparent", cursor: "pointer", padding: "6px 0" }}>How it works</button>
        <button type="button" onClick={() => navTo('plans')} className="hideOnSmall" style={{ fontSize: "13.5px", fontWeight: 500, fontFamily: "inherit", color: headerText, background: "none", border: "none", borderBottom: view === 'plans' ? `2px solid ${headerText}` : "2px solid transparent", cursor: "pointer", padding: "6px 0" }}>Plans</button>
      </header>
      <div style={{ display: "flex", gap: "20px", alignItems: "center", flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: "7px", cursor: "pointer", whiteSpace: "nowrap" }} className="hideOnSmall">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={headerText} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M2 12h20" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg>
          <span style={{ fontSize: "13.5px", fontWeight: 600, color: headerText }}>English</span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={headerText} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
        </div>
        {isLoggedIn ? (
          <>
            <div style={{ position: "relative", flexShrink: 0 }}>
              <button onClick={() => { setBellOpen((v) => !v); }} aria-label="Notifications" title="Notifications" style={{ width: "32px", height: "32px", borderRadius: "999px", background: "transparent", border: `1px solid ${headerBorder}`, cursor: "pointer", display: "grid", placeItems: "center", position: "relative" }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={headerText} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" /></svg>
                {unreadCount > 0 && (<span style={{ position: "absolute", top: "2px", right: "2px", width: "8px", height: "8px", borderRadius: "999px", background: "#EF4444", border: "2px solid white" }} />)}
              </button>
              {bellOpen && (
                <div style={{ position: "absolute", top: "40px", right: 0, width: "300px", background: "white", border: `1px solid ${headerBorder}`, borderRadius: "12px", padding: "8px", zIndex: 210, boxShadow: "0 20px 40px rgba(0,0,0,0.15)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 8px" }}>
                    <span style={{ fontSize: "13px", fontWeight: 700, color: '#111827' }}>Notifications</span>
                    {unreadCount > 0 && (<span onClick={() => setNotifications((list) => list.map((n) => ({ ...n, read: true })))} style={{ fontSize: "11px", fontWeight: 600, color: "#2563EB", cursor: "pointer" }}>Mark all read</span>)}
                  </div>
                  {notifications.length === 0 ? (
                    <div style={{ padding: "18px 8px", fontSize: "12px", color: '#6B7280', textAlign: "center" }}>No notifications yet</div>
                  ) : (
                    notifications.map((n) => (
                      <div key={n.id} style={{ padding: "8px", fontSize: "12px", color: '#111827', borderRadius: "8px", background: n.read ? "transparent" : "rgba(37,99,235,0.08)" }}>
                        <div style={{ fontWeight: 600 }}>{n.title}</div>
                        <div style={{ fontSize: "11px", color: '#6B7280', marginTop: "2px" }}>{n.time}</div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => { setBellOpen(false); handleUserClick(); }}
              aria-haspopup="menu"
              aria-expanded={userMenuOpen}
              aria-label={`Account menu for ${displayName}`}
              style={{ display: "flex", alignItems: "center", gap: "9px", background: "none", border: "none", padding: 0, cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit", borderRadius: "999px", flexShrink: 0 }}
            >
              {userAvatar ? (
                <img src={userAvatar} alt="" width={32} height={32} referrerPolicy="no-referrer" style={{ width: "32px", height: "32px", borderRadius: "999px", objectFit: "cover", flexShrink: 0, border: `1px solid ${headerBorder}` }} />
              ) : (
                <span style={{ width: "32px", height: "32px", borderRadius: "999px", background: "#2563EB", display: "grid", placeItems: "center", color: "white", fontWeight: 600, fontSize: "13px", flexShrink: 0 }}>{initial}</span>
              )}
            </button>
          </>
        ) : authReady ? (
          <>
            <button onClick={() => onAuthRequest?.("login")} className="signInControl" aria-label="Sign In" title="Sign In" style={{ color: isCanvasSun ? "#FFFFFF" : "#2563EB" }}>
              <svg className="signInIcon" width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4.5 20a7.5 7.5 0 0 1 15 0" /></svg>
              <span className="signInLabel" style={{ color: headerText }}>Sign In</span>
            </button>
          </>
        ) : null}
        {circleOpen && (<div onClick={() => setCircleOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 190, background: "transparent" }} />)}
        <div className="mobileCircleWrap" style={{ position: "relative", zIndex: 192, flexShrink: 0 }}>
          <button onClick={() => { setMobileMenuOpen(false); setCircleOpen(!circleOpen); }} aria-label="Tools" style={{ width: "34px", height: "34px", borderRadius: "999px", background: "#FFFFFF", border: "1.5px solid #2563EB", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "2.5px", flexShrink: 0, padding: 0 }}>
            <span style={{ width: "4px", height: "4px", borderRadius: "999px", background: "#2563EB" }} />
            <span style={{ width: "4px", height: "4px", borderRadius: "999px", background: "#2563EB" }} />
            <span style={{ width: "4px", height: "4px", borderRadius: "999px", background: "#2563EB" }} />
          </button>
          {circleOpen && (
            <div style={{ position: "absolute", top: "calc(100% + 8px)", right: 0, zIndex: 191, width: "180px", background: sideBg, border: `1px solid ${sideBorder}`, borderRadius: "14px", padding: "6px", boxShadow: "0 16px 40px rgba(0,0,0,0.25)", maxHeight: "calc(100vh - 70px)", overflowY: "auto" }}>
              <div style={{ padding: "2px 10px 4px", fontSize: "10px", letterSpacing: "0.08em", color: sideMuted, fontWeight: 700 }}>NAVIGATION</div>
              <button onClick={() => { navTo('how'); setCircleOpen(false); }} onMouseEnter={() => setRightHover('how')} onMouseLeave={() => setRightHover(null)} onTouchStart={() => setRightHover('how')} onTouchEnd={() => setRightHover(null)} style={{ display: "flex", alignItems: "center", gap: "10px", width: "100%", padding: "9px 10px", borderRadius: "10px", border: "none", background: (view === 'how' || rightHover === 'how') ? "#2563EB" + "1A" : "transparent", color: sideText, fontSize: "13px", fontWeight: 600, cursor: "pointer", textAlign: "left" }}><span style={{ display: "grid", placeItems: "center", width: "28px", height: "28px", borderRadius: "8px", background: (view === 'how' || rightHover === 'how') ? "#2563EB" + "1A" : "transparent", color: (view === 'how' || rightHover === 'how') ? "#2563EB" : isSun ? "#64748B" : "#94A3B8", flexShrink: 0 }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M12 16v-4" /><path d="M12 8h.01" /></svg></span>How it works</button>
              <button onClick={() => { navTo('plans'); setCircleOpen(false); }} onMouseEnter={() => setRightHover('plans')} onMouseLeave={() => setRightHover(null)} onTouchStart={() => setRightHover('plans')} onTouchEnd={() => setRightHover(null)} style={{ display: "flex", alignItems: "center", gap: "10px", width: "100%", padding: "9px 10px", borderRadius: "10px", border: "none", background: (view === 'plans' || rightHover === 'plans') ? "#7C3AED" + "1A" : "transparent", color: sideText, fontSize: "13px", fontWeight: 600, cursor: "pointer", textAlign: "left" }}><span style={{ display: "grid", placeItems: "center", width: "28px", height: "28px", borderRadius: "8px", background: (view === 'plans' || rightHover === 'plans') ? "#7C3AED" + "1A" : "transparent", color: (view === 'plans' || rightHover === 'plans') ? "#7C3AED" : isSun ? "#64748B" : "#94A3B8", flexShrink: 0 }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /></svg></span>Plans</button>
              <button onClick={() => { setRightActive('help'); setShowHelpPopup(true); setShowSettingsPopup(false); setCircleOpen(false); }} onMouseEnter={() => setRightHover('help')} onMouseLeave={() => setRightHover(null)} onTouchStart={() => setRightHover('help')} onTouchEnd={() => setRightHover(null)} style={{ display: "flex", alignItems: "center", gap: "10px", width: "100%", padding: "9px 10px", borderRadius: "10px", border: "none", background: (rightActive === 'help' || rightHover === 'help') ? "#06B6D4" + "1A" : "transparent", color: sideText, fontSize: "13px", fontWeight: 600, cursor: "pointer", textAlign: "left" }}><span style={{ display: "grid", placeItems: "center", width: "28px", height: "28px", borderRadius: "8px", background: (rightActive === 'help' || rightHover === 'help') ? "#06B6D4" + "1A" : "transparent", color: (rightActive === 'help' || rightHover === 'help') ? "#06B6D4" : isSun ? "#64748B" : "#94A3B8", flexShrink: 0 }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><path d="M12 17h.01" /></svg></span>Help</button>
              <div style={{ height: "1px", background: sideBorder, margin: "6px 10px" }} />
              <div style={{ padding: "2px 10px 4px", fontSize: "10px", letterSpacing: "0.08em", color: sideMuted, fontWeight: 700 }}>LANGUAGE</div>
              <button onClick={() => { setRightActive('settings'); setShowSettingsPopup(true); setUserMenuOpen(false); setShowHelpPopup(false); setCircleOpen(false); }} onMouseEnter={() => setRightHover('english')} onMouseLeave={() => setRightHover(null)} onTouchStart={() => setRightHover('english')} onTouchEnd={() => setRightHover(null)} style={{ display: "flex", alignItems: "center", gap: "10px", width: "100%", padding: "9px 10px", borderRadius: "10px", border: "none", background: (false || rightHover === 'english') ? "#059669" + "1A" : "transparent", color: sideText, fontSize: "13px", fontWeight: 600, cursor: "pointer", textAlign: "left" }}><span style={{ display: "grid", placeItems: "center", width: "28px", height: "28px", borderRadius: "8px", background: (false || rightHover === 'english') ? "#059669" + "1A" : "transparent", color: (false || rightHover === 'english') ? "#059669" : isSun ? "#64748B" : "#94A3B8", flexShrink: 0 }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="M2 12h20" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg></span>English</button>
              <div style={{ height: "1px", background: sideBorder, margin: "6px 10px" }} />
              <div style={{ padding: "2px 10px 4px", fontSize: "10px", letterSpacing: "0.08em", color: sideMuted, fontWeight: 700 }}>DISPLAY</div>
              <button onClick={() => { setTheme(themeForToggle(isSun)); setRightActive(isSun ? 'moon' : 'sun'); setCircleOpen(false); }} onMouseEnter={() => setRightHover('theme')} onMouseLeave={() => setRightHover(null)} onTouchStart={() => setRightHover('theme')} onTouchEnd={() => setRightHover(null)} style={{ display: "flex", alignItems: "center", gap: "10px", width: "100%", padding: "9px 10px", borderRadius: "10px", border: "none", background: rightHover === 'theme' ? (isSun ? "#6366F11A" : "#F59E0B1A") : "transparent", color: sideText, fontSize: "13px", fontWeight: 600, cursor: "pointer", textAlign: "left" }}>{isSun ? (<span style={{ display: "grid", placeItems: "center", width: "28px", height: "28px", borderRadius: "8px", background: rightHover === 'theme' ? "#6366F11A" : "transparent", color: rightHover === 'theme' ? "#6366F1" : isSun ? "#64748B" : "#94A3B8", flexShrink: 0 }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" /></svg></span>) : (<span style={{ display: "grid", placeItems: "center", width: "28px", height: "28px", borderRadius: "8px", background: rightHover === 'theme' ? "#F59E0B1A" : "transparent", color: rightHover === 'theme' ? "#F59E0B" : isSun ? "#64748B" : "#94A3B8", flexShrink: 0 }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" /></svg></span>)}{isSun ? "Moon" : "Sun"}</button>
              <div style={{ height: "1px", background: sideBorder, margin: "6px 10px" }} />
              <div style={{ padding: "2px 10px 4px", fontSize: "10px", letterSpacing: "0.08em", color: sideMuted, fontWeight: 700 }}>WORKSPACE</div>
              <button onClick={() => { setRightActive('private'); navTo('why-private'); setCircleOpen(false); }} onMouseEnter={() => setRightHover('private')} onMouseLeave={() => setRightHover(null)} onTouchStart={() => setRightHover('private')} onTouchEnd={() => setRightHover(null)} style={{ display: "flex", alignItems: "center", gap: "10px", width: "100%", padding: "9px 10px", borderRadius: "10px", border: "none", background: (rightActive === 'private' || rightHover === 'private') ? "#22C55E" + "1A" : "transparent", color: sideText, fontSize: "13px", fontWeight: 600, cursor: "pointer", textAlign: "left" }}><span style={{ display: "grid", placeItems: "center", width: "28px", height: "28px", borderRadius: "8px", background: (rightActive === 'private' || rightHover === 'private') ? "#22C55E" + "1A" : "transparent", color: (rightActive === 'private' || rightHover === 'private') ? "#22C55E" : isSun ? "#64748B" : "#94A3B8", flexShrink: 0 }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" /><path d="m9 12 2 2 4-4" /></svg></span>Private Mode</button>
              <button onClick={() => { setRightActive('quick'); setCircleOpen(false); }} onMouseEnter={() => setRightHover('quick')} onMouseLeave={() => setRightHover(null)} onTouchStart={() => setRightHover('quick')} onTouchEnd={() => setRightHover(null)} style={{ display: "flex", alignItems: "center", gap: "10px", width: "100%", padding: "9px 10px", borderRadius: "10px", border: "none", background: (rightActive === 'quick' || rightHover === 'quick') ? "#F59E0B" + "1A" : "transparent", color: sideText, fontSize: "13px", fontWeight: 600, cursor: "pointer", textAlign: "left" }}><span style={{ display: "grid", placeItems: "center", width: "28px", height: "28px", borderRadius: "8px", background: (rightActive === 'quick' || rightHover === 'quick') ? "#F59E0B" + "1A" : "transparent", color: (rightActive === 'quick' || rightHover === 'quick') ? "#F59E0B" : isSun ? "#64748B" : "#94A3B8", flexShrink: 0 }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" /></svg></span>Quick Mode</button>
              <button onClick={() => { setRightActive('invite'); setCircleOpen(false); }} onMouseEnter={() => setRightHover('invite')} onMouseLeave={() => setRightHover(null)} onTouchStart={() => setRightHover('invite')} onTouchEnd={() => setRightHover(null)} style={{ display: "flex", alignItems: "center", gap: "10px", width: "100%", padding: "9px 10px", borderRadius: "10px", border: "none", background: (rightActive === 'invite' || rightHover === 'invite') ? "#7C3AED" + "1A" : "transparent", color: sideText, fontSize: "13px", fontWeight: 600, cursor: "pointer", textAlign: "left" }}><span style={{ display: "grid", placeItems: "center", width: "28px", height: "28px", borderRadius: "8px", background: (rightActive === 'invite' || rightHover === 'invite') ? "#7C3AED" + "1A" : "transparent", color: (rightActive === 'invite' || rightHover === 'invite') ? "#7C3AED" : isSun ? "#64748B" : "#94A3B8", flexShrink: 0 }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M19 8v6" /><path d="M22 11h-6" /></svg></span>Invite</button>
              <button onClick={() => { setRightActive('settings'); setShowSettingsPopup(true); setUserMenuOpen(false); setShowHelpPopup(false); setCircleOpen(false); }} onMouseEnter={() => setRightHover('settings')} onMouseLeave={() => setRightHover(null)} onTouchStart={() => setRightHover('settings')} onTouchEnd={() => setRightHover(null)} style={{ display: "flex", alignItems: "center", gap: "10px", width: "100%", padding: "9px 10px", borderRadius: "10px", border: "none", background: (rightActive === 'settings' || rightHover === 'settings') ? "#2563EB" + "1A" : "transparent", color: sideText, fontSize: "13px", fontWeight: 600, cursor: "pointer", textAlign: "left" }}><span style={{ display: "grid", placeItems: "center", width: "28px", height: "28px", borderRadius: "8px", background: (rightActive === 'settings' || rightHover === 'settings') ? "#2563EB" + "1A" : "transparent", color: (rightActive === 'settings' || rightHover === 'settings') ? "#2563EB" : isSun ? "#64748B" : "#94A3B8", flexShrink: 0 }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></svg></span>Settings</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface UserMenuProps {
  userMenuOpen: boolean;
  setUserMenuOpen: (v: boolean) => void;
  isSun: boolean;
  sideText: string;
  sideMuted: string;
  sideCard: string;
  sideCardBorder: string;
  /** The signed-in account, read from the Supabase session and profile row. */
  name?: string | null;
  email?: string | null;
  plan?: string | null;
  unread: number;
  fileCount: number;
  onClose: () => void;
  onProfile: () => void;
  onAccountSettings: () => void;
  onRecentFiles: () => void;
  onBilling: () => void;
  onNotifications: () => void;
  onPrivacy: () => void;
  onCompanySettings: () => void;
  onDownloadApp: () => void;
  /** "enterprise" for a company account: the menu carries the company section and badge. */
  accountType?: string | null;
  /** The profile row for this session has not been read yet: show nothing type-specific. */
  profilePending?: boolean;
  /** A session whose profile row is missing: the menu offers the unfinished steps. */
  onFinishSetup?: () => void;
  /** Enterprise workspace admins only: the WORKSPACE section of the menu. */
  isWorkspaceAdmin?: boolean;
  onWorkspaceSettings?: () => void;
  onTeamMembers?: () => void;
  onDeveloperApi?: () => void;
  onHelp?: () => void;
  onLogout: () => void;
}

// Desktop has a fixed 280px sidebar, so the account menu belongs beside it — bottom-left of
// the content column, level with the account row that opens it — instead of over the page.
// Below 1100px the sidebar is a drawer and the account icon rides the phone bar, so the
// menu keeps its top-right anchor there.
const DESKTOP_SIDEBAR_QUERY = "(min-width: 1101px)";

function useDesktopSidebar() {
  const [desktop, setDesktop] = useState(
    () => typeof window !== "undefined" && window.matchMedia(DESKTOP_SIDEBAR_QUERY).matches,
  );
  useEffect(() => {
    const query = window.matchMedia(DESKTOP_SIDEBAR_QUERY);
    const sync = () => setDesktop(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return desktop;
}

export function UserMenu({ userMenuOpen, sideText, sideMuted, sideCardBorder, isSun, name, email, plan, unread, fileCount, onClose, onProfile, onAccountSettings, onRecentFiles, onNotifications, onCompanySettings, onDownloadApp, accountType, profilePending = false, onFinishSetup, onWorkspaceSettings, onHelp, onLogout }: UserMenuProps) {
  const desktopSidebar = useDesktopSidebar();
  if (!userMenuOpen) return null;
  const itemStyle: React.CSSProperties = { padding: "8px 10px", fontSize: "12px", color: sideText, cursor: "pointer", borderRadius: "6px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", background: "none", border: "none", width: "100%", fontFamily: "inherit", textAlign: "left" };
  const run = (action: () => void) => { onClose(); action(); };
  const planLabels: Record<string, string> = { free: "Free", core: "Core", professional: "Professional", enterprise: "Enterprise" };
  // The badge follows the account type, not the paid plan: a company account reads
  // Enterprise while its credits and billing stay on the real plan.
  const isCompanyAccount = accountType === "enterprise";
  // No profile row yet is not a free account: say so instead of showing a plan the
  // visitor never chose, and offer the unfinished steps from here. A row that is still
  // being read is not "incomplete" either: the menu waits without a badge.
  const setupIncomplete = plan === null && !profilePending;
  const planLabel = setupIncomplete ? "Setup incomplete" : isCompanyAccount ? "Enterprise" : planLabels[plan ?? "free"] ?? "Free";
  const isEnterprise = !setupIncomplete && (plan === "enterprise" || isCompanyAccount);
  return (
    <>
      <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "transparent", zIndex: 199 }} />
      <div role="menu" aria-label="Account" style={{ position: "fixed", ...(desktopSidebar ? { left: "288px", bottom: "16px", top: "auto", right: "auto" } : { right: "16px", top: "65px", left: "auto", bottom: "auto" }), width: "292px", maxHeight: "calc(100vh - 32px)", overflowY: "auto", overflowX: "hidden", background: isSun ? '#FFFFFF' : '#1A1A24', border: `1px solid ${sideCardBorder}`, borderRadius: "16px", padding: "6px", zIndex: 200, boxShadow: isSun ? "0 20px 40px rgba(0,0,0,0.15)" : "0 20px 40px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.05)" }}>
        <div style={{ padding: "10px", borderBottom: `1px solid ${sideCardBorder}`, marginBottom: "4px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: "13px", fontWeight: 600, color: sideText, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name || "Your account"}</div>
            <div style={{ fontSize: "11px", color: sideMuted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{email || "—"}</div>
          </div>
          {!profilePending && (
            <span style={{ fontSize: "11px", fontWeight: 700, color: isEnterprise ? (isSun ? "#111" : "#F3F4F6") : plan === "professional" ? (isSun ? "#1E40AF" : "#BFDBFE") : plan === "core" ? (isSun ? "#3730A3" : "#C7D2FE") : (isSun ? "#6D28D9" : "#C4B5FD"), background: isEnterprise ? (isSun ? "#F3F4F6" : "rgba(243,244,246,0.14)") : plan === "professional" ? (isSun ? "#EFF6FF" : "rgba(59,130,246,0.22)") : plan === "core" ? (isSun ? "#EEF2FF" : "rgba(99,102,241,0.24)") : (isSun ? "rgba(124,58,237,0.1)" : "rgba(124,58,237,0.3)"), padding: "3px 8px", borderRadius: "999px", whiteSpace: "nowrap" }}>{planLabel}</span>
          )}
        </div>
        {setupIncomplete && onFinishSetup && (
          <button type="button" role="menuitem" onClick={() => run(onFinishSetup)} style={itemStyle}>
            <span>Finish account setup</span>
            
          </button>
        )}
        {/* Two menus, not one list with items added: a company account gets the company
            entries instead of the personal ones, so nothing overlaps. */}
        {profilePending || plan === null ? (
          <>
            {/* No profile row yet (still loading, or the write never landed): only the
                entries both account types share. The type-specific list waits. */}
            <button type="button" role="menuitem" onClick={() => run(onRecentFiles)} style={itemStyle}><span>📁 My Recent Files</span>{typeof fileCount === "number" && fileCount > 0 ? <span style={{ fontSize: "10px", color: sideMuted }}>{fileCount}</span> : null}</button>
            <button type="button" role="menuitem" onClick={() => run(onNotifications)} style={itemStyle}>
              <span>🔔 Notifications</span>
              {unread > 0 ? <span style={{ fontSize: "10px", background: "#7C3AED", color: "white", padding: "2px 6px", borderRadius: "999px" }}>{unread}</span> : null}
            </button>
            <button type="button" role="menuitem" onClick={() => run(onDownloadApp)} style={itemStyle}><span>⬇ Download App</span></button>
          </>
        ) : isCompanyAccount ? (
          <>
            <button type="button" role="menuitem" onClick={() => run(onCompanySettings)} style={itemStyle}><span>🏢 Company Settings</span></button>
            <button type="button" role="menuitem" onClick={() => run(() => onWorkspaceSettings?.())} style={itemStyle}><span>🗂 Workspace Settings</span></button>
            <button type="button" role="menuitem" onClick={() => run(onRecentFiles)} style={itemStyle}><span>📁 My Recent Files</span>{typeof fileCount === "number" && fileCount > 0 ? <span style={{ fontSize: "10px", color: sideMuted }}>{fileCount}</span> : null}</button>
            <button type="button" role="menuitem" onClick={() => run(onNotifications)} style={itemStyle}>
              <span>🔔 Notifications</span>
              {unread > 0 ? <span style={{ fontSize: "10px", background: "#7C3AED", color: "white", padding: "2px 6px", borderRadius: "999px" }}>{unread}</span> : null}
            </button>
            <button type="button" role="menuitem" onClick={() => run(onDownloadApp)} style={itemStyle}><span>⬇ Download App</span></button>
            <a role="menuitem" href="mailto:support@pdflexi.com?subject=Priority%20support" onClick={onClose} style={{ ...itemStyle, textDecoration: "none" }}><span>🎧 Priority Support</span></a>
          </>
        ) : (
          <>
            <button type="button" role="menuitem" onClick={() => run(onProfile)} style={itemStyle}><span>👤 My Profile</span></button>
            <button type="button" role="menuitem" onClick={() => run(onAccountSettings)} style={itemStyle}><span>⚙ Account Settings</span></button>
            <button type="button" role="menuitem" onClick={() => run(onRecentFiles)} style={itemStyle}><span>📁 My Recent Files</span>{typeof fileCount === "number" && fileCount > 0 ? <span style={{ fontSize: "10px", color: sideMuted }}>{fileCount}</span> : null}</button>
            <button type="button" role="menuitem" onClick={() => run(onNotifications)} style={itemStyle}>
              <span>🔔 Notifications</span>
              {unread > 0 ? <span style={{ fontSize: "10px", background: "#7C3AED", color: "white", padding: "2px 6px", borderRadius: "999px" }}>{unread}</span> : null}
            </button>
            <button type="button" role="menuitem" onClick={() => run(onDownloadApp)} style={itemStyle}><span>⬇ Download App</span></button>
            <button type="button" role="menuitem" onClick={() => run(() => onHelp?.())} style={itemStyle}><span>💬 Help &amp; Support</span></button>
          </>
        )}
        <button type="button" role="menuitem" onClick={() => { onClose(); onLogout(); }} style={{ ...itemStyle, color: "#F87171", borderTop: `1px solid ${sideCardBorder}`, marginTop: "4px" }}>🚪 Log out</button>
      </div>
    </>
  );
}
