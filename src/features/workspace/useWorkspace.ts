import { useEffect, useImperativeHandle, useRef } from "react";
import type { Ref } from "react";
import type { WorkspaceHandle, WorkspaceProps } from "./workspaceTypes";
import { fileLoadedMessage, toFileRef } from "./constants";
import { useWorkspaceAnnotations } from "./hooks/useWorkspaceAnnotations";
import { useWorkspaceChat } from "./hooks/useWorkspaceChat";
import { useWorkspaceDocument } from "./hooks/useWorkspaceDocument";
import { useWorkspaceExport } from "./hooks/useWorkspaceExport";
import { useWorkspaceLayout } from "./hooks/useWorkspaceLayout";
import { useWorkspaceQueue } from "./hooks/useWorkspaceQueue";
import { useWorkspaceTools } from "./hooks/useWorkspaceTools";
import { runChatTurn } from "../../core/engines/setup.ts";

const isPhoneWidth = () => window.innerWidth < 900;

/**
 * The workspace, assembled: each concern lives in its own hook and this file only
 * composes them, keeps the shared refs and exposes the handle the shell calls.
 */
export function useWorkspace(
  {
    activeTool,
    fileName: storedFileName,
    setFileName: storeFileName,
    setView,
    initialFile,
    initialMsg,
    onConsumed,
  }: WorkspaceProps,
  ref: Ref<WorkspaceHandle>
) {
  const fileName = toFileRef(storedFileName);
  const setFileName = (name: string | null) => storeFileName(name ?? "");

  const docScrollRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const wsFileRef = useRef<HTMLInputElement>(null);

  const annotations = useWorkspaceAnnotations();
  const layout = useWorkspaceLayout({ docScrollRef, containerRef });
  const queue = useWorkspaceQueue();
  const tools = useWorkspaceTools();
  const chat = useWorkspaceChat();
  const exported = useWorkspaceExport();

  const resetSelection = () => {
    document_.setSelectedPage(0);
    annotations.setSelectedPara(0);
    annotations.setTextSelected(false);
    annotations.setEditingLine(null);
    annotations.setOverlayDraft(null);
  };

  const document_ = useWorkspaceDocument({
    docScrollRef,
    setFileName,
    onPickChat: () => layout.setWsMobileTab("lexi"),
    isNarrow: () => layout.wsNarrow || isPhoneWidth(),
    resetSelection,
  });

  useImperativeHandle(ref, () => ({
    goWorkspace: (name: string, msg?: string) => {
      if (layout.wsNarrow || isPhoneWidth()) layout.setWsMobileTab("lexi");
      setFileName(name);
      chat.setWsMsgs([
        { role: "lexi", text: `File ${name} loaded - Ready to edit.` },
        { role: "lexi", text: `Ready to edit — ask me to sign, compress, merge or split this file.` },
        ...(msg ? [{ role: "user" as const, text: msg }] : []),
      ]);
      setView("workspace");
    },
    loadFileForEdit: (f: any) => {
      document_.loadFileForEdit(f);
      setView("workspace");
    },
  }));

  // FIX-SPLIT-UPLOAD: consume the file/message handed over from the homepage on mount
  // (App switches view before Workspace exists, so the ref call previously dropped it).
  const consumedInitial = useRef(false);
  useEffect(() => {
    if (consumedInitial.current) return;
    consumedInitial.current = true;
    const replyToInitialMsg = (text: string) => {
      void runChatTurn(text).then((turn) => {
        if (turn.text) chat.setWsMsgs((p) => [...p, { role: "lexi" as const, text: turn.text }]);
      });
    };
    if (initialFile) {
      document_.loadFileForEdit(initialFile);
      if (initialMsg) {
        chat.setWsMsgs((p) => [...p, { role: "user" as const, text: initialMsg }]);
        replyToInitialMsg(initialMsg);
      }
    } else if (initialMsg !== undefined) {
      if (isPhoneWidth()) layout.setWsMobileTab("lexi");
      chat.setWsMsgs([
        { role: "lexi", text: fileLoadedMessage(fileName) },
        { role: "lexi", text: `Ready to edit — ask me to sign, compress, merge or split this file.` },
        ...(initialMsg ? [{ role: "user" as const, text: initialMsg }] : []),
      ]);
      if (initialMsg) replyToInitialMsg(initialMsg);
    }
    onConsumed?.();
  }, []);

  const visibleName = fileName ?? "";
  const isArabicFile = /[\u0600-\u06FF]/.test(visibleName);
  const isCodeFile = visibleName.toLowerCase().includes("app.py") || visibleName.toLowerCase().endsWith(".py") || visibleName.toLowerCase().endsWith(".js") || visibleName.toLowerCase().endsWith(".ts") || visibleName.toLowerCase().endsWith(".json") || visibleName.toLowerCase().endsWith(".csv");
  const cleanTitle = visibleName.replace(/\.(rtf|pdf|txt|docx?)$/i, "");

  return {
    ...document_,
    ...queue,
    ...layout,
    ...annotations,
    ...tools,
    ...chat,
    ...exported,
    docRotate: 0,
    wsFileRef,
    isArabicFile,
    isCodeFile,
    cleanTitle,
    activeTool,
    fileName,
    setFileName,
    setView,
    initialFile,
    initialMsg,
    onConsumed,
  };
}

export type WorkspaceState = ReturnType<typeof useWorkspace>;
