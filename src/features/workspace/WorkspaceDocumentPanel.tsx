import type { WorkspaceState } from "./useWorkspace";
import { EMPTY_FILE_LABEL } from "./constants";
import { WorkspaceQueuePanel } from "./WorkspaceQueuePanel";
import { getFileInfo } from "../../data/showcase";
import { SharpPdfCanvas } from "./PdfCanvas";

export function WorkspaceDocumentPanel({ ws }: { ws: WorkspaceState }) {
  const {
    autoFit,
    docLive,
    docRotate,
    docScrollRef,
    docText,
    docUploadRef,
    docZoom,
    editingLine,
    extraPages,
    fileName,
    goToPage,
    goToPageInput,
    hiddenPages,
    isArabicFile,
    isCodeFile,
    leftWidth,
    loadFileForEdit,
    lockedPages,
    manualOpen,
    overlayAlign,
    overlayBold,
    overlayColor,
    overlayDraft,
    overlayFont,
    overlayHighlight,
    overlayItalic,
    overlaySize,
    overlayText,
    overlayUnderline,
    overlays,
    panMode,
    pdfError,
    pdfFile,
    pdfLoading,
    pdfPages,
    selectedPage,
    setDocLive,
    setDocText,
    setDocZoom,
    setEditingLine,
    setExtraPages,
    setGoToPageInput,
    setHiddenPages,
    setLockedPages,
    setManualOpen,
    setOverlayAlign,
    setOverlayBold,
    setOverlayColor,
    setOverlayDraft,
    setOverlayFont,
    setOverlayHighlight,
    setOverlayItalic,
    setOverlaySize,
    setOverlayText,
    setOverlayUnderline,
    setOverlays,
    setPanMode,
    setPdfPages,
    setSelectedPage,
    setSelectedPara,
    setTextCase,
    setTextSelected,
    setTextStrike,
    setWsMsgs,
    textCase,
    textSelected,
    textStrike,
    wsMobileTab,
    wsNarrow,
  } = ws;

  return (
          <div className="ws-right-wrap" style={{ width: wsNarrow ? "100%" : `${100 - leftWidth}%`, height: wsNarrow ? "auto" as any : "100%", flex: wsNarrow ? "1" as any : "none" as any, minHeight: 0, background: "#14141C", padding: wsNarrow ? "0px" as any : "12px", display: wsNarrow && wsMobileTab === "lexi" ? "none" as any : "flex" as any, flexDirection: wsNarrow ? "column" as any : "row" as any, gap: "12px", overflow: "hidden" }}>
            <div className="ws-middle" style={{ background: "white", borderRadius: wsNarrow ? "0px" as any : "14px", flex: wsNarrow ? "1" as any : 1, width: wsNarrow ? "100%" : "auto" as any, minHeight: wsNarrow ? "0" as any : 0, display: wsNarrow && wsMobileTab !== "doc" ? "none" as any : "flex" as any, flexDirection: "column", overflow: "hidden", color: "#111", position: "relative" }}>
              <div style={{ padding: "10px 16px", display: wsNarrow ? "none" as any : "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", borderBottom: "1px solid #F3F4F6", flexShrink: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                  <div style={{ width: "28px", height: "32px", borderRadius: "6px", background: "#ECFEFF", border: "1px solid #A5F3FC", display: "grid", placeItems: "center", fontSize: "10px", fontWeight: 800, color: "#0F172A", flexShrink: 0 }}>{getFileInfo(fileName ?? "").label}</div>
                  <div style={{ fontSize: "13px", fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "260px" }}>{fileName}</div>
                  <span style={{ fontSize: "11px", color: "#6B7280", whiteSpace: "nowrap" }}>• Local</span>
                </div>
                <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                  <button onClick={() => setDocLive(!docLive)} title="Live preview" style={{ background: docLive ? "#ECFDF5" : "white", color: docLive ? "#065F46" : "#111", border: "1px solid #E5E7EB", borderRadius: "999px", padding: "6px 12px", fontSize: "11px", fontWeight: 700, cursor: "pointer" }}>{docLive ? "● Live" : "○ Live"}</button>
                  <button onClick={() => setManualOpen(!manualOpen)} title="Manual — edit a word / sentence only" style={{ background: manualOpen ? "#7C3AED" : "white", color: manualOpen ? "white" : "#111", border: "1px solid #DDD6FE", borderRadius: "999px", padding: "6px 12px", fontSize: "11px", fontWeight: 700, cursor: "pointer" }}>{manualOpen ? "✏️ Manual — ON" : "✏️ Manual"}</button>
                </div>
              </div>
              {/* WORKSPACE ONLY — No file yet: upload directly in the document area. Shows only when no file is selected, loads straight into the middle editing area, stays in Workspace. */}
              {fileName === null && (
                <div style={{ padding: "10px 16px", display: "flex", gap: "12px", alignItems: "center", justifyContent: "space-between", background: "#F8FAFC", borderBottom: "1px solid #E5E7EB", flexShrink: 0, flexWrap: "wrap" }}>
                  <div style={{ flex: 1, minWidth: "180px" }}>
                    <div style={{ fontSize: "13px", fontWeight: 700, color: "#111" }}>{EMPTY_FILE_LABEL}</div>
                    <div style={{ fontSize: "11px", color: "#6B7280", marginTop: "2px" }}>Upload a file to edit it here — PDF, Word, Excel • 20 MB</div>
                  </div>
                  <button onClick={() => docUploadRef.current?.click()} style={{ background: "#111", color: "white", border: "none", borderRadius: "999px", padding: "8px 16px", fontSize: "12px", fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>+ Upload a file</button>
                  <input type="file" ref={docUploadRef} style={{ display: "none" }} accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.gif,.mp4,.mov,.txt,.rtf,.json,.csv" onChange={e => { const f = e.target.files?.[0]; if (f) { loadFileForEdit(f); setWsMsgs(prev => [...prev, { role: "lexi", text: `File ${f.name} loaded - Ready to edit.` }]); } e.target.value = ""; }} />
                </div>
              )}
              {/* CANVA Stage 3 — Click word / line: FULL text toolbar like Canva top bar — DejaVu Sans / 9.8 / B I U S / aA / Align / Color */}
              {(manualOpen && (overlayDraft || textSelected) && selectedPage !== null) && (
                <div style={{ padding: "6px 12px", display: "flex", gap: "6px", alignItems: "center", background: "white", borderBottom: "1px solid #F3F4F6", flexShrink: 0, overflowX: "auto", whiteSpace: "nowrap" }}>
                  <select value={overlayFont} onChange={e => setOverlayFont(e.target.value)} title="Font — like Canva" style={{ background: "#F3F4F6", border: "1px solid #E5E7EB", borderRadius: "6px", padding: "4px", fontSize: "12px", cursor: "pointer", minWidth: "88px" }}><option value="DejaVu Sans, sans-serif">DejaVu Sans</option><option value="Inter, sans-serif">Inter</option><option value="Georgia, serif">Georgia</option><option value="Arial, sans-serif">Arial</option><option value="monospace">Mono</option></select>
                  <button onClick={() => setOverlaySize(Math.max(8, overlaySize - 1))} style={{ width: "26px", height: "26px", borderRadius: "6px", background: "#F3F4F6", border: "1px solid #E5E7EB", cursor: "pointer", fontWeight: 700 }}>−</button>
                  <span style={{ fontSize: "12px", fontWeight: 700, minWidth: "28px", textAlign: "center" }}>{overlaySize}</span>
                  <button onClick={() => setOverlaySize(Math.min(32, overlaySize + 1))} style={{ width: "26px", height: "26px", borderRadius: "6px", background: "#F3F4F6", border: "1px solid #E5E7EB", cursor: "pointer", fontWeight: 700 }}>+</button>
                  <input type="color" value={overlayColor} onChange={e => setOverlayColor(e.target.value)} title="Text color — A" style={{ width: "28px", height: "28px", border: "1px solid #E5E7EB", borderRadius: "6px", cursor: "pointer", padding: 0 }} />
                  <button onClick={() => setOverlayBold(!overlayBold)} title="Bold" style={{ width: "28px", height: "28px", borderRadius: "6px", background: overlayBold ? "#111" : "#F3F4F6", color: overlayBold ? "white" : "#111", border: "1px solid #E5E7EB", fontWeight: 800, cursor: "pointer" }}>B</button>
                  <button onClick={() => setOverlayItalic(!overlayItalic)} title="Italic" style={{ width: "28px", height: "28px", borderRadius: "6px", background: overlayItalic ? "#111" : "#F3F4F6", color: overlayItalic ? "white" : "#111", border: "1px solid #E5E7EB", fontStyle: "italic", cursor: "pointer" }}>I</button>
                  <button onClick={() => setOverlayUnderline(!overlayUnderline)} title="Underline" style={{ width: "28px", height: "28px", borderRadius: "6px", background: overlayUnderline ? "#111" : "#F3F4F6", color: overlayUnderline ? "white" : "#111", border: "1px solid #E5E7EB", textDecoration: "underline", cursor: "pointer" }}>U</button>
                  <button onClick={() => setTextStrike(!textStrike)} title="Strikethrough — S" style={{ width: "28px", height: "28px", borderRadius: "6px", background: textStrike ? "#111" : "#F3F4F6", color: textStrike ? "white" : "#111", border: "1px solid #E5E7EB", textDecoration: "line-through", cursor: "pointer" }}>S</button>
                  <button onClick={() => setTextCase(textCase === "upper" ? "normal" : "upper")} title="aA — UPPERCASE / lowercase" style={{ width: "32px", height: "28px", borderRadius: "6px", background: textCase !== "normal" ? "#111" : "#F3F4F6", color: textCase !== "normal" ? "white" : "#111", border: "1px solid #E5E7EB", fontWeight: 700, fontSize: "11px", cursor: "pointer" }}>aA</button>
                  <select value={overlayAlign} onChange={e => setOverlayAlign(e.target.value as any)} title="Align" style={{ background: "#F3F4F6", border: "1px solid #E5E7EB", borderRadius: "6px", padding: "4px", fontSize: "12px", cursor: "pointer" }}><option value="left">≡ Left</option><option value="center">≡ Center</option><option value="right">Right ≡</option></select>
                  <select value={overlayHighlight} onChange={e => setOverlayHighlight(e.target.value)} title="Highlight" style={{ background: "#F3F4F6", border: "1px solid #E5E7EB", borderRadius: "6px", padding: "4px", fontSize: "12px", cursor: "pointer" }}><option value="transparent">No highlight</option><option value="#FEF08A">Yellow</option><option value="#BBF7D0">Green</option><option value="#FECACA">Red</option></select>
                  <span style={{ fontSize: "11px", color: "#6B7280", whiteSpace: "nowrap" }}>✏️ Edit in text ↓</span>
                  <button onClick={() => { setOverlayDraft(null); setTextSelected(false); }} style={{ background: "white", border: "1px solid #E5E7EB", borderRadius: "999px", padding: "6px 10px", fontSize: "11px", cursor: "pointer" }}>✕</button>
                </div>
              )}
              <div ref={docScrollRef} style={{ flex: 1, minHeight: 0, overflow: "auto", paddingBottom: "44px", touchAction: (wsNarrow && panMode) ? "none" as any : (wsNarrow ? "pan-x pan-y" as any : "auto" as any), WebkitOverflowScrolling: "touch" as any, background: "#EDEEF2", padding: wsNarrow ? "12px 8px 20px" as any : "24px 16px 20px", boxSizing: "border-box", display: "block", textAlign: "center" as any, minWidth: 0, cursor: (panMode || docZoom > 100) ? "grab" : "default" }} onMouseDown={e => { if (!(panMode || docZoom > 100) || !docScrollRef.current) return; const el = docScrollRef.current; const sx = e.clientX, sy = e.clientY, sl = el.scrollLeft, st = el.scrollTop; const move = (ev: any) => { el.scrollLeft = sl - (ev.clientX - sx); el.scrollTop = st - (ev.clientY - sy); }; const up = () => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up); }; document.addEventListener("mousemove", move); document.addEventListener("mouseup", up); }} onTouchStart={e => { if (!wsNarrow) return; const el = docScrollRef.current; if (!el) return; const tt = e.touches[0]; (el as any)._panX = tt.clientX; (el as any)._panY = tt.clientY; (el as any)._panL = el.scrollLeft; (el as any)._panT = el.scrollTop; }} onTouchMove={e => { if (!wsNarrow) return; const el = docScrollRef.current; if (!el) return; if (!(panMode || docZoom > 30)) return; const tt = e.touches[0]; if ((el as any)._panX === undefined) return; el.scrollLeft = (el as any)._panL - (tt.clientX - (el as any)._panX); el.scrollTop = (el as any)._panT - (tt.clientY - (el as any)._panY); }} onTouchEnd={() => { const el = docScrollRef.current; if (el) { (el as any)._panX = undefined; (el as any)._panY = undefined; } }}>
                {/* Stacked pages — Canva style: all pages visible, scroll page after page. Click a page to select it and edit it manually if you want. Lexi in the left chat does the main edit. */}
                {pdfLoading && (<div style={{ width: wsNarrow ? "100%" : "580px", minWidth: wsNarrow ? 0 as any : "580px", maxWidth: wsNarrow ? "580px" as any : "none" as any, flexShrink: 0, margin: "0 auto 44px", background: "white", display: "block", boxSizing: "border-box" as any, borderRadius: "10px", padding: "32px", textAlign: "center", fontSize: "13px", color: "#6B7280" }}>⏳ Rendering your real PDF — reading all pages…</div>)}
                {pdfError && (<div style={{ width: wsNarrow ? "100%" : "580px", minWidth: wsNarrow ? 0 as any : "580px", maxWidth: wsNarrow ? "580px" as any : "none" as any, flexShrink: 0, margin: "0 auto", background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: "10px", padding: "16px", textAlign: "center", fontSize: "12px", color: "#991B1B" }}>{pdfError}</div>)}
                {pdfPages.length > 0 && pdfPages.map((url, i) => (
                  <div data-doc-page={i} key={"pdf-" + i} onClick={e => { const r = (e.currentTarget as any).getBoundingClientRect(); const x = ((e.clientX - r.left) / r.width) * 100; const y = ((e.clientY - r.top) / r.height) * 100; setSelectedPage(i); setSelectedPara(i); if (manualOpen) { setOverlayDraft({ x, y }); setTextSelected(true); } }} style={{ width: "580px" /* FIX-MOBILE-ONLY: 30% first appearance = 0.6x fit width, 50% -> fit width, 200% -> 4x fit width, creates real horizontal scroll */, minWidth: "580px" as any, maxWidth: "none" as any, flexShrink: 0, margin: "0 auto 44px", background: "transparent", display: "block", boxSizing: "border-box" as any, border: "none", borderRadius: "0px", padding: "0px", boxShadow: "none", transform: docRotate ? `rotate(${docRotate}deg)` : "none" as any, transformOrigin: "top center", opacity: docLive ? 1 : 0.6, zoom: wsNarrow ? (autoFit * (docZoom / 50)) : (docZoom / 100) * autoFit /* FIX-MOBILE-V6: same zoom logic as desktop — scales page + icons + padding + gaps together, so mobile looks exactly like desktop */, cursor: "pointer", position: "relative" }}>
                    <div dir="ltr" onClick={(e) => e.stopPropagation()} style={{ display: "flex", flexDirection: "row", justifyContent: "space-between", alignItems: "center", width: "100%", boxSizing: "border-box", padding: "4px 6px 10px 6px" /* FIX-ICONS-POSITION: toolbar = exactly page width like desktop, Page left / icons right, no zoom trick that pushed icons off the page */, direction: "ltr", unicodeBidi: "isolate" as any, cursor: "default" }}>
                      <span dir="ltr" onClick={(e) => e.stopPropagation()} style={{ fontSize: "18px", fontWeight: 700, color: "#111", whiteSpace: "nowrap", cursor: "default", userSelect: "none" as any }}>Page {i + 1}</span>
                      <span dir="ltr" style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "12px", flexWrap: "wrap", fontSize: "28px", lineHeight: 1, color: "#111", whiteSpace: "nowrap", direction: "ltr" }}>
                        <span onClick={(e) => { e.stopPropagation(); goToPage(i + 2); }} title="Move page down" style={{ cursor: "pointer", fontWeight: 900, fontSize: "34px" }}>˅</span>
                        <span onClick={(e) => { e.stopPropagation(); goToPage(i); }} title="Move page up" style={{ cursor: "pointer", fontWeight: 900, fontSize: "34px" }}>˄</span>
                        <span onClick={(e) => { e.stopPropagation(); setHiddenPages(prev => prev.includes(i) ? prev.filter(x => x !== i) : [...prev, i]); }} title={hiddenPages.includes(i) ? "Show page" : "Hide page"} style={{ cursor: "pointer", opacity: hiddenPages.includes(i) ? 0.3 : 1, fontSize: "34px" }}>👁</span>
                        <span onClick={(e) => { e.stopPropagation(); setLockedPages(prev => prev.includes(i) ? prev.filter(x => x !== i) : [...prev, i]); }} title={lockedPages.includes(i) ? "Unlock page" : "Lock page"} style={{ cursor: "pointer", fontSize: "30px" }}>{lockedPages.includes(i) ? "🔒" : "🔓"}</span>
                        <span onClick={(e) => { e.stopPropagation(); if (lockedPages.includes(i)) return; setPdfPages(prev => { const next = [...prev]; next.splice(i + 1, 0, prev[i]); return next; }); }} title="Duplicate page" style={{ cursor: "pointer", fontSize: "30px", fontWeight: 800 }}>⧉</span>
                        <span onClick={(e) => { e.stopPropagation(); if (lockedPages.includes(i)) return; setPdfPages(prev => prev.filter((_, idx) => idx !== i)); }} title="Delete page" style={{ cursor: "pointer", fontSize: "32px", width: "38px", height: "38px", display: "inline-flex", alignItems: "center", justifyContent: "center", background: "#FEE2E2", color: "#DC2626", border: "2px solid #DC2626", borderRadius: "50%", lineHeight: 1 }}>🗑</span>
                        <span onClick={(e) => { e.stopPropagation(); setPdfPages(prev => { const next = [...prev]; next.splice(i + 1, 0, "BLANK_PAGE"); return next; }); setSelectedPage(i + 1); }} title="Add page" style={{ cursor: "pointer", fontSize: "30px", fontWeight: 900, width: "34px", height: "34px", display: "inline-flex", alignItems: "center", justifyContent: "center", border: "2px solid #111", borderRadius: "50%", lineHeight: 1 }}>+</span>
                      </span>
                    </div>
                    <div style={{ background: "white", border: selectedPage === i ? "2px solid #7C3AED" : "1px solid #E5E7EB", borderRadius: wsNarrow ? "0px" as any : "10px", padding: "16px", boxSizing: "border-box", boxShadow: wsNarrow ? "none" as any : (selectedPage === i ? "0 0 0 3px rgba(124,58,237,0.15), 0 8px 24px rgba(0,0,0,0.08)" : "0 8px 24px rgba(0,0,0,0.08)") }}>
                    <div style={{ position: "relative" }}>{(url === "BLANK_PAGE" ? (<div style={{ width: "100%", aspectRatio: "1 / 1.414" as any, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "6px", border: "1px solid #F3F4F6", background: "white", fontSize: "13px", color: "#9CA3AF", textAlign: "center", padding: "40px 0" }}>New blank page — ask Lexi what to put here.</div>) : (wsNarrow && pdfFile ? (<SharpPdfCanvas pdfFile={pdfFile} pageIndex={i} zoomFactor={autoFit * (docZoom / 50)} opacity={hiddenPages.includes(i) ? 0.25 : 1} />) : (<img src={url} alt={`Page ${i + 1}`} draggable={false} style={{ width: "100%", height: "auto", display: "block", borderRadius: "6px", border: "1px solid #F3F4F6", opacity: hiddenPages.includes(i) ? 0.25 : 1, imageRendering: "auto", WebkitFontSmoothing: "antialiased", textRendering: "optimizeLegibility" as any }} />)))}{overlays.filter(o => o.page === i).map(o => (<div key={o.id} onClick={e => { e.stopPropagation(); }} style={{ position: "absolute", left: `${o.x}%`, top: `${o.y}%`, background: o.highlight === "transparent" ? "rgba(255,255,255,0.95)" : o.highlight, border: "1px dashed #7C3AED", borderRadius: "4px", padding: "4px 8px", fontSize: `${o.size}px`, fontFamily: o.font, fontWeight: o.bold ? 800 : 400, fontStyle: o.italic ? "italic" : "normal", textDecoration: o.underline ? "underline" : "none", color: o.color, textAlign: o.align as any, cursor: "text", maxWidth: "70%", boxShadow: "0 2px 8px rgba(0,0,0,0.12)" }}>{o.text}<button onClick={e => { e.stopPropagation(); setOverlays(prev => prev.filter(x => x.id !== o.id)); }} style={{ marginLeft: "8px", background: "white", border: "1px solid #E5E7EB", borderRadius: "999px", width: "18px", height: "18px", fontSize: "10px", cursor: "pointer" }}>✕</button></div>))}
                {manualOpen && overlayDraft && selectedPage === i && (<><div style={{ position: "absolute", left: `${overlayDraft.x}%`, top: `${overlayDraft.y}%`, width: "120px", height: "28px", transform: "translate(-50%, -50%)", border: "2px dashed #7C3AED", borderRadius: "6px", background: "#F5F3FF", opacity: 0.7, pointerEvents: "none" as any, zIndex: 4 }} /><div onClick={e => e.stopPropagation()} style={{ margin: "4px 0 8px", background: "#F5F3FF", border: "1px solid #DDD6FE", borderRadius: "10px", padding: "6px", display: "flex", gap: "6px", alignItems: "center", width: "100%", boxSizing: "border-box", direction: "ltr" }}><input autoFocus value={overlayText} onChange={e => setOverlayText(e.target.value)} placeholder="عدّل هاد السطر هنا…" style={{ flex: 1, minWidth: "120px", background: "white", border: "1px solid #E5E7EB", borderRadius: "999px", padding: "7px 12px", fontSize: "12px", outline: "none", color: "#111", fontFamily: "inherit", textAlign: isArabicFile ? "right" : "left" }} /><button onClick={() => { if (!overlayText.trim()) return; let txt = overlayText.trim(); if (textCase === "upper") txt = txt.toUpperCase(); if (textCase === "lower") txt = txt.toLowerCase(); setOverlays(prev => [...prev, { id: Date.now(), page: i, text: txt, bold: overlayBold, italic: overlayItalic, underline: overlayUnderline, size: overlaySize, color: overlayColor, x: overlayDraft.x, y: overlayDraft.y, font: overlayFont, align: overlayAlign, highlight: overlayHighlight }]); setOverlayText(""); setOverlayDraft(null); setTextSelected(false); }} style={{ background: "#7C3AED", color: "white", border: "none", borderRadius: "999px", padding: "7px 14px", fontSize: "11px", fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>Place ✓</button><button onClick={() => { setOverlayDraft(null); setTextSelected(false); }} style={{ background: "white", border: "1px solid #E5E7EB", borderRadius: "999px", padding: "7px 10px", fontSize: "11px", cursor: "pointer" }}>✕</button></div></>)}</div>
                  </div>
                  </div>
                ))}
                {pdfPages.length > 0 && (<div style={{ fontSize: "11px", color: "#6B7280" }}>✓ {pdfPages.filter(u => u !== "BLANK_PAGE").length} real pages from your file — scroll to see them all, page after page.</div>)}
                {docText ? (
                  <>
                    {Array.from({ length: Math.max(1, Math.ceil(docText.split("\n").length / 28)) }).map((_, pageIdx) => {
                      const lines = docText.split("\n");
                      const perPage = 28; // TXT has no original pagination: 28 lines = 1 page, so a long file shows ALL pages, not just 3
                      const chunk = lines.slice(pageIdx * perPage, (pageIdx + 1) * perPage).join("\n");
                      if (!chunk && pageIdx > 0) return null;
                      return (
                        <div key={pageIdx} onClick={() => { setSelectedPage(pageIdx); setSelectedPara(pageIdx); setTextSelected(false); }} style={{ width: "580px", minWidth: "580px" as any, maxWidth: "none" as any, flexShrink: 0, margin: "0 auto 44px", background: "transparent", display: "block", boxSizing: "border-box" as any, border: "none", borderRadius: "0px", padding: "0px", boxShadow: "none", transform: docRotate ? `rotate(${docRotate}deg)` : "none" as any, transformOrigin: "top center", opacity: docLive ? 1 : 0.6, zoom: wsNarrow ? (autoFit * (docZoom / 50)) : (docZoom / 100) * autoFit, cursor: "pointer", position: "relative" }}>
                    <div dir="ltr" onClick={(e) => e.stopPropagation()} style={{ display: "flex", flexDirection: "row", justifyContent: "space-between", alignItems: "center", width: "100%", boxSizing: "border-box", padding: "4px 6px 10px 6px", direction: "ltr", unicodeBidi: "isolate" as any, cursor: "default" }}><span dir="ltr" onClick={(e) => e.stopPropagation()} style={{ fontSize: "18px", fontWeight: 700, color: "#111", whiteSpace: "nowrap", cursor: "default", userSelect: "none" as any }}>Page {pageIdx + 1}</span><span dir="ltr" style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "12px", flexWrap: "wrap", fontSize: "28px", lineHeight: 1, color: "#111", whiteSpace: "nowrap", direction: "ltr" }}><span onClick={(e) => { e.stopPropagation(); if (lockedPages.includes(pageIdx)) return; setDocText((prev: string) => { const ls = prev.split("\n"); const pp = 28; const a = pageIdx * pp; const b = (pageIdx + 1) * pp; if (b >= ls.length) return prev; const c1 = ls.slice(a, b); const c2 = ls.slice(b, b + pp); return [...ls.slice(0, a), ...c2, ...c1, ...ls.slice(b + pp)].join("\n"); }); }} title="Move page down" style={{ cursor: "pointer", fontWeight: 900, fontSize: "34px" }}>˅</span><span onClick={(e) => { e.stopPropagation(); if (lockedPages.includes(pageIdx)) return; setDocText((prev: string) => { const ls = prev.split("\n"); const pp = 28; const a = pageIdx * pp; if (a === 0) return prev; const c0 = ls.slice(a - pp, a); const c1 = ls.slice(a, a + pp); return [...ls.slice(0, a - pp), ...c1, ...c0, ...ls.slice(a + pp)].join("\n"); }); }} title="Move page up" style={{ cursor: "pointer", fontWeight: 900, fontSize: "34px" }}>˄</span><span onClick={(e) => { e.stopPropagation(); setHiddenPages(prev => prev.includes(pageIdx) ? prev.filter(x => x !== pageIdx) : [...prev, pageIdx]); }} title={hiddenPages.includes(pageIdx) ? "Show page" : "Hide page"} style={{ cursor: "pointer", opacity: hiddenPages.includes(pageIdx) ? 0.3 : 1, fontSize: "34px" }}>👁</span><span onClick={(e) => { e.stopPropagation(); setLockedPages(prev => prev.includes(pageIdx) ? prev.filter(x => x !== pageIdx) : [...prev, pageIdx]); }} title={lockedPages.includes(pageIdx) ? "Unlock page" : "Lock page"} style={{ cursor: "pointer", fontSize: "30px" }}>{lockedPages.includes(pageIdx) ? "🔒" : "🔓"}</span><span onClick={(e) => { e.stopPropagation(); if (lockedPages.includes(pageIdx)) return; setDocText((prev: string) => { const ls = prev.split("\n"); const pp = 28; const a = pageIdx * pp; const chunk = ls.slice(a, a + pp); return [...ls.slice(0, a + pp), ...chunk, ...ls.slice(a + pp)].join("\n"); }); }} title="Duplicate page" style={{ cursor: "pointer", fontSize: "30px", fontWeight: 800 }}>⧉</span><span onClick={(e) => { e.stopPropagation(); if (lockedPages.includes(pageIdx)) return; setDocText((prev: string) => { const ls = prev.split("\n"); const pp = 28; const a = pageIdx * pp; return [...ls.slice(0, a), ...ls.slice(a + pp)].join("\n"); }); }} title="Delete page" style={{ cursor: "pointer", fontSize: "32px", width: "38px", height: "38px", display: "inline-flex", alignItems: "center", justifyContent: "center", background: "#FEE2E2", color: "#DC2626", border: "2px solid #DC2626", borderRadius: "50%", lineHeight: 1 }}>🗑</span><span onClick={(e) => { e.stopPropagation(); setDocText((prev: string) => { const ls = prev.split("\n"); const pp = 28; const a = (pageIdx + 1) * pp; const blank = Array(pp).fill(""); return [...ls.slice(0, a), ...blank, ...ls.slice(a)].join("\n"); }); setSelectedPage(pageIdx + 1); }} title="Add page" style={{ cursor: "pointer", fontSize: "30px", fontWeight: 900, width: "34px", height: "34px", display: "inline-flex", alignItems: "center", justifyContent: "center", border: "2px solid #111", borderRadius: "50%", lineHeight: 1 }}>+</span></span></div>
                    <div style={{ background: "white", border: selectedPage === pageIdx ? "2px solid #7C3AED" : "1px solid #E5E7EB", borderRadius: "10px", padding: "28px 32px", height: "820px", overflow: "hidden" as any, aspectRatio: "1 / 1.414" as any, boxShadow: selectedPage === pageIdx ? "0 0 0 3px rgba(124,58,237,0.15), 0 8px 24px rgba(0,0,0,0.08)" : "0 8px 24px rgba(0,0,0,0.08)" }}>
                          <div style={{ fontSize: "13px", lineHeight: 1.8, color: "#1F2937", fontFamily: isCodeFile ? "monospace" : "'Segoe UI', sans-serif", whiteSpace: "pre-wrap", wordBreak: "break-word", textAlign: isArabicFile ? "right" : "left", direction: isArabicFile ? "rtl" : "ltr" }}>
                            {chunk.split("\n").map((line, li) => {
                              const globalIdx = pageIdx * perPage + li;
                              const isSel = editingLine === globalIdx;
                              if (!line.trim()) return (<div key={li} style={{ height: "8px" }} />);
                              return (
                                <div key={li}>
                                  <div onClick={e => { e.stopPropagation(); setSelectedPage(pageIdx); setSelectedPara(pageIdx); setTextSelected(true); setEditingLine(globalIdx); setOverlayText(line); setOverlayDraft({ x: 18, y: 22 }); }} style={{ cursor: "text", padding: "6px 8px", borderRadius: "6px", background: isSel ? "#F5F3FF" : "transparent", outline: isSel ? "2px dashed #7C3AED" : "none" }}>{line || "\u00a0"}</div>
                                  {isSel && textSelected && (
                                    <div onClick={e => e.stopPropagation()} style={{ margin: "4px 0 8px", background: "#F5F3FF", border: "1px solid #DDD6FE", borderRadius: "10px", padding: "6px", display: "flex", gap: "6px", alignItems: "center", width: "100%", boxSizing: "border-box", direction: "ltr" }}>
                                      <input autoFocus value={overlayText} onChange={e => setOverlayText(e.target.value)} placeholder="عدّل هاد السطر هنا…" style={{ flex: 1, minWidth: "120px", background: "white", border: "1px solid #E5E7EB", borderRadius: "999px", padding: "7px 12px", fontSize: "12px", outline: "none", color: "#111", fontFamily: "inherit", textAlign: isArabicFile ? "right" : "left" }} />
                                      <button onClick={() => { const idx = editingLine; if (idx === null) return; const all = docText.split("\n"); all[idx] = overlayText; setDocText(all.join("\n")); const done = overlayText; setOverlayText(""); setTextSelected(false); setEditingLine(null); setOverlayDraft(null); setWsMsgs(prev => [...prev, { role: "lexi", text: `✓ تم تعديل السطر ${idx + 1}: “${done.slice(0, 40)}”` }]); }} style={{ background: "#7C3AED", color: "white", border: "none", borderRadius: "999px", padding: "7px 14px", fontSize: "11px", fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap" }}>Place ✓</button>
                                      <button onClick={() => { setTextSelected(false); setEditingLine(null); setOverlayDraft(null); }} style={{ background: "white", border: "1px solid #E5E7EB", borderRadius: "999px", padding: "7px 10px", fontSize: "11px", cursor: "pointer" }}>✕</button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          <div style={{ fontSize: "11px", color: "#6B7280", marginTop: "8px" }}>{textSelected && selectedPage === pageIdx ? "✏️ Text selected — type the new word here ↓" : "Click this text to select it — text tools appear on top like Canva"}</div>
                          {textSelected && selectedPage === pageIdx && editingLine === null && (<div onClick={e => e.stopPropagation()} style={{ marginTop: "8px", background: "#F5F3FF", border: "1px solid #DDD6FE", borderRadius: "10px", padding: "8px", display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", width: "100%", boxSizing: "border-box" }}><input autoFocus value={overlayText} onChange={e => setOverlayText(e.target.value)} placeholder="Type the new word / sentence…" style={{ flex: 1, background: "white", border: "1px solid #E5E7EB", borderRadius: "999px", padding: "7px 12px", fontSize: "12px", outline: "none", color: "#111" }} /><button onClick={() => { if (!overlayText.trim()) return; let txt = overlayText.trim(); if (textCase === "upper") txt = txt.toUpperCase(); if (textCase === "lower") txt = txt.toLowerCase(); setOverlays(prev => [...prev, { id: Date.now(), page: pageIdx, text: txt, bold: overlayBold, italic: overlayItalic, underline: overlayUnderline, size: overlaySize, color: overlayColor, x: 18, y: 22, font: overlayFont, align: overlayAlign, highlight: overlayHighlight }]); setOverlayText(""); setTextSelected(false); setOverlayDraft(null); setWsMsgs(prev => [...prev, { role: "lexi", text: `✓ Manual text placed on Page ${pageIdx + 1}: “${txt}”` }]); }} style={{ background: "#7C3AED", color: "white", border: "none", borderRadius: "999px", padding: "7px 14px", fontSize: "11px", fontWeight: 700, cursor: "pointer" }}>Place ✓</button><button onClick={() => { setTextSelected(false); setOverlayDraft(null); }} style={{ background: "white", border: "1px solid #E5E7EB", borderRadius: "999px", padding: "7px 10px", fontSize: "11px", cursor: "pointer" }}>✕</button></div>)}
                        </div>
                        </div>
                      );
                    })}
                  </>
                ) : null}
                {Array.from({ length: extraPages }).map((_, i) => (
                  <div key={"extra-" + i} onClick={() => setSelectedPage(3 + i)} style={{ width: "580px" /* FIX-MOBILE-ONLY: 30% first appearance = 0.6x fit width, 50% -> fit width, 200% -> 4x fit width, creates real horizontal scroll */, minWidth: "580px" as any, maxWidth: "none" as any, flexShrink: 0, margin: "0 auto 44px", background: "white", display: "block", boxSizing: "border-box" as any, border: selectedPage === 3 + i ? "2px solid #7C3AED" : "1px solid #E5E7EB", borderRadius: "10px", padding: "28px 32px", height: "820px", overflow: "hidden" as any, aspectRatio: "1 / 1.414" as any, boxShadow: "0 8px 24px rgba(0,0,0,0.08)", transform: docRotate ? `rotate(${docRotate}deg)` : "none" as any, transformOrigin: "top center", opacity: docLive ? 1 : 0.6, zoom: wsNarrow ? (autoFit * (docZoom / 50)) : (docZoom / 100) * autoFit /* FIX-MOBILE-V6: same zoom logic as desktop — scales page + icons + padding + gaps together, so mobile looks exactly like desktop */, cursor: "pointer" }}>
                    <div dir="ltr" onClick={(e) => e.stopPropagation()} style={{ display: "flex", flexDirection: "row", justifyContent: "flex-start", alignItems: "center", gap: "10px", width: "auto", minHeight: "34px", boxSizing: "border-box", padding: "4px 6px 10px 6px" /* FIX-ICONS-POSITION: toolbar = exactly page width like desktop, Page left / icons right, no zoom trick that pushed icons off the page */, direction: "ltr", cursor: "default" }}><span dir="ltr" onClick={(e) => e.stopPropagation()} style={{ fontSize: "14px", fontWeight: 700, color: "#111", whiteSpace: "nowrap", flexShrink: 0, marginRight: "auto", cursor: "default", userSelect: "none" as any }}>Page {4 + i}</span><span dir="ltr" style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: "12px", flexWrap: "nowrap" as any, flexShrink: 0, fontSize: "24px", lineHeight: 1, color: "#111", whiteSpace: "nowrap" }}><span onClick={(e) => { e.stopPropagation(); goToPage(4 + i + 1); }} title="Move page down" style={{ cursor: "pointer", fontWeight: 900, fontSize: "30px" }}>˅</span><span onClick={(e) => { e.stopPropagation(); goToPage(4 + i - 1); }} title="Move page up" style={{ cursor: "pointer", fontWeight: 900, fontSize: "30px" }}>˄</span><span onClick={(e) => { e.stopPropagation(); setHiddenPages(prev => prev.includes(3 + i) ? prev.filter(x => x !== 3 + i) : [...prev, 3 + i]); }} title="Hide page" style={{ cursor: "pointer", fontSize: "30px" }}>👁</span><span onClick={(e) => { e.stopPropagation(); setLockedPages(prev => prev.includes(3 + i) ? prev.filter(x => x !== 3 + i) : [...prev, 3 + i]); }} title="Lock / Unlock page" style={{ cursor: "pointer" }}>{lockedPages.includes(3 + i) ? "🔒" : "🔓"}</span><span onClick={(e) => { e.stopPropagation(); setExtraPages(extraPages + 1); }} title="Duplicate page" style={{ cursor: "pointer", fontSize: "26px", fontWeight: 800 }}>⧉</span><span onClick={(e) => { e.stopPropagation(); setExtraPages(Math.max(0, extraPages - 1)); }} title="Delete page" style={{ cursor: "pointer", fontSize: "28px", width: "34px", height: "34px", display: "inline-flex", alignItems: "center", justifyContent: "center", background: "#FEE2E2", color: "#DC2626", border: "2px solid #DC2626", borderRadius: "50%", lineHeight: 1 }}>🗑</span><span onClick={(e) => { e.stopPropagation(); setExtraPages(extraPages + 1); }} title="Add page" style={{ cursor: "pointer", fontSize: "26px", fontWeight: 900, width: "30px", height: "30px", display: "inline-flex", alignItems: "center", justifyContent: "center", border: "2px solid #111", borderRadius: "50%", lineHeight: 1 }}>+</span></span></div>
                    <div style={{ fontSize: "13px", color: "#6B7280", textAlign: "center", padding: "40px 0" }}>New blank page — ask Lexi what to put here.</div>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px", width: "100%", margin: "0 auto 2px", flexShrink: 0 }}>
                <button onClick={() => { setExtraPages(extraPages + 1); requestAnimationFrame(() => { const el = docScrollRef.current; if (el) el.scrollTop = el.scrollHeight; }); }} style={{ display: "inline-block", margin: 0, background: "white", border: "1px dashed #D1D5DB", borderRadius: "999px", padding: "10px 18px", fontSize: "12px", fontWeight: 600, cursor: "pointer", color: "#111", boxShadow: "0 2px 8px rgba(0,0,0,0.05)" }}>+ Add page</button>
                <div style={{ margin: 0, fontSize: "11px", fontWeight: 600, color: "#374151", background: "rgba(255,255,255,0.85)", borderRadius: "8px", padding: "4px 10px" }}>Scroll — all pages are here.</div>
              </div>
<div style={{ flexShrink: 0, margin: "6px auto 8px", background: "white", border: "1px solid #E5E7EB", borderRadius: "999px", boxShadow: "0 4px 12px rgba(0,0,0,0.08)", padding: "3px 8px", display: wsNarrow ? "none" as any : "flex" as any, alignItems: "center", gap: "12px", fontSize: "10px", whiteSpace: "nowrap", maxWidth: "380px", width: "max-content" }}>
                <span style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: "4px" }}>📄 <input value={goToPageInput ?? String((selectedPage ?? 0) + 1)} onChange={(e) => setGoToPageInput(e.target.value.replace(/[^0-9]/g, ""))} onFocus={(e) => { setGoToPageInput(String((selectedPage ?? 0) + 1)); (e.target as any).select(); }} onBlur={() => { if (goToPageInput !== null && goToPageInput !== "") goToPage(Number(goToPageInput)); setGoToPageInput(null); }} onKeyDown={(e) => { if (e.key === "Enter") { goToPage(Number((e.target as any).value)); setGoToPageInput(null); (e.target as any).blur(); } }} title="Type a page number + Enter to jump" placeholder="Page" style={{ width: "44px", border: "1.5px solid #2563EB", borderRadius: "6px", padding: "3px 6px", fontSize: "11px", fontWeight: 700, textAlign: "center", outline: "none", background: "#EFF6FF", color: "#1E40AF" }} /> / {pdfPages.length > 0 ? pdfPages.length : extraPages} <span style={{ paddingLeft: "6px" }}>الصفحات</span></span>
                <span style={{ width: "1px", height: "16px", background: "#E5E7EB" }} />
                <button onClick={() => setDocZoom(() => { const s = [30, 50, 70, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400]; const n = [...s].reverse().find((v) => v < docZoom); return n !== undefined ? n : Math.max(10, docZoom - 20); }) /* FIX-V7-ZOOM: ... -> 140 -> 120 -> 100 -> 70 -> 50 -> 30 */} style={{ background: "white", border: "none", cursor: "pointer", fontSize: "13px", fontWeight: 700, padding: "0 4px" }}>−</button>
                <span style={{ fontWeight: 700, minWidth: "40px", textAlign: "center" }}>{docZoom}%</span>
                <button onClick={() => setDocZoom(() => { const s = [30, 50, 70, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400]; const n = s.find((v) => v > docZoom); return n !== undefined ? n : Math.min(400, docZoom + 20); }) /* FIX-V7-ZOOM: 30 -> 50 -> 70 -> 100 -> 120 -> 140 ... */} style={{ background: "white", border: "none", cursor: "pointer", fontSize: "13px", fontWeight: 700, padding: "0 4px" }}>+</button>
                <button onClick={() => setDocZoom(30)} style={{ background: "#F3F4F6", border: "1px solid #E5E7EB", borderRadius: "999px", padding: "4px 10px", fontSize: "11px", cursor: "pointer" }}>Fit</button>
                <span style={{ width: "1px", height: "16px", background: "#E5E7EB" }} />
                <button onClick={() => setPanMode(!panMode)} style={{ background: panMode ? "#7C3AED" : "white", color: panMode ? "white" : "#111", border: "1px solid #E5E7EB", borderRadius: "999px", padding: "4px 10px", fontSize: "11px", fontWeight: 700, cursor: "pointer" }}>{panMode ? "✋ Panning" : "✋ Pan"}</button>
              </div>
            </div>
            {/* Queue — Add files: files wait their turn here. Click one to move it to the editing area. */}
            <WorkspaceQueuePanel ws={ws} />
                      </div>
  );
}
