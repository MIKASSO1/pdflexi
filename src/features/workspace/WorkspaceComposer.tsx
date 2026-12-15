import { useEffect, useRef } from "react";
import type { WorkspaceState } from "./useWorkspace";
import { ChatModeSelect } from "../chat/ChatModeSelect";
import { MicButton, SpeechError } from "../chat/MicButton";
import { useSpeechToText } from "../chat/useSpeechToText";
import { toolShortLabel } from "../../data/toolCatalog";
import { runChatTurn } from "../../core/engines/setup.ts";
import { proHealth } from "../../core/engines/proEngine.ts";
import { t } from "../../i18n/index.ts";

// One composer for both the desktop workspace panel and the phone Lexi tab,
// so microphone, mode picker and the height cap never drift apart.
export function WorkspaceComposer({ ws }: { ws: WorkspaceState }) {
  const {
    wsAttached,
    setWsAttached,
    wsFileRef,
    queueFileRef,
    setQueueFileObjs,
    setQueueFiles,
    setQueuePickerLoading,
    wsMsgs,
    setWsMsgs,
    setRedoMsgs,
    wsInput,
    setWsInput,
    wsTool,
  } = ws;
  const speech = useSpeechToText({ getText: () => wsInput, setText: setWsInput });
  const boxRef = useRef<HTMLTextAreaElement>(null);

  // Follow the text both ways: grow while typing, shrink back as text is removed or sent.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 40), 120)}px`;
  }, [wsInput]);

  const queueFile = (name: string) => setWsMsgs((prev) => [...prev, { role: "lexi", text: `✓ ${name} added to the queue — it waits its turn. Click it in the queue to move it to the editing area.` }]);

  // One health read when the composer mounts: the pool's own state, no work started.
  useEffect(() => {
    void proHealth();
  }, []);

  const send = () => {
    if (!wsInput.trim()) return;
    speech.stop();
    const text = wsInput;
    const history = wsMsgs
      .filter((msg) => msg.role === "user" || msg.role === "lexi")
      .map((msg) => ({ role: msg.role as "user" | "lexi", text: msg.text }));
    setWsInput("");
    setWsMsgs((prev) => [...prev, { role: "user", text }]);
    setRedoMsgs([]);
    // Sent with the conversation so far, so the model remembers its last
    // answers (Lexi Small keeps context across messages).
    void runChatTurn(text, history).then((turn) => {
      if (turn.text)
        setWsMsgs((later) => [...later, { role: "lexi", text: turn.text }]);
    });
  };

  return (
    <div style={{ padding: "12px", borderTop: "1px solid rgba(255,255,255,0.06)", display: "flex", flexDirection: "column", gap: "8px", flexShrink: 0 }}>
      {wsAttached && (<div style={{ display: "flex", alignItems: "center", gap: "8px", background: "rgba(59,130,246,0.15)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: "999px", padding: "6px 10px", fontSize: "12px", color: "white" }}><span>📎</span><span style={{ flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{wsAttached}</span><button onClick={() => setWsAttached(null)} aria-label="Remove attachment" style={{ border: "none", background: "transparent", color: "rgba(255,255,255,0.6)", cursor: "pointer", fontSize: "12px" }}>✕</button></div>)}
      <input type="file" ref={queueFileRef} style={{ display: "none" }} accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.gif,.mp4,.mov,.txt,.rtf,.json,.csv" onChange={e => { setQueuePickerLoading(false); const f = e.target.files?.[0]; if (f) { setQueueFileObjs(prev => ({ ...prev, [f.name]: f })); setQueueFiles(prev => [...prev, f.name]); queueFile(f.name); } e.target.value = ""; }} />
      <input type="file" ref={wsFileRef} style={{ display: "none" }} accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.gif,.mp4,.mov,.txt,.rtf" onChange={e => { const f = e.target.files?.[0]; if (f) { setWsAttached(f.name); setQueueFileObjs(prev => ({ ...prev, [f.name]: f })); setQueueFiles(prev => [...prev, f.name]); queueFile(f.name); } e.target.value = ""; }} />
      {speech.error && (<SpeechError message={speech.error} onDismiss={speech.dismissError} light={false} />)}
      <textarea ref={boxRef} value={wsInput} rows={1} onChange={e => { setWsInput(e.target.value); speech.noteEdit(e.target.value); }} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && wsInput.trim()) { e.preventDefault(); send(); } }} placeholder={t("workspace.composer", undefined, { tool: toolShortLabel(wsTool).toLowerCase() })} style={{ width: "100%", background: "transparent", border: "none", padding: "8px 4px 2px", fontSize: "13px", color: "white", outline: "none", resize: "none" as any, overflowY: "auto" as any, maxHeight: "120px", minHeight: "40px", lineHeight: 1.5, whiteSpace: "pre-wrap" as any, wordBreak: "break-word" as any, fontFamily: "inherit", boxSizing: "border-box" as any }} />
      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <button onClick={() => { wsFileRef.current?.click(); }} title="Attach file" aria-label="Attach file" style={{ width: "34px", height: "34px", borderRadius: "999px", background: "transparent", color: "rgba(255,255,255,0.6)", border: "1px solid rgba(255,255,255,0.15)", cursor: "pointer", display: "grid", placeItems: "center", fontSize: "19px", flexShrink: 0 }}>+</button>
        <div style={{ flex: 1 }} />
        <ChatModeSelect isSun={false} isProPlan={false} middleText="#FFFFFF" middleMuted="rgba(255,255,255,0.6)" middleCard="#18181E" middleCardBorder="rgba(255,255,255,0.12)" />
        <MicButton recording={speech.recording} onClick={() => speech.toggle(wsInput)} color="rgba(255,255,255,0.6)" size={34} />
        <button onClick={() => send()} title="Send" aria-label="Send" style={{ width: "34px", height: "34px", borderRadius: "999px", background: wsInput.trim() ? "white" : "rgba(255,255,255,0.15)", color: wsInput.trim() ? "black" : "rgba(255,255,255,0.4)", border: "none", cursor: wsInput.trim() ? "pointer" : "default", flexShrink: 0 }}>▶</button>
      </div>
    </div>
  );
}
