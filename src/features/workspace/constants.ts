// Shared constants for the workspace: the empty-state label, the upload hint, the
// page fallback and the queue defaults. Components read the label from here instead
// of comparing the file name against a hard-coded string.
import { t, type Locale, type TranslationKey } from "../../i18n/index.ts";

/**
 * What the header shows when no file is open. A label, never a file name.
 * The English text stays here because a stored session carries this exact string
 * and toFileRef compares against it; the key is the translation identity, and
 * emptyFileLabel() reads the same text from the catalogue.
 */
export const EMPTY_FILE_KEY: TranslationKey = "workspace.emptyFile";
export const EMPTY_FILE_LABEL = "No file selected yet";

export const UPLOAD_HINT_KEY: TranslationKey = "workspace.emptyHint";
export const UPLOAD_HINT = "Upload a file to edit it here";

/** The empty-state label in the active locale (or an explicit one). */
export function emptyFileLabel(locale?: Locale): string {
  return t(EMPTY_FILE_KEY, locale);
}

/** The upload hint in the active locale (or an explicit one). */
export function uploadHint(locale?: Locale): string {
  return t(UPLOAD_HINT_KEY, locale);
}

/** The page count shown while no PDF is loaded. */
export const IDLE_PAGE_COUNT = 0;

export const DEFAULT_WS_TOOL = "sign";

/** The label of a file reference: the name when there is one, the empty label otherwise. */
export function fileLabel(fileName: string | null): string {
  return fileName ?? EMPTY_FILE_LABEL;
}

/** The first chat line of a workspace session: names the file, or says only that it is ready. */
export function fileLoadedMessage(fileName: string | null): string {
  return fileName === null
    ? "Ready to edit."
    : `File ${fileName} loaded - Ready to edit.`;
}

/**
 * The shell and the guest session still carry the empty state as the label string.
 * This is the only place that turns that label back into "no file".
 */
export function toFileRef(stored: string | null | undefined): string | null {
  if (!stored) return null;
  return stored === EMPTY_FILE_LABEL ? null : stored;
}
