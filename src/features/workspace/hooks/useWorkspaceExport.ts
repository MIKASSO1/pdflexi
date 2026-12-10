import { useState } from "react";

/** The export dropdown: open or closed. The format decision lives in exportTarget.ts. */
export function useWorkspaceExport() {
  const [showExportMenu, setShowExportMenu] = useState(false);
  return { showExportMenu, setShowExportMenu };
}
