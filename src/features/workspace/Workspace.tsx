import { forwardRef, useEffect, useState } from "react";
import { useWorkspace } from "./useWorkspace";
import type { WorkspaceHandle, WorkspaceProps } from "./workspaceTypes";
import { WorkspaceChatPanel } from "./WorkspaceChatPanel";
import { guestRunsLeft } from "../../lib/guestSession";
import { WorkspaceComposer } from "./WorkspaceComposer";
import { WorkspaceDocumentPanel } from "./WorkspaceDocumentPanel";
import { freeTools } from "../../data/showcase";
import { proTools } from "../../data/showcase";
import { wsIconColor } from "../../data/showcase";
import { getFileInfo } from "../../data/showcase";
import { GUTTER_CSS } from "../../data/tools";

export type { WorkspaceHandle } from "./workspaceTypes";

const Workspace = forwardRef<WorkspaceHandle, WorkspaceProps>(function Workspace(props, ref) {
  const ws = useWorkspace(props, ref);
  const signedIn = props.signedIn !== false;
  const signIn = props.onRequireSignIn;
  const [guestRuns, setGuestRuns] = useState<number | null>(null);
  useEffect(() => { if (!signedIn) setGuestRuns(guestRunsLeft()); }, [signedIn]);
  const {
    activeTool,
    containerRef,
    docZoom,
    extraPages,
    fileName,
    goToPage,
    goToPageInput,
    handleRedo,
    handleUndo,
    isDragging,
    manualOpen,
    panMode,
    pdfPages,
    queueFiles,
    redoMsgs,
    selectedPage,
    setDocZoom,
    setGoToPageInput,
    setIsDragging,
    setManualOpen,
    setPanMode,
    setShowExportMenu,
    setView,
    setWsMobileTab,
    setWsMsgs,
    setWsTool,
    setWsToolsAnchor,
    setWsToolsMenu,
    showExportMenu,
    wsChatScrollRefMobile,
    wsFreeIsActive,
    wsFreeLabel,
    wsFreeMatch,
    wsFullToShort,
    wsMobileTab,
    wsMsgs,
    wsNarrow,
    wsTool,
    wsToolsAnchor,
    wsToolsMenu,
  } = ws;

  return (
    <>
      <div ref={containerRef} style={{ height: "100dvh" as any, maxHeight: "100dvh" as any, minHeight: 0 as any, overflow: "hidden", background: "#0A0A12", color: "white", display: "flex", flexDirection: "column" }}>
        <style>{GUTTER_CSS}</style>
        <div style={{ height: "56px", flexShrink: 0, width: "100%", boxSizing: "border-box", background: "#0F0F14", borderBottom: "1px solid rgba(255,255,255,0.06)", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0 16px", gap: wsNarrow ? "14px" as any : "0px" as any }}>
          <div style={{ display: "flex", gap: "10px", alignItems: "center", minWidth: 0 }}><div style={{ width: "28px", height: "28px", borderRadius: "8px", background: "white", display: "grid", placeItems: "center", color: "black", fontWeight: 800, flexShrink: 0 }}>P</div><div style={{ fontSize: "13px", fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: wsNarrow ? "150px" as any : "none" as any }}>{`Workspace • ${wsNarrow ? fileName : wsTool}`}</div></div>{wsNarrow && (<div style={{ display: "flex", gap: "4px", alignItems: "center", flexShrink: 0 }}><button onClick={() => setManualOpen(!manualOpen)} title="Manual — edit a word / sentence only" style={{ background: manualOpen ? "#7C3AED" : "rgba(255,255,255,0.08)", color: "white", border: "none", borderRadius: "999px", padding: "6px 10px", fontSize: "11px", fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>✏️ Manual</button></div>)}
          <div style={{ display: "flex", gap: wsNarrow ? "12px" as any : "8px", flexShrink: 0, alignItems: "center" }}><span style={{ fontSize: "11px", color: "rgba(255,255,255,0.6)", display: wsNarrow ? "none" as any : "flex", alignItems: "center", gap: "4px", whiteSpace: "nowrap" }}><span style={{ color: "#22C55E" }}>✓</span> {signedIn ? "Auto-saved • Version 1 • Just now" : `Guest session • ${guestRuns ?? guestRunsLeft()} free runs left`}</span>{!signedIn && <button type="button" onClick={() => signIn?.('save')} style={{ fontSize: "11px", fontWeight: 700, background: "rgba(124,58,237,0.25)", color: "#EDE9FE", border: "1px solid rgba(124,58,237,0.5)", borderRadius: "999px", padding: "4px 10px", cursor: "pointer", whiteSpace: "nowrap" }}>Sign in to save</button>}<button onClick={handleUndo} title="Undo last action" style={{ width: "32px", height: "32px", borderRadius: "999px", background: wsMsgs.length ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.04)", color: wsMsgs.length ? "white" : "rgba(255,255,255,0.3)", cursor: wsMsgs.length ? "pointer" : "default", border: "none", fontSize: "14px" }}>↩</button><button onClick={handleRedo} title="Redo" style={{ width: "32px", height: "32px", borderRadius: "999px", background: redoMsgs.length ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.04)", color: redoMsgs.length ? "white" : "rgba(255,255,255,0.3)", cursor: redoMsgs.length ? "pointer" : "default", border: "none", fontSize: "14px" }}>↪</button><div style={{ position: "relative" }}><button onClick={() => setShowExportMenu(!showExportMenu)} style={{ background: "white", color: "black", borderRadius: "999px", padding: "8px 16px", fontSize: "12px", fontWeight: 600, border: "none", cursor: "pointer" }}>Export ▾</button>{showExportMenu && (() => { const origLabel = getFileInfo(fileName).label; const svc = activeTool; const ws = wsTool; let svcLabel = svc; let targetKey = "PDF"; if (svc === "PDF to Word") { svcLabel = "PDF to Word"; targetKey = "Word"; } else if (svc === "Word to PDF") { svcLabel = "Word to PDF"; targetKey = "PDF"; } else if (svc === "PDF to Excel" || svc === "Extract Invoices to Excel") { svcLabel = svc; targetKey = "Excel"; } else if (svc === "Excel to PDF") { svcLabel = "Excel to PDF"; targetKey = "PDF"; } else if (svc === "PDF to JPG") { svcLabel = "PDF to JPG"; targetKey = "Image"; } else if (svc === "JPG to PDF") { svcLabel = "JPG to PDF"; targetKey = "PDF"; } else if (svc === "OCR - Extract Text") { svcLabel = "OCR - Extract Text"; targetKey = "TXT"; } else if (svc === "Chat with PDF" || svc === "Summarize Contract in 3 Lines" || svc === "Detect Risky Clauses" || svc === "Detect Forgery" || svc === "Compare Two Contracts") { svcLabel = svc; targetKey = "PDF"; } else if (svc === "Fill Form by Chat" || svc === "Translate PDF - Keep Design") { svcLabel = svc; targetKey = "PDF"; } else if (svc === "Smart CV from Job Offer") { svcLabel = "Smart CV"; targetKey = "PDF"; } else if (svc === "Bulk Stamp 100 Docs") { svcLabel = "Bulk Stamp"; targetKey = "PDF"; } else if (svc === "Split PDF") { svcLabel = "Split PDF"; targetKey = "PDF"; } else if (svc === "Merge PDF" || svc === "Compress PDF" || svc === "Delete Pages" || svc === "Rotate Pages" || svc === "Reorder Pages" || svc === "Watermark" || svc === "Page Numbers" || svc === "Protect PDF" || svc === "Unlock PDF" || svc === "Sign PDF" || svc === "Edit PDF" || svc === "Repair PDF") { svcLabel = svc; targetKey = "PDF"; } else { if (ws === "Split") { svcLabel = "Split PDF"; targetKey = "PDF"; } else if (ws === "Merge") { svcLabel = "Merge PDF"; targetKey = "PDF"; } else if (ws === "Compress") { svcLabel = "Compress PDF"; targetKey = "PDF"; } else if (ws === "Sign") { svcLabel = "Sign PDF"; targetKey = "PDF"; } else { svcLabel = "Edit PDF"; targetKey = "PDF"; } } const allFormats: any[] = [{ key: "PDF", icon: "📄", label: "Export as PDF", ext: "PDF" }, { key: "Word", icon: "📝", label: "Export as Word", ext: ".docx" }, { key: "Excel", icon: "📊", label: "Export as Excel", ext: ".xlsx" }, { key: "Image", icon: "🖼", label: "Export as Image", ext: ".png" }, { key: "TXT", icon: "📃", label: "Export as Text", ext: ".txt" }, { key: "CSV", icon: "📑", label: "Export as CSV", ext: ".csv" }, { key: "ZIP", icon: "📦", label: "Export as ZIP", ext: ".zip" }]; const target = allFormats.find((f: any) => f.key === targetKey) || allFormats[0]; const rest = allFormats.filter((f: any) => f.key !== targetKey); const opts = [target, ...rest]; return (<div style={{ position: "absolute", right: 0, top: "40px", width: "270px", background: "white", color: "#111", borderRadius: "12px", boxShadow: "0 12px 32px rgba(0,0,0,0.25)", border: "1px solid #E5E7EB", overflow: "hidden", zIndex: 50 }}><div style={{ padding: "10px 12px", fontSize: "11px", fontWeight: 700, color: "#6B7280", borderBottom: "1px solid #F3F4F6" }}>Export • {svcLabel} • Original: {origLabel}</div>{opts.map((o: any, i: number) => (<button key={i} onClick={() => setShowExportMenu(false)} style={{ width: "100%", textAlign: "left", background: i === 0 ? "#F5F3FF" : "white", border: "none", borderBottom: "1px solid #F9FAFB", padding: "10px 12px", fontSize: "12px", cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: i === 0 ? 700 : 400 }}><span>{o.icon} {o.label}{i === 0 ? " • Best for this service" : ""}</span><span style={{ color: "#6B7280", fontSize: "11px" }}>{o.ext}</span></button>))}<button onClick={() => setShowExportMenu(false)} style={{ width: "100%", textAlign: "left", background: "#F0FDF4", border: "none", padding: "10px 12px", fontSize: "12px", cursor: "pointer", display: "flex", justifyContent: "space-between", fontWeight: 700 }}><span>📃 Export as {origLabel} • Original</span><span style={{ color: "#15803D" }}>✓</span></button><div style={{ padding: "8px 12px", fontSize: "11px", color: "#6B7280", borderTop: "1px solid #F3F4F6" }}>🔒 Local • Your file never leaves your device</div></div>); })()}</div>{props.onLogout && (<button onClick={props.onLogout} title="Log out" aria-label="Log out" style={{ height: "32px", padding: "0 12px", borderRadius: "999px", background: "rgba(255,255,255,0.06)", color: "white", cursor: "pointer", border: "none", fontSize: "11.5px", fontWeight: 600, display: "flex", alignItems: "center", gap: "6px", whiteSpace: "nowrap" }}><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 17l5-5-5-5" /><path d="M20 12H9" /><path d="M12 19H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h6" /></svg>Log out</button>)}<button onClick={() => setView("homepage")} style={{ width: "32px", height: "32px", borderRadius: "999px", background: "rgba(255,255,255,0.06)", color: "white", cursor: "pointer", border: "none" }}>✕</button></div>
        </div>
        {(wsNarrow && wsMobileTab === "lexi") && (<div style={{ flex: 1, minHeight: 0, height: wsNarrow ? "calc(100dvh - 62px)" as any : "calc(100dvh - 118px)" as any, display: "flex", flexDirection: "column" as any, background: "#0F0F14", overflow: "hidden" as any }}>
            <div style={{ padding: "12px", display: "flex", gap: "6px", flexWrap: "wrap", flexShrink: 0 }}>
              <div style={{ position: "relative" }}>
                <button onClick={(e) => { const r = (e.currentTarget as any).getBoundingClientRect(); const w = window.innerWidth >= 900 ? 600 : 360; setWsToolsAnchor({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top: r.bottom + 6 }); setWsToolsMenu(wsToolsMenu === 'free' ? null : 'free'); }} style={{ fontSize: "11px", padding: "7px 12px", borderRadius: "999px", border: "1px solid rgba(255,255,255,0.08)", background: wsFreeIsActive ? "#7C3AED" : "rgba(255,255,255,0.04)", color: "white", cursor: "pointer", fontWeight: wsFreeIsActive ? 700 : 400 }}>{wsFreeLabel}</button>
                {wsToolsMenu === 'free' && (<><div onClick={() => setWsToolsMenu(null)} style={{ position: "fixed", inset: 0, background: "transparent", zIndex: 9998 }} /><div className="wsToolsDropdown" style={{ position: "fixed", left: wsToolsAnchor ? wsToolsAnchor.left : 8, top: wsToolsAnchor ? wsToolsAnchor.top : 100, zIndex: 9999, maxHeight: wsToolsAnchor ? `calc(100vh - ${wsToolsAnchor.top + 16}px)` : "none", overflowY: "auto" }}><div className="wsToolsDropdownHead">Free Tools • 25 • 0 credits</div><div className="wsToolsGrid">{freeTools.map((tool: any) => (<button key={tool.id} onClick={() => { setWsTool(wsFullToShort[tool.en] || tool.en); setWsMsgs(prev => [...prev, { role: "user", text: `I want to ${tool.en}` }]); setWsToolsMenu(null); }} className="wsToolsItem" style={{ background: wsFreeMatch && wsFreeMatch.id === tool.id ? "#F5F3FF" : "white", fontWeight: wsFreeMatch && wsFreeMatch.id === tool.id ? 700 : 400 }}><span className="wsToolsIcon" style={{ color: wsIconColor[tool.id] || "#7C3AED" }}>{tool.icon}</span><span>{tool.en}</span>{wsFreeMatch && wsFreeMatch.id === tool.id && (<span style={{ marginLeft: "auto", color: "#7C3AED" }}>✓</span>)}</button>))}</div></div></>)}
              </div>
              <div style={{ position: "relative" }}>
                <button onClick={(e) => { const r = (e.currentTarget as any).getBoundingClientRect(); const w = window.innerWidth >= 900 ? 600 : 360; setWsToolsAnchor({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top: r.bottom + 6 }); setWsToolsMenu(wsToolsMenu === 'pro' ? null : 'pro'); }} style={{ fontSize: "11px", padding: "7px 12px", borderRadius: "999px", border: "1px solid rgba(255,255,255,0.08)", background: "rgba(255,255,255,0.04)", color: "white", cursor: "pointer", fontWeight: 400 }}>Advanced Tools 🔒 ▾</button>
                {wsToolsMenu === 'pro' && (<><div onClick={() => setWsToolsMenu(null)} style={{ position: "fixed", inset: 0, background: "transparent", zIndex: 9998 }} /><div className="wsToolsDropdown" style={{ position: "fixed", left: wsToolsAnchor ? wsToolsAnchor.left : 8, top: wsToolsAnchor ? wsToolsAnchor.top : 100, zIndex: 9999, maxHeight: wsToolsAnchor ? `calc(100vh - ${wsToolsAnchor.top + 16}px)` : "none", overflowY: "auto" }}><div className="wsToolsDropdownHead">Advanced Tools • PRO</div><div className="wsToolsGrid">{proTools.map((tool: any) => (<button key={tool.id} onClick={() => { if (tool.more) { setWsToolsMenu(null); setView('plans'); return; } { if (!signedIn) { setWsToolsMenu(null); signIn?.('pro'); return; } alert(`${tool.en}\n\nThis is a PRO feature. Upgrade to Pro to unlock it.`); setWsToolsMenu(null); } }} className="wsToolsItem" style={{ background: "white", fontWeight: tool.more ? 700 : 400 }}><span className="wsToolsIcon" style={{ color: wsIconColor[tool.id] || "#7C3AED" }}>{tool.icon}</span><span>{tool.en}</span>{!tool.more && (<span style={{ marginLeft: "auto", color: "#4B5563", background: "#F3F4F6", padding: "1px 6px", borderRadius: "6px", fontSize: "10px" }}>🔒 PRO</span>)}</button>))}</div></div></>)}
              </div>
            </div>
            <div ref={wsChatScrollRefMobile} style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "4px 14px 14px", display: "flex", flexDirection: "column", gap: "10px" }}>{wsMsgs.length === 0 ? (<div style={{ marginTop: "16px", textAlign: "center" }}><div style={{ width: "48px", height: "48px", borderRadius: "999px", background: "rgba(124,58,237,0.15)", display: "grid", placeItems: "center", fontSize: "20px", margin: "0 auto" }}>✦</div><div style={{ fontSize: "13px", fontWeight: 700, marginTop: "12px" }}>Ask Lexi to edit this file</div><div style={{ fontSize: "12px", color: "rgba(255,255,255,0.55)", marginTop: "6px", lineHeight: 1.5 }}>Write what you want in plain words.<br />Lexi edits it here, you see it live on the right.</div></div>) : wsMsgs.map((m, i) => <div key={i} style={{ background: m.role === "user" ? "#334155" : "#18181E", border: "1px solid rgba(255,255,255,0.06)", borderRadius: "12px", padding: "10px 12px", fontSize: "12px", lineHeight: 1.5, alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "90%" }}>{m.text}</div>)}</div>
            <WorkspaceComposer ws={ws} />
          </div>)}
        <div className="ws-main-row" style={{ flex: 1, minHeight: 0, height: wsNarrow ? "calc(100dvh - 62px)" as any : "calc(100vh - 56px)", display: (wsNarrow && wsMobileTab === "lexi") ? "none" as any : "flex" as any, flexDirection: wsNarrow ? "column" as any : "row" as any, overflow: "hidden" as any }}>
          <WorkspaceChatPanel ws={ws} signedIn={signedIn} onRequireSignIn={() => signIn?.('pro')} />
          <div onMouseDown={() => setIsDragging(true)} style={{ width: "8px", background: isDragging ? "rgba(124,58,237,0.3)" : "rgba(255,255,255,0.04)", cursor: "col-resize", display: (wsNarrow && wsMobileTab === "lexi") ? "none" as any : "flex" as any, alignItems: "center", justifyContent: "center", flexShrink: 0 }}><div style={{ width: "3px", height: "24px", background: isDragging ? "#7C3AED" : "rgba(255,255,255,0.2)", borderRadius: "999px" }} /></div>
          <WorkspaceDocumentPanel ws={ws} />
        </div>
        {wsNarrow && wsMobileTab === "doc" && (<div style={{ background: "#EDEEF2", width: "100%", display: "flex", justifyContent: "center", flexShrink: 0 }}><div dir="ltr" style={{ flexShrink: 0, margin: "6px auto 8px", background: "white", color: "#111", border: "1px solid #E5E7EB", borderRadius: "999px", boxShadow: "0 4px 12px rgba(0,0,0,0.08)", padding: "3px 8px", display: "flex", alignItems: "center", gap: "6px", fontSize: "10px", whiteSpace: "nowrap", maxWidth: "380px", width: "max-content", direction: "ltr", alignSelf: "center" as any }}>
                  <span style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: "4px" }}>📄 <input value={goToPageInput ?? String((selectedPage ?? 0) + 1)} onChange={(e) => setGoToPageInput(e.target.value.replace(/[^0-9]/g, ""))} onFocus={(e) => { setGoToPageInput(String((selectedPage ?? 0) + 1)); (e.target as any).select(); }} onBlur={() => { if (goToPageInput !== null && goToPageInput !== "") goToPage(Number(goToPageInput)); setGoToPageInput(null); }} onKeyDown={(e) => { if (e.key === "Enter") { goToPage(Number((e.target as any).value)); setGoToPageInput(null); (e.target as any).blur(); } }} title="Type a page number + Enter to jump" placeholder="Page" style={{ width: "44px", border: "1.5px solid #2563EB", borderRadius: "6px", padding: "3px 6px", fontSize: "11px", fontWeight: 700, textAlign: "center", outline: "none", background: "#EFF6FF", color: "#1E40AF" }} /> / {pdfPages.length > 0 ? pdfPages.length : 3 + extraPages} الصفحات</span>
                  <span style={{ width: "1px", height: "16px", background: "#E5E7EB" }} />
                  <button onClick={() => setDocZoom(() => { const s = [30, 50, 70, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400]; const n = [...s].reverse().find((v) => v < docZoom); return n !== undefined ? n : Math.max(10, docZoom - 20); }) /* FIX-V7-ZOOM: ... -> 140 -> 120 -> 100 -> 70 -> 50 -> 30 */} style={{ background: "white", border: "none", cursor: "pointer", fontSize: "13px", fontWeight: 700 }}>−</button>
                  <span style={{ fontWeight: 700, minWidth: "40px", textAlign: "center" }}>{docZoom}%</span>
                  <button onClick={() => setDocZoom(() => { const s = [30, 50, 70, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400]; const n = s.find((v) => v > docZoom); return n !== undefined ? n : Math.min(400, docZoom + 20); }) /* FIX-V7-ZOOM: 30 -> 50 -> 70 -> 100 -> 120 -> 140 ... */} style={{ background: "white", border: "none", cursor: "pointer", fontSize: "13px", fontWeight: 700 }}>+</button>
                  <button onClick={() => setDocZoom(30)} style={{ background: "#F3F4F6", border: "1px solid #E5E7EB", borderRadius: "999px", padding: "4px 10px", fontSize: "11px", cursor: "pointer" }}>Fit</button>
                  <span style={{ width: "1px", height: "16px", background: "#E5E7EB" }} />
                  <button onClick={() => setPanMode(!panMode)} style={{ background: panMode ? "#7C3AED" : "white", color: panMode ? "white" : "#111", border: "1px solid #E5E7EB", borderRadius: "999px", padding: "4px 10px", fontSize: "11px", fontWeight: 700, cursor: "pointer" }}>{panMode ? "✋ Panning" : "✋ Pan"}</button>
                </div></div>)}
                {wsNarrow && (<div style={{ display: "flex", gap: "8px", padding: "10px 12px 12px", background: "#0F0F14", borderTop: "1px solid rgba(255,255,255,0.08)", flexShrink: 0 }}><button onClick={() => setWsMobileTab("doc")} style={{ flex: 1, padding: "10px", borderRadius: "999px", border: "none", background: wsMobileTab === "doc" ? "#7C3AED" : "rgba(255,255,255,0.08)", color: "white", fontSize: "12px", fontWeight: 700, cursor: "pointer" }}>📄 Document</button><button onClick={() => setWsMobileTab("lexi")} style={{ flex: 1, padding: "10px", borderRadius: "999px", border: "none", background: wsMobileTab === "lexi" ? "#7C3AED" : "rgba(255,255,255,0.08)", color: "white", fontSize: "12px", fontWeight: 700, cursor: "pointer" }}>💬 Lexi</button><button onClick={() => setWsMobileTab("queue")} style={{ flex: 1, padding: "10px", borderRadius: "999px", border: "none", background: wsMobileTab === "queue" ? "#7C3AED" : "rgba(255,255,255,0.08)", color: "white", fontSize: "12px", fontWeight: 700, cursor: "pointer" }}>📁 Queue ({queueFiles.length + 1})</button></div>)}
      </div>
    </>
  );
});

export default Workspace;
