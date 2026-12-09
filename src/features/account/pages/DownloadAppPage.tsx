import { useState } from "react";
import type { PageProps } from "../types";
import { Card } from "../components/AccountCard";
import { Scrim } from "../components/AccountDialog";
import { Shell } from "../components/AccountShell";
import { BORDER, buttonStyle, MUTED, TEXT } from "../components/accountStyles";

export function DownloadAppPage({ onBack }: PageProps) {
  const [soonFor, setSoonFor] = useState<string | null>(null);
  const platforms = [
    { name: "Windows", icon: "⊞" },
    { name: "macOS", icon: "" },
    { name: "Linux", icon: "🐧" },
    { name: "Android", icon: "🤖" },
    { name: "iOS", icon: "" },
  ];

  return (
    <Shell
      title="Download App"
      subtitle="Take PDFlexi with you — the same workspace, on your desktop and phone."
      onBack={onBack}
    >
      <Card>
        <h2 style={{ margin: "0 0 6px", fontSize: "22px", fontWeight: 700 }}>
          PDFlexi everywhere you work
        </h2>
        <p
          style={{
            margin: "0 0 18px",
            fontSize: "13.5px",
            color: MUTED,
            maxWidth: "56ch",
          }}
        >
          Merge, compress and convert PDFs straight from your desktop or phone.
          Your files, plan and credits stay in sync with the web app.
        </p>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: "10px",
          }}
        >
          {platforms.map((platform) => (
            <button
              key={platform.name}
              type="button"
              onClick={() => setSoonFor(platform.name)}
              style={{
                ...buttonStyle,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: "8px",
                background: "#0F0F14",
                border: `1px solid ${BORDER}`,
                color: TEXT,
                padding: "14px 12px",
                fontSize: "13.5px",
              }}
            >
              <span aria-hidden="true">{platform.icon}</span>
              {platform.name}
            </button>
          ))}
        </div>
        <p style={{ margin: "16px 0 0", fontSize: "12px", color: MUTED }}>
          The web app always works in your browser — no install needed.
        </p>
      </Card>
      {soonFor && (
        <Scrim onClose={() => setSoonFor(null)}>
          <p style={{ margin: 0, fontSize: "15px", fontWeight: 700 }}>
            Coming very soon
          </p>
          <p style={{ margin: 0, fontSize: "12.5px", color: MUTED }}>
            The {soonFor} app is on its way. Keep using PDFlexi in your browser
            in the meantime — everything stays in sync once the app launches.
          </p>
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="button"
              onClick={() => setSoonFor(null)}
              style={buttonStyle}
            >
              Got it
            </button>
          </div>
        </Scrim>
      )}
    </Shell>
  );
}
