import { useState } from "react";
import { freeTools, toolLabel } from "../../../data/toolCatalog";
import { DEFAULT_WS_TOOL } from "../constants";

/**
 * Which tool the workspace is running: the selected free tool, the open dropdown and
 * where that dropdown is anchored. The PRO list is derived from the same selection.
 */
export function useWorkspaceTools() {
  const [wsTool, setWsTool] = useState<string | null>(DEFAULT_WS_TOOL);
  const [wsToolsMenu, setWsToolsMenu] = useState<"free" | "pro" | null>(null);
  const [wsToolsAnchor, setWsToolsAnchor] = useState<{
    left: number;
    top: number;
  } | null>(null); // FIX-DROPDOWN-ABOVE-DOC: fixed position from button rect, escapes overflow:hidden + doc stacking // WORKSPACE ONLY — which tools dropdown is open (Free / Advanced). One state for desktop + mobile rows, only one row is visible at a time.
  const wsFreeMatch = freeTools.find((f: any) => f.capabilityId === wsTool); // active free tool, matched by its stable id
  const wsFreeIsActive = !!wsFreeMatch;
  const wsFreeLabel = wsFreeMatch ? `${toolLabel(wsTool)} ▾` : "Free Tools ▾";

  return {
    wsTool,
    setWsTool,
    wsToolsMenu,
    setWsToolsMenu,
    wsToolsAnchor,
    setWsToolsAnchor,
    wsFreeMatch,
    wsFreeIsActive,
    wsFreeLabel,
  };
}
