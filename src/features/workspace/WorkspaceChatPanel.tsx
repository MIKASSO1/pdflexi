import type { WorkspaceState } from "./useWorkspace";
import { freeTools } from "../../data/showcase";
import { proTools } from "../../data/showcase";
import { toolKey } from "../../data/toolCatalog";
import { t } from "../../i18n/index.ts";
import { WorkspaceComposer } from "./WorkspaceComposer";


export function WorkspaceChatPanel({ ws, signedIn = true, onRequireSignIn }: { ws: WorkspaceState; signedIn?: boolean; onRequireSignIn?: () => void }) {
  const {
    leftWidth,
    setWsInput,
    setWsMsgs,
    setWsTool,
    setWsToolsAnchor,
    setWsToolsMenu,
    wsChatScrollRef,
    wsFreeIsActive,
    wsFreeLabel,
    wsFreeMatch,
    wsMobileTab,
    wsMsgs,
    wsNarrow,
    wsToolsAnchor,
    wsToolsMenu,
  } = ws;

  return (
          <div className="ws-left" style={{ width: wsNarrow ? "100%" : `${leftWidth}%`, height: (wsNarrow && wsMobileTab === "lexi") ? "calc(100dvh - 118px)" as any : (wsNarrow ? "100%" as any : "100%"), flex: (wsNarrow && wsMobileTab === "lexi") ? "none" as any : (wsNarrow ? "1" as any : "none" as any), maxHeight: wsNarrow ? "none" as any : "none" as any, display: wsNarrow && wsMobileTab !== "lexi" ? "none" as any : "flex" as any, minHeight: 0, background: "#0F0F14", borderRight: "1px solid rgba(255,255,255,0.06)", flexDirection: "column", overflow: "hidden" }}>
            <div style={{ padding: "12px", display: "flex", gap: "6px", flexWrap: "wrap", flexShrink: 0 }}>
              <div style={{ position: "relative" }}>
                <button onClick={(e) => { const r = (e.currentTarget as any).getBoundingClientRect(); const w = window.innerWidth >= 900 ? 600 : 360; setWsToolsAnchor({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top: r.bottom + 6 }); setWsToolsMenu(wsToolsMenu === 'free' ? null : 'free'); }} style={{ fontSize: "11px", padding: "7px 12px", borderRadius: "999px", border: "1px solid rgba(255,255,255,0.08)", background: wsFreeIsActive ? "#7C3AED" : "rgba(255,255,255,0.04)", color: "white", cursor: "pointer", fontWeight: wsFreeIsActive ? 700 : 400 }}>{wsFreeLabel}</button>
                {wsToolsMenu === 'free' && (<><div onClick={() => setWsToolsMenu(null)} style={{ position: "fixed", inset: 0, background: "transparent", zIndex: 9998 }} /><div className="wsToolsDropdown" style={{ position: "fixed", left: wsToolsAnchor ? wsToolsAnchor.left : 8, top: wsToolsAnchor ? wsToolsAnchor.top : 100, zIndex: 9999, maxHeight: wsToolsAnchor ? `calc(100vh - ${wsToolsAnchor.top + 16}px)` : "none", overflowY: "auto" }}><div className="wsToolsDropdownHead">Free Tools • 25 • 0 credits</div><div className="wsToolsGrid">{freeTools.map((tool: any) => (<button key={toolKey(tool)} onClick={() => { setWsTool(tool.capabilityId); setWsMsgs(prev => [...prev, { role: "user", text: `I want to ${tool.en}` }]); setWsToolsMenu(null); }} className="wsToolsItem" style={{ background: wsFreeMatch && wsFreeMatch.capabilityId === tool.capabilityId ? "#F5F3FF" : "white", fontWeight: wsFreeMatch && wsFreeMatch.capabilityId === tool.capabilityId ? 700 : 400 }}><span className="wsToolsIcon" style={{ color: tool.color || "#7C3AED" }}>{tool.icon}</span><span>{tool.en}</span>{wsFreeMatch && wsFreeMatch.capabilityId === tool.capabilityId && (<span style={{ marginLeft: "auto", color: "#7C3AED" }}>✓</span>)}</button>))}</div></div></>)}
              </div>
              <div style={{ position: "relative" }}>
                <button onClick={(e) => { const r = (e.currentTarget as any).getBoundingClientRect(); const w = window.innerWidth >= 900 ? 600 : 360; setWsToolsAnchor({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top: r.bottom + 6 }); setWsToolsMenu(wsToolsMenu === 'pro' ? null : 'pro'); }} style={{ fontSize: "11px", padding: "7px 12px", borderRadius: "999px", border: "1px solid rgba(255,255,255,0.08)", background: "rgba(255,255,255,0.04)", color: "white", cursor: "pointer", fontWeight: 400 }}>Advanced Tools 🔒 ▾</button>
                {wsToolsMenu === 'pro' && (<><div onClick={() => setWsToolsMenu(null)} style={{ position: "fixed", inset: 0, background: "transparent", zIndex: 9998 }} /><div className="wsToolsDropdown" style={{ position: "fixed", left: wsToolsAnchor ? wsToolsAnchor.left : 8, top: wsToolsAnchor ? wsToolsAnchor.top : 100, zIndex: 9999, maxHeight: wsToolsAnchor ? `calc(100vh - ${wsToolsAnchor.top + 16}px)` : "none", overflowY: "auto" }}><div className="wsToolsDropdownHead">Advanced Tools • PRO</div><div className="wsToolsGrid">{proTools.map((tool: any) => (<button key={toolKey(tool)} onClick={() => { if (tool.more) { setWsToolsMenu(null); ws.setView('plans'); return; } { if (!signedIn) { setWsToolsMenu(null); onRequireSignIn?.(); return; } alert(`${tool.en}\n\nThis is a PRO feature. Upgrade to Pro to unlock it.`); setWsToolsMenu(null); } }} className="wsToolsItem" style={{ background: "white", fontWeight: tool.more ? 700 : 400 }}><span className="wsToolsIcon" style={{ color: tool.color || "#7C3AED" }}>{tool.icon}</span><span>{tool.en}</span>{!tool.more && (<span style={{ marginLeft: "auto", color: "#4B5563", background: "#F3F4F6", padding: "1px 6px", borderRadius: "6px", fontSize: "10px" }}>🔒 PRO</span>)}</button>))}</div></div></>)}
              </div>
            </div>
            <div ref={wsChatScrollRef} style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "4px 14px 14px", display: "flex", flexDirection: "column", gap: "10px" }}>
              {wsMsgs.length === 0 ? (
                <div style={{ marginTop: "16px", textAlign: "center" }}>
                  <div style={{ width: "48px", height: "48px", borderRadius: "999px", background: "rgba(124,58,237,0.15)", display: "grid", placeItems: "center", fontSize: "20px", margin: "0 auto" }}>✦</div>
                  <div style={{ fontSize: "13px", fontWeight: 700, marginTop: "12px" }}>{t("workspace.chat.emptyTitle")}</div>
                  <div style={{ fontSize: "12px", color: "rgba(255,255,255,0.55)", marginTop: "6px", lineHeight: 1.5 }}>Write what you want in plain words.<br />Lexi edits it here, you see it live on the right.</div>
                  <div style={{ display: "flex", gap: "6px", justifyContent: "center", flexWrap: "wrap", marginTop: "14px" }}>
                    <button onClick={() => setWsInput("Add my signature at the bottom")} style={{ background: "rgba(255,255,255,0.06)", color: "white", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "999px", padding: "6px 10px", fontSize: "11px", cursor: "pointer" }}>✍️ Add signature</button>
                    <button onClick={() => setWsInput("Compress this file under 2MB")} style={{ background: "rgba(255,255,255,0.06)", color: "white", border: "1px solid rgba(255,255,255,0.1)", borderRadius: "999px", padding: "6px 10px", fontSize: "11px", cursor: "pointer" }}>Compress file</button>
                  </div>
                </div>
              ) : wsMsgs.map((m, i) => <div key={i} style={{ background: m.role === "user" ? "#334155" : "#18181E", border: "1px solid rgba(255,255,255,0.06)", borderRadius: "12px", padding: "10px 12px", fontSize: "12px", lineHeight: 1.5, alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "90%" }}>{m.text}</div>)}
              {/* REMOVED: Your-file card — removed per user request, never shown again */}
            </div>
            {!(wsNarrow && wsMobileTab === "lexi") && <WorkspaceComposer ws={ws} />}
          </div>
  );
}
