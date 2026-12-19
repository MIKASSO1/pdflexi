import { useEffect, useRef, useState } from "react";
import type { WorkspaceState } from "./useWorkspace";
import { ChatModeSelect } from "../chat/ChatModeSelect";
import { MicButton, SpeechError } from "../chat/MicButton";
import { useSpeechToText } from "../chat/useSpeechToText";
import { toolShortLabel } from "../../data/toolCatalog";
import { runChatTurn } from "../../core/engines/setup.ts";
import {
  clearOwnerTest,
  ownerTestStatus,
  proHealthDetailed,
  unlockOwnerTest,
} from "../../core/engines/proEngine.ts";
import type { ProDocument, ProHistoryTurn } from "../../core/engines/proEngine.ts";
import { classifyDocumentTask } from "../../core/router/chatIntent.ts";
import { t } from "../../i18n/index.ts";

// Waiting for the model's first token is its own visible state; the buttons
// stay usable and Stop cancels the request on the server too.
type TurnState = "idle" | "starting" | "streaming" | "done" | "error";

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
    setWsMsgs,
    setRedoMsgs,
    wsInput,
    setWsInput,
    wsTool,
  } = ws;
  const speech = useSpeechToText({ getText: () => wsInput, setText: setWsInput });
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [turnState, setTurnState] = useState<TurnState>("idle");

  // Follow the text both ways: grow while typing, shrink back as text is removed or sent.
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 40), 120)}px`;
  }, [wsInput]);

  const queueFile = (name: string) => setWsMsgs((prev) => [...prev, { role: "lexi", text: `✓ ${name} added to the queue — it waits its turn. Click it in the queue to move it to the editing area.` }]);

  const [owner, setOwner] = useState(ownerTestStatus);
  const [ownerOpen, setOwnerOpen] = useState(false);
  const [ownerInput, setOwnerInput] = useState("");
  const [ownerBusy, setOwnerBusy] = useState(false);
  const [ownerError, setOwnerError] = useState("");

  // One health read when the composer mounts: the pool's own state, no work started.
  // It also re-validates a token kept in this tab's sessionStorage on the server.
  useEffect(() => {
    void proHealthDetailed().then(() => setOwner(ownerTestStatus()));
  }, []);

  const submitOwner = async () => {
    if (ownerBusy || !ownerInput.trim()) return;
    setOwnerBusy(true);
    setOwnerError("");
    const result = await unlockOwnerTest(ownerInput);
    setOwnerBusy(false);
    setOwner(ownerTestStatus());
    if (result.ok) {
      setOwnerInput("");
      setOwnerOpen(false);
    } else {
      setOwnerError(result.error);
    }
  };

  const clearOwner = () => {
    clearOwnerTest();
    setOwner(ownerTestStatus());
    setOwnerInput("");
    setOwnerError("");
    setOwnerOpen(false);
  };

  const stop = () => {
    abortRef.current?.abort();
  };

  // The loaded document's text for a Pro document task: PDF pages when a PDF is
  // open (bounded), or the plain text of a text file. Nothing is sent without one.
  const readDocument = async (): Promise<ProDocument | null> => {
    const pdf = (ws as any).pdfFile;
    if (pdf && typeof pdf.arrayBuffer === "function") {
      try {
        const { readPdfText } = await import("../../core/engines/pdfEngine.ts");
        const read = await readPdfText(new Uint8Array(await pdf.arrayBuffer()), { limit: 40 });
        if (read.ok && read.pages.length > 0) {
          return { pages: read.pages.map((p: { number: number; text: string }) => ({ page: p.number, text: p.text })) };
        }
      } catch {
        return null;
      }
      return null;
    }
    const docText = (ws as any).docText;
    if (typeof docText === "string" && docText.trim()) return { text: docText.slice(0, 60000) };
    return null;
  };

  const send = async () => {
    if (!wsInput.trim() || abortRef.current) return;
    speech.stop();
    const text = wsInput;
    setWsInput("");
    const history: ProHistoryTurn[] = (ws as any).wsMsgs
      .slice(-12)
      .filter((m: { role: string; text: string }) => m.text && (m.role === "user" || m.role === "lexi"))
      .map((m: { role: string; text: string }) => ({ role: m.role === "user" ? "user" : "assistant", content: m.text.slice(0, 4000) }) as ProHistoryTurn);
    setWsMsgs((prev) => [...prev, { role: "user", text }, { role: "lexi", text: "" }]);
    setRedoMsgs([]);
    const controller = new AbortController();
    abortRef.current = controller;
    setTurnState("starting");
    let task = classifyDocumentTask(text);
    let document: ProDocument | null | undefined;
    if (task) {
      document = await readDocument();
      if (!document) {
        setWsMsgs((prev) => {
          const next = [...prev];
          next[next.length - 1] = { role: "lexi", text: "Attach or open a document first, then ask me to summarize it, answer a question about it, or extract its tables." };
          return next;
        });
        abortRef.current = null;
        setTurnState("error");
        return;
      }
    }
    const turn = await runChatTurn(text, "chat-pdf", controller.signal, {
      onEvent: (event) => {
        if (event.type === "start") setTurnState("starting");
        if (event.type === "token") setTurnState("streaming");
      },
      onToken: (token) => {
        setWsMsgs((prev) => {
          const next = [...prev];
          const last = { ...next[next.length - 1], text: `${next[next.length - 1].text}${token}` };
          next[next.length - 1] = last;
          return next;
        });
      },
      history: task ? undefined : history,
      ...(task ? { task, document: document as ProDocument } : {}),
    });
    abortRef.current = null;
    setTurnState(turn.ok ? "done" : turn.cancelled ? "done" : "error");
    setWsMsgs((prev) => {
      const next = [...prev];
      const last = next[next.length - 1];
      if (turn.ok) {
        if (!last.text) next[next.length - 1] = { role: "lexi", text: turn.text };
      } else if (turn.cancelled) {
        next[next.length - 1] = { role: "lexi", text: `${last.text}${last.text ? " " : ""}(stopped)` };
      } else {
        next[next.length - 1] = { role: "lexi", text: turn.text || "Lexi Big did not answer. Nothing was delivered and nothing was charged." };
      }
      return next;
    });
  };

  return (
    <div style={{ padding: "12px", borderTop: "1px solid rgba(255,255,255,0.06)", display: "flex", flexDirection: "column", gap: "8px", flexShrink: 0 }}>
      {wsAttached && (<div style={{ display: "flex", alignItems: "center", gap: "8px", background: "rgba(59,130,246,0.15)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: "999px", padding: "6px 10px", fontSize: "12px", color: "white" }}><span>📎</span><span style={{ flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{wsAttached}</span><button onClick={() => setWsAttached(null)} aria-label="Remove attachment" style={{ border: "none", background: "transparent", color: "rgba(255,255,255,0.6)", cursor: "pointer", fontSize: "12px" }}>✕</button></div>)}
      <input type="file" ref={queueFileRef} style={{ display: "none" }} accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.gif,.mp4,.mov,.txt,.rtf,.json,.csv" onChange={e => { setQueuePickerLoading(false); const f = e.target.files?.[0]; if (f) { setQueueFileObjs(prev => ({ ...prev, [f.name]: f })); setQueueFiles(prev => [...prev, f.name]); queueFile(f.name); } e.target.value = ""; }} />
      <input type="file" ref={wsFileRef} style={{ display: "none" }} accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.gif,.mp4,.mov,.txt,.rtf" onChange={e => { const f = e.target.files?.[0]; if (f) { setWsAttached(f.name); setQueueFileObjs(prev => ({ ...prev, [f.name]: f })); setQueueFiles(prev => [...prev, f.name]); queueFile(f.name); } e.target.value = ""; }} />
      {speech.error && (<SpeechError message={speech.error} onDismiss={speech.dismissError} light={false} />)}
      {(owner.available || owner.unlocked) && (
        <div style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "12px", color: "rgba(255,255,255,0.75)" }}>
          {owner.unlocked ? (
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span data-owner-test="unlocked">Owner test unlocked</span>
              <button type="button" onClick={clearOwner} style={{ border: "1px solid rgba(255,255,255,0.2)", background: "transparent", color: "white", borderRadius: "999px", padding: "3px 10px", cursor: "pointer", fontSize: "11px" }}>Clear</button>
            </div>
          ) : (
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <button type="button" onClick={() => { setOwnerOpen((v) => !v); setOwnerError(""); }} style={{ border: "1px solid rgba(255,255,255,0.2)", background: "transparent", color: "rgba(255,255,255,0.8)", borderRadius: "999px", padding: "3px 10px", cursor: "pointer", fontSize: "11px" }}>Owner test</button>
              {ownerOpen && (
                <form onSubmit={(e) => { e.preventDefault(); void submitOwner(); }} style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                  <input type="text" inputMode="text" autoComplete="off" spellCheck={false} autoCapitalize="off" aria-label="Owner test token" placeholder="Owner test token" value={ownerInput} onChange={(e) => setOwnerInput(e.target.value)} style={{ minWidth: 0, width: "150px", background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.18)", borderRadius: "8px", padding: "5px 8px", fontSize: "12px", color: "white", outline: "none", WebkitTextSecurity: "disc" } as any} />
                  <button type="submit" disabled={ownerBusy || !ownerInput.trim()} style={{ border: "none", background: "white", color: "black", borderRadius: "999px", padding: "4px 10px", cursor: ownerBusy || !ownerInput.trim() ? "default" : "pointer", fontSize: "11px", opacity: ownerBusy || !ownerInput.trim() ? 0.5 : 1 }}>Unlock</button>
                </form>
              )}
            </div>
          )}
          {ownerError && (<span role="alert" style={{ color: "#FCA5A5" }}>{ownerError}</span>)}
        </div>
      )}
      <textarea ref={boxRef} value={wsInput} rows={1} onChange={e => { setWsInput(e.target.value); speech.noteEdit(e.target.value); }} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && wsInput.trim()) { e.preventDefault(); send(); } }} placeholder={t("workspace.composer", undefined, { tool: toolShortLabel(wsTool).toLowerCase() })} style={{ width: "100%", background: "transparent", border: "none", padding: "8px 4px 2px", fontSize: "13px", color: "white", outline: "none", resize: "none" as any, overflowY: "auto" as any, maxHeight: "120px", minHeight: "40px", lineHeight: 1.5, whiteSpace: "pre-wrap" as any, wordBreak: "break-word" as any, fontFamily: "inherit", boxSizing: "border-box" as any }} />
      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <button onClick={() => { wsFileRef.current?.click(); }} title="Attach file" aria-label="Attach file" style={{ width: "34px", height: "34px", borderRadius: "999px", background: "transparent", color: "rgba(255,255,255,0.6)", border: "1px solid rgba(255,255,255,0.15)", cursor: "pointer", display: "grid", placeItems: "center", fontSize: "19px", flexShrink: 0 }}>+</button>
        <div style={{ flex: 1 }} />
        <ChatModeSelect isSun={false} isProPlan={false} noticeInline middleText="#FFFFFF" middleMuted="rgba(255,255,255,0.6)" middleCard="#18181E" middleCardBorder="rgba(255,255,255,0.12)" />
        <MicButton recording={speech.recording} onClick={() => speech.toggle(wsInput)} color="rgba(255,255,255,0.6)" size={34} />
        {(turnState === "starting" || turnState === "streaming") && (
          <span data-turn-state={turnState} aria-live="polite" style={{ fontSize: "11px", color: "rgba(255,255,255,0.6)", whiteSpace: "nowrap" }}>
            {turnState === "starting" ? "Starting…" : "Answering…"}
          </span>
        )}
        {abortRef.current && (
          <button onClick={stop} title="Stop" aria-label="Stop" style={{ width: "34px", height: "34px", borderRadius: "999px", background: "rgba(255,255,255,0.12)", color: "white", border: "none", cursor: "pointer", flexShrink: 0 }}>■</button>
        )}
        <button onClick={() => send()} title="Send" aria-label="Send" style={{ width: "34px", height: "34px", borderRadius: "999px", background: wsInput.trim() ? "white" : "rgba(255,255,255,0.15)", color: wsInput.trim() ? "black" : "rgba(255,255,255,0.4)", border: "none", cursor: wsInput.trim() ? "pointer" : "default", flexShrink: 0 }}>▶</button>
      </div>
    </div>
  );
}
