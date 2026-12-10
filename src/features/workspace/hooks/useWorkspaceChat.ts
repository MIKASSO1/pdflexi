import { useEffect, useRef, useState } from "react";

export type WsMessage = { role: "user" | "lexi"; text: string };

/**
 * The Lexi conversation: messages, the composer draft, the undo/redo history and the
 * scroll refs both chat panes use.
 */
export function useWorkspaceChat() {
  const [wsMsgs, setWsMsgs] = useState<WsMessage[]>([]);
  const [wsInput, setWsInput] = useState("");
  const [redoMsgs, setRedoMsgs] = useState<WsMessage[]>([]);
  const wsChatScrollRef = useRef<HTMLDivElement>(null);
  const wsChatScrollRefMobile = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scrollBoth = () => {
      const els = [wsChatScrollRef.current, wsChatScrollRefMobile.current];
      els.forEach((el) => {
        if (el) {
          el.scrollTop = el.scrollHeight;
        }
      });
    };
    const t1 = requestAnimationFrame(scrollBoth);
    const t2 = setTimeout(scrollBoth, 50);
    return () => {
      cancelAnimationFrame(t1);
      clearTimeout(t2);
    };
  }, [wsMsgs]);

  const handleUndo = () => {
    if (wsMsgs.length > 0) {
      const last = wsMsgs[wsMsgs.length - 1];
      setWsMsgs((prev) => prev.slice(0, -1));
      setRedoMsgs((prev) => [last, ...prev]);
    }
  };
  const handleRedo = () => {
    if (redoMsgs.length > 0) {
      const first = redoMsgs[0];
      setWsMsgs((prev) => [...prev, first]);
      setRedoMsgs((prev) => prev.slice(1));
    }
  };

  return {
    wsMsgs,
    setWsMsgs,
    wsInput,
    setWsInput,
    redoMsgs,
    setRedoMsgs,
    wsChatScrollRef,
    wsChatScrollRefMobile,
    handleUndo,
    handleRedo,
  };
}
