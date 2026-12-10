// Which export format the editor offers first, decided by the capability id.
//
// The format is fixed per capability on purpose: binding it to the contract's `output`
// field would change the first format twelve tools offer today.
import { toolLabel } from "../../data/toolCatalog";
import { t, type TranslationKey } from "../../i18n/index.ts";

export type ExportFormat = {
  key: string;
  icon: string;
  label: string;
  ext: string;
};

export type ExportTarget = {
  label: string;
  targetKey: string;
};

// The first export format of every capability the menu has ever branched on.
const TARGET_KEYS: Record<string, string> = {
  "pdf-to-word": "Word",
  "word-to-pdf": "PDF",
  "pdf-to-excel": "Excel",
  "invoice-excel": "Excel",
  "excel-to-pdf": "PDF",
  "pdf-to-jpg": "Image",
  "jpg-to-pdf": "PDF",
  ocr: "TXT",
  "chat-pdf": "PDF",
  "summarize-contract": "PDF",
  "contract-risks": "PDF",
  "forgery-signals": "PDF",
  "compare-contracts": "PDF",
  "fill-form": "PDF",
  "translate-layout": "PDF",
  "tailor-cv": "PDF",
  "batch-stamp": "PDF",
  split: "PDF",
  merge: "PDF",
  compress: "PDF",
  "delete-pages": "PDF",
  rotate: "PDF",
  reorder: "PDF",
  watermark: "PDF",
  "page-numbers": "PDF",
  protect: "PDF",
  unlock: "PDF",
  sign: "PDF",
  "edit-text": "PDF",
  repair: "PDF",
};

// Two capabilities the export menu names shorter than the tool card does.
const SHORT_LABELS: Record<string, string> = {
  "tailor-cv": "Smart CV",
  "batch-stamp": "Bulk Stamp",
};

// No active tool picked (home page, guest) or a tool the table does not carry: the
// editor keeps offering the format of what it is currently showing.
const WORKSPACE_KEYS: Record<string, string> = {
  sign: "PDF",
  compress: "PDF",
  merge: "PDF",
  split: "PDF",
};

const labelFor = (capabilityId: string): string =>
  SHORT_LABELS[capabilityId] ?? toolLabel(capabilityId);

export function exportTarget(
  capabilityId: string | null,
  workspaceTool: string | null,
): ExportTarget {
  if (capabilityId && TARGET_KEYS[capabilityId]) {
    return {
      label: labelFor(capabilityId),
      targetKey: TARGET_KEYS[capabilityId],
    };
  }
  if (workspaceTool && WORKSPACE_KEYS[workspaceTool]) {
    return { label: toolLabel(workspaceTool), targetKey: "PDF" };
  }
  return { label: toolLabel("edit-text"), targetKey: "PDF" };
}

export const exportFormats: ExportFormat[] = (
  [
    { key: "PDF", icon: "📄", ext: "PDF" },
    { key: "Word", icon: "📝", ext: ".docx" },
    { key: "Excel", icon: "📊", ext: ".xlsx" },
    { key: "Image", icon: "🖼", ext: ".png" },
    { key: "TXT", icon: "📃", ext: ".txt" },
    { key: "CSV", icon: "📑", ext: ".csv" },
    { key: "ZIP", icon: "📦", ext: ".zip" },
  ] as const
).map((format) => ({
  key: format.key,
  icon: format.icon,
  ext: format.ext,
  label: t(`export.as.${format.key}` as TranslationKey),
}));
