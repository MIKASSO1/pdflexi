// Single source of truth for every tool the interface shows.
// Identity (capabilityId, legacyId), tier and order come from capabilities.json through
// the order contract's menu; engine and output come from the contract bindings.
// Only display strings live in the presentation map below, keyed by capabilityId.
import registryJson from "./capabilities.json" with { type: "json" };
import { buildMenu } from "../core/capabilities/contract.mjs";
import type { OutputKind, Tier } from "../core/capabilities/contract.mjs";

export type ToolCatalogItem = {
  capabilityId: string;
  legacyId: number;
  tier: Tier;
  en: string;
  // The shortened label the editor has always shown for the page-editing tools
  // ("Sign" for Sign PDF). Optional: every other tool shows its full name.
  shortLabel?: string;
  icon: string;
  color: string;
  engine: string;
  output: OutputKind;
};

// "More AI Tools" is navigation to the plans page, never a capability: no
// capabilityId, not part of the 41, never handed to the contract.
export type MoreNavigationItem = {
  id: number;
  en: string;
  icon: string;
  more: true;
  // Carries no capability data: these stay undefined so list rendering can read
  // color and tier from either member of the union.
  color?: string;
  tier?: string;
};

export type ToolPresentation = {
  en: string;
  // Short label the editor shows instead of the full name (page-editing tools).
  shortLabel?: string;
  icon: string;
  color: string;
};

// PRESENTATION ONLY — temporary until the copy and the icons move to the
// translation files. Never a source of identity, tier or order: a missing entry
// or an entry for an unknown capability makes the catalog fail to build.
export const toolPresentation: Record<string, ToolPresentation> = {
  merge: { en: "Merge PDF", shortLabel: "Merge", icon: "🔗", color: "#7C3AED" },
  split: { en: "Split PDF", shortLabel: "Split", icon: "✂️", color: "#2563EB" },
  compress: {
    en: "Compress PDF",
    shortLabel: "Compress",
    icon: "🗜️",
    color: "#D97706",
  },
  "pdf-to-word": { en: "PDF to Word", icon: "📄", color: "#2563EB" },
  "word-to-pdf": { en: "Word to PDF", icon: "📝", color: "#059669" },
  "pdf-to-excel": { en: "PDF to Excel", icon: "📊", color: "#059669" },
  "excel-to-pdf": { en: "Excel to PDF", icon: "📈", color: "#059669" },
  "pdf-to-jpg": { en: "PDF to JPG", icon: "🖼️", color: "#DB2777" },
  "jpg-to-pdf": { en: "JPG to PDF", icon: "🖌️", color: "#DB2777" },
  "delete-pages": { en: "Delete Pages", icon: "🗑️", color: "#DC2626" },
  rotate: { en: "Rotate Pages", icon: "🔄", color: "#4F46E5" },
  reorder: { en: "Reorder Pages", icon: "↕️", color: "#4F46E5" },
  watermark: { en: "Watermark", icon: "💧", color: "#0891B2" },
  "page-numbers": { en: "Page Numbers", icon: "🔢", color: "#7C3AED" },
  protect: { en: "Protect PDF", icon: "🛡️", color: "#D97706" },
  unlock: { en: "Unlock PDF", icon: "🔑", color: "#D97706" },
  sign: { en: "Sign PDF", shortLabel: "Sign", icon: "✍️", color: "#7C3AED" },
  "edit-text": {
    en: "Edit PDF",
    shortLabel: "Edit",
    icon: "✏️",
    color: "#2563EB",
  },
  repair: { en: "Repair PDF", icon: "🛠️", color: "#DC2626" },
  ocr: { en: "OCR - Extract Text", icon: "👁️", color: "#4F46E5" },
  "extract-images": {
    en: "Extract Images (Original Quality)",
    icon: "🖼️",
    color: "#DB2777",
  },
  "extract-tables-basic": {
    en: "Extract Tables (Basic)",
    icon: "📋",
    color: "#059669",
  },
  "redact-basic": {
    en: "Redact Sensitive Info (Basic)",
    icon: "🕶️",
    color: "#DC2626",
  },
  "auto-rename": { en: "Auto Rename from Title", icon: "🏷️", color: "#7C3AED" },
  "pdf-to-json": { en: "PDF to JSON (Basic)", icon: "{ }", color: "#0891B2" },
  "chat-pdf": { en: "Chat with PDF", icon: "💬", color: "#7C3AED" },
  "summarize-contract": {
    en: "Summarize Contract in 3 Lines",
    icon: "⚡",
    color: "#D97706",
  },
  "contract-risks": {
    en: "Detect Risky Clauses",
    icon: "⚠️",
    color: "#DC2626",
  },
  "forgery-signals": { en: "Detect Forgery", icon: "🕵️", color: "#4F46E5" },
  "compare-contracts": {
    en: "Compare Two Contracts",
    icon: "⚖️",
    color: "#2563EB",
  },
  "invoice-excel": {
    en: "Extract Invoices to Excel",
    icon: "🧾",
    color: "#059669",
  },
  "fill-form": { en: "Fill Form by Chat", icon: "📋", color: "#0891B2" },
  "translate-layout": {
    en: "Translate PDF - Keep Design",
    icon: "🌍",
    color: "#059669",
  },
  "tailor-cv": { en: "Smart CV from Job Offer", icon: "🚀", color: "#DB2777" },
  "batch-stamp": { en: "Bulk Stamp 100 Docs", icon: "📦", color: "#D97706" },
  "bank-statement-excel": {
    en: "Bank Statement to Excel",
    icon: "🏦",
    color: "#059669",
  },
  "smart-split-content": {
    en: "Smart Split by Content",
    icon: "🧠",
    color: "#2563EB",
  },
  "generate-quiz": {
    en: "Generate Quiz & Flashcards",
    icon: "❓",
    color: "#7C3AED",
  },
  "simplify-text": {
    en: "Simplify & Rewrite Text",
    icon: "✍️",
    color: "#D97706",
  },
  "extract-tables-ai": {
    en: "Extract Tables (AI)",
    icon: "📊",
    color: "#059669",
  },
  "redact-ai": {
    en: "Redact Sensitive Info (AI)",
    icon: "🕶️",
    color: "#DC2626",
  },
};

