import { useState } from "react";
import type { CSSProperties } from "react";
import {
  Apple,
  ArrowLeft,
  Laptop,
  Monitor,
  Smartphone,
  Terminal,
} from "lucide-react";
import type { PageProps } from "../types";
import { Scrim } from "../components/AccountDialog";

const S = {
  page: "#08080A",
  bar: "#0C0C0F",
  card: "#111114",
  tab: "#191920",
  border: "#26262C",
  divider: "#1E1E23",
  text: "#F5F5F7",
  muted: "#9A9AA4",
  accent: "#6C4BF6",
};

type Tab = { id: string; label: string; icon: typeof Laptop; cta: string };

const DESKTOP_TABS: Tab[] = [
  { id: "mac", label: "Mac", icon: Apple, cta: "Download for Mac" },
  {
    id: "windows",
    label: "Windows",
    icon: Monitor,
    cta: "Download for Windows",
  },
  { id: "linux", label: "Linux", icon: Laptop, cta: "Download for Linux" },
  {
    id: "cli",
    label: "Command line",
    icon: Terminal,
    cta: "Install the command line",
  },
];

const MOBILE_TABS: Tab[] = [
  { id: "ios", label: "iOS", icon: Apple, cta: "Download on the App Store" },
  {
    id: "android",
    label: "Android",
    icon: Smartphone,
    cta: "Get it on Google Play",
  },
];

export function DownloadAppPage({ onBack }: PageProps) {
  const [desktopTab, setDesktopTab] = useState(DESKTOP_TABS[0]);
  const [mobileTab, setMobileTab] = useState(MOBILE_TABS[0]);
  const [soon, setSoon] = useState<string | null>(null);

  return (
    <div
      style={{
        minHeight: "100vh",
        background: S.page,
        color: S.text,
        fontFamily: "Inter, system-ui, sans-serif",
      }}
    >
      <header
        aria-hidden={soon ? true : undefined}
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
        <span style={{ fontSize: "14px", fontWeight: 700 }}>Download App</span>
      </header>

      <main
        aria-hidden={soon ? true : undefined}
        style={{ padding: "56px 24px 72px" }}
      >
        <div
          style={{
            maxWidth: "1080px",
            margin: "0 auto",
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
            gap: "40px",
            alignItems: "start",
          }}
        >
          <section>
            <p style={eyebrow}>DOWNLOAD</p>
            <h1
              style={{
                margin: "10px 0 18px",
                fontSize: "clamp(32px, 5vw, 52px)",
                lineHeight: 1.08,
                fontWeight: 600,
                letterSpacing: "-0.03em",
              }}
            >
              PDFlexi,
              <br />
              on your computer.
            </h1>
            <p
              style={{
                margin: "0 0 26px",
                fontSize: "16px",
                lineHeight: 1.6,
                color: "#C4C4CC",
              }}
            >
              Mac, Windows, Linux and the command line. Sign in with the same
              account and your files, plans and credits follow you.
            </p>

            <Panel
              tabs={DESKTOP_TABS}
              active={desktopTab}
              onPick={setDesktopTab}
              cta={desktopTab.cta}
              onDownload={() => setSoon(desktopTab.label)}
              meta="Signed release · Coming soon"
              note="Runs on macOS 12+, Windows 10 and 11, and Ubuntu 20.04+."
            />
          </section>

          <section>
            <Panel
              tabs={MOBILE_TABS}
              active={mobileTab}
              onPick={setMobileTab}
              cta={mobileTab.cta}
              onDownload={() => setSoon(mobileTab.label)}
              meta="Signed release · Coming soon"
              note="Scan once and your phone stays in sync with the web app."
            />
            <div style={{ ...mockScreen, marginTop: "18px" }}>
              <div
                style={{ display: "flex", gap: "6px", marginBottom: "12px" }}
              >
                <span style={dot} />
                <span style={dot} />
                <span style={dot} />
              </div>
              <div style={{ display: "grid", gap: "8px" }}>
                <span style={{ ...mockLine, width: "62%" }} />
                <span style={{ ...mockLine, width: "84%" }} />
                <span style={{ ...mockLine, width: "48%" }} />
                <span
                  style={{
                    ...mockLine,
                    width: "36%",
                    height: "26px",
                    borderRadius: "8px",
                    background: S.accent,
                    opacity: 0.85,
                  }}
                />
              </div>
              <p
                style={{
                  margin: "14px 0 0",
                  fontSize: "12px",
                  color: S.muted,
                  textAlign: "center",
                }}
              >
                The desktop app
              </p>
            </div>
          </section>
        </div>
      </main>

      {soon && (
        <Scrim onClose={() => setSoon(null)}>
          <p style={{ margin: 0, fontSize: "15px", fontWeight: 700 }}>
            Coming very soon
          </p>
          <p
            style={{
              margin: 0,
              fontSize: "12.5px",
              color: S.muted,
              lineHeight: 1.6,
            }}
          >
            The {soon} app is on its way. Everything you do in the browser today
            will be there when it lands — nothing to migrate.
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="button"
              onClick={() => setSoon(null)}
              style={{
                height: "34px",
                padding: "0 14px",
                borderRadius: "9px",
                border: "none",
                background: S.accent,
                color: "#FFFFFF",
                fontFamily: "inherit",
                fontSize: "12.5px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Got it
            </button>
          </div>
        </Scrim>
      )}
    </div>
  );
}

function Panel({
  tabs,
  active,
  onPick,
  cta,
  onDownload,
  meta,
  note,
}: {
  tabs: Tab[];
  active: Tab;
  onPick: (tab: Tab) => void;
  cta: string;
  onDownload: () => void;
  meta: string;
  note: string;
}) {
  const CtaIcon = active.icon;
  return (
    <div
      style={{
        background: S.card,
        border: `1px solid ${S.border}`,
        borderRadius: "16px",
        padding: "14px",
      }}
    >
      <div
        role="tablist"
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "6px",
        }}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const selected = tab.id === active.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onPick(tab)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "6px",
                whiteSpace: "nowrap",
                overflow: "hidden",
                height: "40px",
                padding: "0 9px",
                borderRadius: "9px",
                border: `1px solid ${selected ? S.border : "transparent"}`,
                background: selected ? S.tab : "transparent",
                color: selected ? S.text : S.muted,
                fontFamily: "inherit",
                fontSize: "12.5px",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              <Icon size={14} />
              {tab.label}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onDownload}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: "10px",
          width: "100%",
          height: "52px",
          marginTop: "16px",
          borderRadius: "10px",
          border: "none",
          background: "#FFFFFF",
          color: "#0B0B0C",
          fontFamily: "inherit",
          fontSize: "14px",
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        <CtaIcon size={17} />
        {cta}
      </button>

      <p style={{ margin: "14px 0 0", fontSize: "12.5px", color: S.muted }}>
        {meta}
      </p>
      <p
        style={{
          margin: "4px 0 0",
          fontSize: "12.5px",
          color: "#C4C4CC",
          lineHeight: 1.5,
        }}
      >
        {note}
      </p>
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

const eyebrow: CSSProperties = {
  margin: 0,
  fontSize: "11px",
  fontWeight: 600,
  letterSpacing: "0.18em",
  color: S.muted,
};

const mockScreen: CSSProperties = {
  border: `1px solid ${S.border}`,
  borderRadius: "14px",
  background: S.card,
  padding: "16px",
};

const mockLine: CSSProperties = {
  display: "block",
  height: "10px",
  borderRadius: "999px",
  background: "#1F1F26",
};

const dot: CSSProperties = {
  width: "8px",
  height: "8px",
  borderRadius: "50%",
  background: "#26262C",
};
