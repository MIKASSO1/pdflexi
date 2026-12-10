// Shared constants for the workspace: the empty-state label, the upload hint, the
// page fallback and the queue defaults. Components read the label from here instead
// of comparing the file name against a hard-coded string.

/** What the header shows when no file is open. A label, never a file name. */
export const EMPTY_FILE_LABEL = "No file selected yet";

export const UPLOAD_HINT = "Upload a file to edit it here";

/** The page count shown while no PDF is loaded. */
export const IDLE_PAGE_COUNT = 0;

export const DEFAULT_WS_TOOL = "sign";

/** The label of a file reference: the name when there is one, the empty label otherwise. */
export function fileLabel(fileName: string | null): string {
  return fileName ?? EMPTY_FILE_LABEL;
}

/**
 * The shell and the guest session still carry the empty state as the label string.
 * This is the only place that turns that label back into "no file".
 */
export function toFileRef(stored: string | null | undefined): string | null {
  if (!stored) return null;
  return stored === EMPTY_FILE_LABEL ? null : stored;
}