type RegistryEntry = { id: string; legacyId?: number };

export function buildToolCatalog(
  registry: readonly unknown[],
  presentation: Record<string, ToolPresentation | undefined>,
): ToolCatalogItem[] {
  if (!Array.isArray(registry))
    throw new Error("tool catalog: the registry must be an array");
  const { menu, issues } = buildMenu(registry);
  if (issues.length > 0)
    throw new Error(`tool catalog: ${issues[0].code}: ${issues[0].message}`);

  for (const capabilityId of Object.keys(presentation)) {
    if (!menu.has(capabilityId)) {
      throw new Error(
        `tool catalog: presentation data for unknown capability ${capabilityId}`,
      );
    }
  }

  const entries = [...(registry as RegistryEntry[])].sort(
    (a, b) =>
      (a.legacyId ?? Number.MAX_SAFE_INTEGER) -
      (b.legacyId ?? Number.MAX_SAFE_INTEGER),
  );
  const seenLegacyIds = new Set<number>();

  return entries.map((entry) => {
    const capability = menu.get(entry.id);
    const display = presentation[entry.id];
    if (!capability)
      throw new Error(`tool catalog: ${entry.id} is missing from the menu`);
    if (typeof entry.legacyId !== "number")
      throw new Error(`tool catalog: ${entry.id} has no legacyId`);
    if (!display)
      throw new Error(
        `tool catalog: no presentation data for capability ${entry.id}`,
      );
    if (seenLegacyIds.has(entry.legacyId))
      throw new Error(`tool catalog: duplicate legacyId ${entry.legacyId}`);
    if (!capability.engine)
      throw new Error(`tool catalog: ${entry.id} has no engine binding`);
    if (!capability.output)
      throw new Error(`tool catalog: ${entry.id} has no output binding`);
    seenLegacyIds.add(entry.legacyId);
    return {
      capabilityId: entry.id,
      legacyId: entry.legacyId,
      tier: capability.tier,
      en: display.en,
      shortLabel: display.shortLabel,
      icon: display.icon,
      color: display.color,
      engine: capability.engine,
      output: capability.output,
    };
  });
}

export const toolCatalog: ToolCatalogItem[] = buildToolCatalog(
  registryJson,
  toolPresentation,
);

export const freeTools: ToolCatalogItem[] = toolCatalog.filter(
  (tool) => tool.tier === "free",
);

export const moreAiToolsItem: MoreNavigationItem = {
  id: 42,
  en: "More AI Tools",
  icon: "➕",
  more: true,
};

export const proTools: (ToolCatalogItem | MoreNavigationItem)[] = [
  ...toolCatalog.filter((tool) => tool.tier === "pro"),
  moreAiToolsItem,
];

export const toolByCapabilityId = new Map<string, ToolCatalogItem>(
  toolCatalog.map((tool) => [tool.capabilityId, tool]),
);

export const toolByLegacyId = new Map<number, ToolCatalogItem>(
  toolCatalog.map((tool) => [tool.legacyId, tool]),
);

export const toolKey = (tool: ToolCatalogItem | MoreNavigationItem): string =>
  "capabilityId" in tool ? tool.capabilityId : `more-${tool.id}`;

// Display is always derived from the capability id: no caller stores or compares a
// tool name. An unknown or absent id has no label, so the UI falls back to its own
// wording ("Free Tools", "AI Tools") instead of showing a stale name.
export const toolLabel = (capabilityId: string | null): string =>
  (capabilityId && toolByCapabilityId.get(capabilityId)?.en) || "";

export const toolShortLabel = (capabilityId: string | null): string => {
  const tool = capabilityId ? toolByCapabilityId.get(capabilityId) : undefined;
  return tool ? (tool.shortLabel ?? tool.en) : "";
};
