import { useMemo, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  Bell,
  BookOpen,
  Calendar,
  CircleDollarSign,
  FileText,
  Gift,
  Globe,
  Home,
  LayoutGrid,
  MessageCircle,
  Plug,
  PlugZap,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
  UserRound,
  Wallet,
} from "lucide-react";
import type { ViewName } from "../../../app/router";

/** Palette taken from the reference screen: near-black shell with one purple accent. */
export const S = {
  page: "#08080A",
  rail: "#0A0A0C",
  panel: "#0E0E11",
  card: "#121216",
  cardHead: "#15151A",
  border: "#232328",
  divider: "#1E1E23",
  text: "#F4F4F5",
  muted: "#9A9AA4",
  faint: "#8B8B95",
  accent: "#6C4BF6",
  input: "#0F0F13",
  okBg: "rgba(52,211,153,0.14)",
  okText: "#3DDC97",
} as const;

type NavItem = { label: string; icon: ReactNode; target: ViewName | null };

const iconProps = { size: 16, strokeWidth: 1.8 } as const;

export const FRAME_CSS = `
  .sfNavItem:hover:not(:disabled) { background: rgba(255,255,255,0.05); }
  .sfNavItem[data-active="true"]:hover { background: ${S.accent}; }
  .sfSearch:focus-within { border-color: ${S.accent} !important; }
  @media (max-width: 1100px) { .sfRail { display: none !important; } }
  @media (max-width: 900px) {
    .sfPanel { display: none !important; }
    .sfContent { padding: 20px 16px 48px !important; }
  }
`;

