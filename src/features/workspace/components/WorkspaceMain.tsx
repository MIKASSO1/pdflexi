import type { WorkspaceState } from "../useWorkspace";
import { WorkspaceChatPanel } from "../WorkspaceChatPanel";
import { WorkspaceDocumentPanel } from "../WorkspaceDocumentPanel";

/**
 * The desktop/tablet row: chat on the left, the drag divider, the document on the right.
 * Moved out of Workspace.tsx unchanged so the shell file only lays out panels.
 */
export function WorkspaceMain({
  ws,
  signedIn,
  signIn,
}: {
  ws: WorkspaceState;
  signedIn: boolean;
  signIn?: (reason: "pro" | "save") => void;
}) {
  const { wsNarrow, wsMobileTab, isDragging, setIsDragging } = ws;
  return (
    <div
      className="ws-main-row"
      style={{
        flex: 1,
        minHeight: 0,
        height: wsNarrow
          ? ("calc(100dvh - 62px)" as any)
          : "calc(100vh - 56px)",
        display:
          wsNarrow && wsMobileTab === "lexi"
            ? ("none" as any)
            : ("flex" as any),
        flexDirection: wsNarrow ? ("column" as any) : ("row" as any),
        overflow: "hidden" as any,
      }}
    >
      <WorkspaceChatPanel
        ws={ws}
        signedIn={signedIn}
        onRequireSignIn={() => signIn?.("pro")}
      />
      <div
        onMouseDown={() => setIsDragging(true)}
        style={{
          width: "8px",
          background: isDragging
            ? "rgba(124,58,237,0.3)"
            : "rgba(255,255,255,0.04)",
          cursor: "col-resize",
          display:
            wsNarrow && wsMobileTab === "lexi"
              ? ("none" as any)
              : ("flex" as any),
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: "3px",
            height: "24px",
            background: isDragging ? "#7C3AED" : "rgba(255,255,255,0.2)",
            borderRadius: "999px",
          }}
        />
      </div>
      <WorkspaceDocumentPanel ws={ws} />
    </div>
  );
}
