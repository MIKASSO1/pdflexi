import type { CSSProperties, ReactNode } from "react";
import { ArrowLeft, CreditCard, Gauge } from "lucide-react";
import type { ViewName } from "../../../app/router";

/** Palette taken from the reference screen: near-black shell with one purple accent. */
export const S = {
  page: "#08080A",
  bar: "#0C0C0F",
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

export const FRAME_CSS = `
  .sfTopLink:hover { background: rgba(255,255,255,0.07); }
  .sfContent { padding: 34px 24px 64px; }
  @media (max-width: 640px) {
    .sfContent { padding: 20px 14px 48px; }
    .sfTopBar { padding: 0 12px !important; }
    .sfTopLink span { display: none; }
  }
`;

/**
 * The screen shell: one horizontal bar with the way back and the account tabs, then the
 * reference card column centred underneath. No side navigation.
 */
export function SettingsFrame({
  onBack,
  onNavigate,
  children,
}: {
  onBack: () => void;
  onNavigate: (view: ViewName) => void;
  children: ReactNode;
}) {
  return (
    <div
      style={{
        minHeight: "100vh",
        background: S.page,
        color: S.text,
        fontFamily: "Inter, system-ui, sans-serif",
      }}
    >
      <style>{FRAME_CSS}</style>

      <header
        className="sfTopBar"
        style={{
          display: "flex",
          alignItems: "center",
          gap: "10px",
          height: "58px",
          padding: "0 20px",
          background: S.bar,
          borderBottom: `1px solid ${S.divider}`,
        }}
      >
        <button
          type="button"
          onClick={onBack}
          style={backButton}
          aria-label="Back to the site"
        >
          <ArrowLeft size={16} />
        </button>
        <span style={brandMark} aria-hidden="true" />
        <span
          style={{
            fontSize: "14px",
            fontWeight: 700,
            letterSpacing: "-0.01em",
          }}
        >
          My Profile
        </span>

        <nav
          style={{ display: "flex", gap: "6px", marginLeft: "auto" }}
          aria-label="Account"
        >
          <button
            type="button"
            className="sfTopLink"
            style={topLink}
            onClick={() => onNavigate("billing")}
          >
            <CreditCard size={15} />
            <span>Billing &amp; plan</span>
          </button>
          <button
            type="button"
            className="sfTopLink"
            style={topLink}
            onClick={() => {
              document
                .getElementById("account-usage")
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          >
            <Gauge size={15} />
            <span>Usage</span>
          </button>
        </nav>
      </header>

      <main className="sfContent">
        <div style={{ maxWidth: "705px", margin: "0 auto" }}>{children}</div>
      </main>
    </div>
  );
}

const backButton: CSSProperties = {
  width: "30px",
  height: "30px",
  display: "grid",
  placeItems: "center",
  borderRadius: "8px",
  background: "transparent",
  border: `1px solid ${S.border}`,
  color: S.text,
  cursor: "pointer",
};

const brandMark: CSSProperties = {
  width: "18px",
  height: "18px",
  borderRadius: "6px",
  background: `linear-gradient(135deg, ${S.accent}, #A855F7)`,
  display: "block",
};

const topLink: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: "7px",
  height: "32px",
  padding: "0 11px",
  borderRadius: "8px",
  border: "none",
  background: "transparent",
  color: "#C9C9D2",
  fontFamily: "inherit",
  fontSize: "12.5px",
  fontWeight: 500,
  cursor: "pointer",
};