export function SettingsFrame({
  active,
  initial,
  teamTarget,
  onBack,
  onNavigate,
  children,
}: {
  active: string;
  initial: string;
  teamTarget: ViewName | null;
  onBack: () => void;
  onNavigate: (view: ViewName) => void;
  children: ReactNode;
}) {
  const [query, setQuery] = useState("");

  const settingsItems = useMemo<NavItem[]>(
    () => [
      {
        label: "General",
        icon: <BookOpen {...iconProps} />,
        target: "account-settings",
      },
      {
        label: "Account",
        icon: <UserRound {...iconProps} />,
        target: "profile",
      },
      {
        label: "Security",
        icon: <ShieldCheck {...iconProps} />,
        target: "account-settings",
      },
      { label: "Billing", icon: <Wallet {...iconProps} />, target: "billing" },
      {
        label: "Credits",
        icon: <CircleDollarSign {...iconProps} />,
        target: null,
      },
      {
        label: "Team & workspaces",
        icon: <Users {...iconProps} />,
        target: teamTarget,
      },
      {
        label: "Notifications",
        icon: <Bell {...iconProps} />,
        target: "notifications",
      },
      { label: "Referrals", icon: <Gift {...iconProps} />, target: null },
    ],
    [teamTarget],
  );

  const customizeItems = useMemo<NavItem[]>(
    () => [
      { label: "Skills", icon: <Sparkles {...iconProps} />, target: null },
      { label: "Connectors", icon: <Plug {...iconProps} />, target: null },
      { label: "Memory", icon: <PlugZap {...iconProps} />, target: null },
    ],
    [],
  );

  const filtered = (items: NavItem[]) => {
    const q = query.trim().toLowerCase();
    return q
      ? items.filter((item) => item.label.toLowerCase().includes(q))
      : items;
  };

  const renderItem = (item: NavItem) => {
    const isActive = item.label.toLowerCase() === active.toLowerCase();
    return (
      <button
        key={item.label}
        type="button"
        className="sfNavItem"
        data-active={isActive}
        aria-current={isActive ? "page" : undefined}
        disabled={!item.target}
        onClick={() => item.target && onNavigate(item.target)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: "10px",
          width: "100%",
          padding: "9px 10px",
          marginBottom: "2px",
          borderRadius: "9px",
          border: "none",
          background: isActive ? S.accent : "transparent",
          color: isActive ? "#FFFFFF" : item.target ? "#C9C9D2" : S.faint,
          boxShadow: isActive ? "0 6px 18px rgba(108,75,246,0.35)" : "none",
          fontFamily: "inherit",
          fontSize: "13px",
          fontWeight: isActive ? 600 : 500,
          textAlign: "left",
          cursor: item.target ? "pointer" : "default",
        }}
      >
        <span style={{ display: "inline-flex" }}>{item.icon}</span>
        {item.label}
      </button>
    );
  };

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        background: S.page,
        color: S.text,
        fontFamily: "Inter, system-ui, sans-serif",
      }}
    >
      <style>{FRAME_CSS}</style>

      <nav
        className="sfRail"
        aria-label="App"
        style={{
          width: "60px",
          flex: "0 0 60px",
          background: S.rail,
          borderRight: `1px solid ${S.divider}`,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "4px",
          padding: "12px 0",
        }}
      >
        <button
          type="button"
          onClick={onBack}
          title="Back to the site"
          aria-label="Back to the site"
          style={railButton}
        >
          <span style={logoMark} />
        </button>
        <div style={{ ...railTile, background: "#1E7F5C", color: "#D7FBE9" }}>
          {initial}
        </div>
        {[
          <Home key="h" {...iconProps} />,
          <LayoutGrid key="g" {...iconProps} />,
          <FileText key="f" {...iconProps} />,
          <MessageCircle key="m" {...iconProps} />,
          <Calendar key="c" {...iconProps} />,
          <Send key="s" {...iconProps} />,
          <Globe key="w" {...iconProps} />,
        ].map((icon, index) => (
          <span key={index} style={railIcon}>
            {icon}
          </span>
        ))}
        <div style={{ flex: 1 }} />
        <div style={{ ...railTile, background: "#2A1930", color: "#E879F9" }}>
          <Sparkles size={16} />
        </div>
        <div style={{ ...railTile, background: S.input, color: S.muted }}>
          <Globe size={16} />
        </div>
        <div style={{ ...railTile, background: "#E8622C", color: "#FFFFFF" }}>
          {initial}
        </div>
      </nav>

      <aside
        className="sfPanel"
        style={{
          width: "250px",
          flex: "0 0 250px",
          background: S.panel,
          borderRight: `1px solid ${S.divider}`,
          padding: "16px 14px",
        }}
      >
        <p style={{ margin: "0 0 14px", fontSize: "15px", fontWeight: 700 }}>
          Settings
        </p>
        <label
          className="sfSearch"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            background: S.input,
            border: `1px solid ${S.border}`,
            borderRadius: "9px",
            padding: "0 10px",
            height: "34px",
            marginBottom: "16px",
          }}
        >
          <Search size={14} color={S.muted} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search settings"
            aria-label="Search settings"
            style={{
              flex: 1,
              minWidth: 0,
              background: "transparent",
              border: "none",
              outline: "none",
              color: S.text,
              fontFamily: "inherit",
              fontSize: "12.5px",
            }}
          />
        </label>
        <p style={groupLabel}>Settings</p>
        {filtered(settingsItems).map(renderItem)}
        <p style={{ ...groupLabel, marginTop: "18px" }}>Customize</p>
        {filtered(customizeItems).map(renderItem)}
      </aside>

      <main
        className="sfContent"
        style={{ flex: 1, minWidth: 0, padding: "34px 24px 64px" }}
      >
        <div style={{ maxWidth: "705px", margin: "0 auto" }}>{children}</div>
      </main>
    </div>
  );
}

const railButton: CSSProperties = {
  width: "36px",
  height: "36px",
  display: "grid",
  placeItems: "center",
  background: "transparent",
  border: "none",
  cursor: "pointer",
  padding: 0,
};

const logoMark: CSSProperties = {
  width: "22px",
  height: "22px",
  borderRadius: "7px",
  background: "linear-gradient(135deg, #6C4BF6, #A855F7)",
  display: "block",
};

const railTile: CSSProperties = {
  width: "34px",
  height: "34px",
  borderRadius: "9px",
  display: "grid",
  placeItems: "center",
  fontSize: "13px",
  fontWeight: 700,
};

const railIcon: CSSProperties = {
  width: "34px",
  height: "34px",
  borderRadius: "9px",
  display: "grid",
  placeItems: "center",
  color: S.muted,
};

const groupLabel: CSSProperties = {
  margin: "0 0 6px",
  padding: "0 10px",
  fontSize: "12px",
  color: S.muted,
};
