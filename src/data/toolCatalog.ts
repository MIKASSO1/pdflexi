// Single source of truth for every tool the interface shows.
// Identity (capabilityId, legacyId), tier and order come from capabilities.json through
// the order contract's menu; engine and output come from the contract bindings.
// Copy lives in src/i18n: each presentation entry carries the translation key, and
// `en`/`shortLabel` are resolved from the English catalogue so no caller changes.
import registryJson from "./capabilities.json" with { type: "json" };
import { buildMenu } from "../core/capabilities/contract.mjs";
import type { OutputKind, Tier } from "../core/capabilities/contract.mjs";
import { t, type TranslationKey } from "../i18n/index.ts";

export type ToolCatalogItem = {
  capabilityId: string;
  legacyId: number;
  tier: Tier;
  // The translation key is the identity of the label; `en` is that key resolved in
  // the English catalogue, kept for callers that already render an English string.
  nameKey: TranslationKey;
  en: string;
  // The shortened label the editor has always shown for the page-editing tools
  // ("Sign" for Sign PDF). Optional: every other tool shows its full name.
  shortKey?: TranslationKey;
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
  nameKey: TranslationKey;
  // The same key resolved in English, so the catalog stays readable without a locale.
  en: string;
  // Short key and its English label, only for the page-editing tools.
  shortKey?: TranslationKey;
  shortLabel?: string;
  icon: string;
  color: string;
};

type ToolLook = { id: string; icon: string; color: string; short?: true };

// PRESENTATION ONLY: icon, colour and whether the editor shows a short label.
// Never a source of identity, tier or order: a missing entry or an entry for an
// unknown capability makes the catalog fail to build.
const TOOL_LOOKS: readonly ToolLook[] = [
  { id: "merge", icon: "🔗", color: "#7C3AED", short: true },
  { id: "split", icon: "✂️", color: "#2563EB", short: true },
  { id: "compress", icon: "🗜️", color: "#D97706", short: true },
  { id: "pdf-to-word", icon: "📄", color: "#2563EB" },
  { id: "word-to-pdf", icon: "📝", color: "#059669" },
  { id: "pdf-to-excel", icon: "📊", color: "#059669" },
  { id: "excel-to-pdf", icon: "📈", color: "#059669" },
  { id: "pdf-to-jpg", icon: "🖼️", color: "#DB2777" },
  { id: "jpg-to-pdf", icon: "🖌️", color: "#DB2777" },
  { id: "delete-pages", icon: "🗑️", color: "#DC2626" },
  { id: "rotate", icon: "🔄", color: "#4F46E5" },
  { id: "reorder", icon: "↕️", color: "#4F46E5" },
  { id: "watermark", icon: "💧", color: "#0891B2" },
  { id: "page-numbers", icon: "🔢", color: "#7C3AED" },
  { id: "protect", icon: "🛡️", color: "#D97706" },
  { id: "unlock", icon: "🔑", color: "#D97706" },
  { id: "sign", icon: "✍️", color: "#7C3AED", short: true },
  { id: "edit-text", icon: "✏️", color: "#2563EB", short: true },
  { id: "repair", icon: "🛠️", color: "#DC2626" },
  { id: "ocr", icon: "👁️", color: "#4F46E5" },
  { id: "extract-images", icon: "🖼️", color: "#DB2777" },
  { id: "extract-tables-basic", icon: "📋", color: "#059669" },
  { id: "redact-basic", icon: "🕶️", color: "#DC2626" },
  { id: "auto-rename", icon: "🏷️", color: "#7C3AED" },
  { id: "pdf-to-json", icon: "{ }", color: "#0891B2" },
  { id: "chat-pdf", icon: "💬", color: "#7C3AED" },
  { id: "summarize-contract", icon: "⚡", color: "#D97706" },
  { id: "contract-risks", icon: "⚠️", color: "#DC2626" },
  { id: "forgery-signals", icon: "🕵️", color: "#4F46E5" },
  { id: "compare-contracts", icon: "⚖️", color: "#2563EB" },
  { id: "invoice-excel", icon: "🧾", color: "#059669" },
  { id: "fill-form", icon: "📋", color: "#0891B2" },
  { id: "translate-layout", icon: "🌍", color: "#059669" },
  { id: "edit-text-ai", icon: "🖊️", color: "#4F46E5" },
  { id: "tailor-cv", icon: "🚀", color: "#DB2777" },
  { id: "batch-stamp", icon: "📦", color: "#D97706" },
  { id: "bank-statement-excel", icon: "🏦", color: "#059669" },
  { id: "smart-split-content", icon: "🧠", color: "#2563EB" },
  { id: "generate-quiz", icon: "❓", color: "#7C3AED" },
  { id: "simplify-text", icon: "✍️", color: "#D97706" },
  { id: "extract-tables-ai", icon: "📊", color: "#059669" },
  { id: "redact-ai", icon: "🕶️", color: "#DC2626" },
];

export const nameKeyOf = (capabilityId: string): TranslationKey =>
  `tools.${capabilityId}.name` as TranslationKey;

export const shortKeyOf = (capabilityId: string): TranslationKey =>
  `tools.${capabilityId}.short` as TranslationKey;

export const toolPresentation: Record<string, ToolPresentation> =
  Object.fromEntries(
    TOOL_LOOKS.map((look) => [
      look.id,
      {
        nameKey: nameKeyOf(look.id),
        en: t(nameKeyOf(look.id), "en"),
        ...(look.short
          ? {
              shortKey: shortKeyOf(look.id),
              shortLabel: t(shortKeyOf(look.id), "en"),
            }
          : {}),
        icon: look.icon,
        color: look.color,
      },
    ]),
  );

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
      nameKey: display.nameKey ?? nameKeyOf(entry.id),
      en: display.en,
      shortKey: display.shortKey,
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
// tool name. The label is read from the active locale, so switching language
// changes the whole catalog without touching a caller. An unknown or absent id has
// no label, so the UI falls back to its own wording ("Free Tools", "AI Tools").
export const toolLabel = (capabilityId: string | null): string =>
  (capabilityId && toolByCapabilityId.get(capabilityId)
    ? t(nameKeyOf(capabilityId))
    : "") || "";

export const toolShortLabel = (capabilityId: string | null): string => {
  const tool = capabilityId ? toolByCapabilityId.get(capabilityId) : undefined;
  if (!tool) return "";
  return tool.shortKey ? t(tool.shortKey) : toolLabel(capabilityId);
};
