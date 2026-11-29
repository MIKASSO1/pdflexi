import { useEffect, useLayoutEffect, useRef, useState } from "react";

export type ChatMode = "free" | "local" | "cloud";

export type ChatModeSelectProps = {
  isSun: boolean;
  isProPlan: boolean;
  middleText: string;
  middleMuted: string;
  middleCard: string;
  middleCardBorder: string;
  menuPlacement?: "above" | "below" | "center";
};

const PRO_LOCK_MESSAGE = "Cloud and Local modes are available on Pro plans. Upgrade to unlock them.";
const LOCAL_NOTICE = "Local mode downloads the large model to your device first — it can take a while, and your device needs enough memory and CPU to run it.";

export function ChatModeSelect({ isSun, isProPlan, middleText, middleMuted, middleCard, middleCardBorder, menuPlacement = "above" }: ChatModeSelectProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<ChatMode>("free");
  const [notice, setNotice] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [centerBox, setCenterBox] = useState({ left: 0, width: 248 });

  useLayoutEffect(() => {
    if (!open || menuPlacement !== "center") return;
    const measure = () => {
      const wrap = wrapRef.current;
      const card = wrap?.closest(".chatCard");
      if (!wrap || !(card instanceof HTMLElement)) return;
      const wrapRect = wrap.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const width = Math.max(200, Math.min(248, cardRect.width - 24, window.innerWidth - 32));
      const start = cardRect.left - wrapRect.left + 12;
      const end = cardRect.right - wrapRect.left - width - 12;
      const centered = cardRect.left + cardRect.width / 2 - wrapRect.left - width / 2;
      setCenterBox({ left: end >= start ? Math.max(start, Math.min(centered, end)) : start, width });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open, menuPlacement]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 7000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [open]);

  const pick = (next: ChatMode) => {
    if (!isProPlan) {
      setOpen(false);
      setNotice(PRO_LOCK_MESSAGE);
      return;
    }
    setMode(next);
    setNotice(next === "local" ? LOCAL_NOTICE : null);
    setOpen(false);
  };

  const label = mode === "free" ? "Free" : mode === "local" ? "Local" : "Cloud";
  const menuBg = middleCard;

  return (
    <div className="modeSelectWrap" ref={wrapRef} onClick={(e) => e.stopPropagation()}>
      <button className="modeSelectBtn" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} title="Workspace mode" style={{ height: "36px", padding: "0 8px", display: "flex", alignItems: "center", gap: "6px", borderRadius: "8px", background: isSun ? "#F3F4F6" : "rgba(255,255,255,0.06)", border: `1px solid ${middleCardBorder}`, color: middleMuted, fontSize: "12px", fontWeight: 500, cursor: "pointer" }}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="2 3" strokeLinecap="round"><path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" /></svg>
        <span>{label}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
      </button>

      {open && (
        <div role="listbox" className={menuPlacement === "center" ? "modeMenuCentered" : undefined} style={{ position: "absolute", ...(menuPlacement === "center" ? { top: "calc(100% + 8px)", left: `${centerBox.left}px` } : menuPlacement === "below" ? { top: "calc(100% + 8px)", right: "8px", maxWidth: "calc(100vw - 32px)" } : { bottom: "calc(100% + 8px)", right: 0 }), width: menuPlacement === "center" ? `${centerBox.width}px` : "248px", background: menuBg, border: `1px solid ${middleCardBorder}`, borderRadius: "12px", boxShadow: "0 12px 32px rgba(0,0,0,0.35)", padding: "6px", zIndex: 60 }}>
          <button role="option" aria-selected={mode === "local"} onClick={() => pick("local")} style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", borderRadius: "8px", padding: "8px 10px", cursor: "pointer" }}>
            <div style={{ fontSize: "12.5px", fontWeight: 600, color: middleText }}>Work locally</div>
            <div style={{ fontSize: "11px", color: middleMuted, marginTop: "2px" }}>Runs the large model on your device</div>
          </button>
          <button role="option" aria-selected={mode === "cloud"} onClick={() => pick("cloud")} style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", borderRadius: "8px", padding: "8px 10px", cursor: "pointer" }}>
            <div style={{ fontSize: "12.5px", fontWeight: 600, color: middleText }}>Work via server</div>
            <div style={{ fontSize: "11px", color: middleMuted, marginTop: "2px" }}>Sends your files to Lexi on the server</div>
          </button>
        </div>
      )}

      {notice && (
        <div role="status" style={{ position: "absolute", bottom: "calc(100% + 10px)", right: 0, width: "244px", background: menuBg, border: `1px solid ${middleCardBorder}`, borderRadius: "10px", boxShadow: "0 10px 26px rgba(0,0,0,0.35)", padding: "10px 12px", fontSize: "11px", lineHeight: 1.5, color: notice === PRO_LOCK_MESSAGE ? (isSun ? "#B91C1C" : "#F87171") : middleMuted, zIndex: 70 }}>
          {notice}
        </div>
      )}
    </div>
  );
}
