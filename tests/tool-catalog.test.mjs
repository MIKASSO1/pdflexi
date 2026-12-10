// Guards the tool catalog: identity, tier and order must come from the official
// registry, and the presentation layer must stay display-only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import registryJson from "../src/data/capabilities.json" with { type: "json" };
import {
  buildToolCatalog,
  freeTools,
  moreAiToolsItem,
  proTools,
  toolByCapabilityId,
  toolByLegacyId,
  toolCatalog,
  toolPresentation,
} from "../src/data/toolCatalog.ts";

const officialIds = registryJson.map((capability) => capability.id);

test("the official registry carries 41 capabilities", () => {
  assert.equal(registryJson.length, 41);
});

test("the catalog carries one item per official capability", () => {
  assert.equal(toolCatalog.length, 41);
});

test("freeTools holds the 25 free capabilities", () => {
  assert.equal(freeTools.length, 25);
  assert.ok(freeTools.every((tool) => tool.tier === "free"));
});

test("proTools holds the 16 pro capabilities plus the More navigation item", () => {
  assert.equal(proTools.length, 17);
  assert.equal(proTools.filter((tool) => "capabilityId" in tool).length, 16);
  assert.equal(proTools.at(-1), moreAiToolsItem);
});

test("every catalog item carries the full identity and binding shape", () => {
  for (const tool of toolCatalog) {
    assert.equal(typeof tool.capabilityId, "string", "capabilityId");
    assert.ok(tool.capabilityId.length > 0, "capabilityId is not empty");
    assert.equal(
      typeof tool.legacyId,
      "number",
      `legacyId of ${tool.capabilityId}`,
    );
    assert.ok(
      tool.tier === "free" || tool.tier === "pro",
      `tier of ${tool.capabilityId}`,
    );
    assert.ok(tool.en.length > 0, `en of ${tool.capabilityId}`);
    assert.ok(tool.icon.length > 0, `icon of ${tool.capabilityId}`);
    assert.match(
      tool.color,
      /^#[0-9a-f]{6}$/i,
      `color of ${tool.capabilityId}`,
    );
    assert.ok(tool.engine.length > 0, `engine of ${tool.capabilityId}`);
    assert.ok(tool.output.length > 0, `output of ${tool.capabilityId}`);
  }
});

test("capabilityId and legacyId are unique", () => {
  assert.equal(new Set(toolCatalog.map((tool) => tool.capabilityId)).size, 41);
  assert.equal(new Set(toolCatalog.map((tool) => tool.legacyId)).size, 41);
});

test("the catalog ids match capabilities.json exactly", () => {
  assert.deepEqual(
    [...toolCatalog.map((tool) => tool.capabilityId)].sort(),
    [...officialIds].sort(),
  );
});

test("the catalog is ordered by legacyId and the lookups resolve every item", () => {
  assert.deepEqual(
    toolCatalog.map((tool) => tool.legacyId),
    Array.from({ length: 41 }, (_, index) => index + 1),
  );
  for (const tool of toolCatalog) {
    assert.equal(toolByCapabilityId.get(tool.capabilityId), tool);
    assert.equal(toolByLegacyId.get(tool.legacyId), tool);
  }
});

test("no presentation data exists for an unknown capability", () => {
  assert.equal(Object.keys(toolPresentation).length, 41);
  for (const capabilityId of Object.keys(toolPresentation)) {
    assert.ok(
      officialIds.includes(capabilityId),
      `presentation data for unknown ${capabilityId}`,
    );
  }
});

test("More AI Tools is navigation only, never a capability", () => {
  assert.equal(moreAiToolsItem.more, true);
  assert.equal("capabilityId" in moreAiToolsItem, false);
  assert.equal(officialIds.includes("more-ai-tools"), false);
  assert.equal(
    toolCatalog.some(
      (tool) =>
        tool.en === moreAiToolsItem.en && tool.legacyId === moreAiToolsItem.id,
    ),
    false,
  );
});

test("the builder fails when a capability has no presentation data", () => {
  const presentation = { ...toolPresentation };
  delete presentation.merge;
  assert.throws(
    () => buildToolCatalog(registryJson, presentation),
    /no presentation data for capability merge/,
  );
});

test("the builder fails when presentation data names an unknown capability", () => {
  assert.throws(
    () =>
      buildToolCatalog(registryJson, {
        ...toolPresentation,
        "not-a-capability": { en: "x", icon: "x", color: "#000000" },
      }),
    /presentation data for unknown capability not-a-capability/,
  );
});

test("the builder fails when two capabilities share a legacyId", () => {
  const registry = registryJson.map((capability) =>
    capability.id === "split" ? { ...capability, legacyId: 1 } : capability,
  );
  assert.throws(
    () => buildToolCatalog(registry, toolPresentation),
    /duplicate legacyId 1/,
  );
});

test("dropping a capability from the registry fails the catalog build", () => {
  const registry = registryJson.filter(
    (capability) => capability.id !== "merge",
  );
  assert.throws(
    () => buildToolCatalog(registry, toolPresentation),
    /merge is bound but not in the registry/,
  );
});

// The home grid and the click logic must resolve tools by capability identity,
// never by list number or English display name.
const homePageSource = readFileSync(
  new URL("../src/features/home/HomePage.tsx", import.meta.url),
  "utf8",
);
const mergeToolSource = readFileSync(
  new URL("../src/features/home/mergeTool.ts", import.meta.url),
  "utf8",
);
const appShellSource = readFileSync(
  new URL("../src/features/shell/AppShell.tsx", import.meta.url),
  "utf8",
);

const HOME_CARDS = [
  "merge",
  "split",
  "compress",
  "sign",
  "summarize-contract",
  "translate-layout",
];

test("every home card carries a capabilityId that exists in the registry", () => {
  const ids = [
    ...homePageSource.matchAll(/capabilityId:\s*"([a-z0-9-]+)"/g),
  ].map((match) => match[1]);
  assert.deepEqual(ids, HOME_CARDS);
  for (const id of ids) {
    assert.ok(officialIds.includes(id), `home card ${id} is not a capability`);
    assert.ok(
      toolByCapabilityId.has(id),
      `home card ${id} is not in the catalog`,
    );
  }
});

test("home cards take tier and identity from the catalog, not from numbers", () => {
  assert.doesNotMatch(homePageSource, /\{\s*id:\s*\d+,\s*en:/);
  assert.doesNotMatch(homePageSource, /key=\{t\.id\}/);
  assert.doesNotMatch(homePageSource, /handleToolClick\(t\)/);
  assert.match(homePageSource, /toolByCapabilityId\.get\(t\.capabilityId\)/);
});

test("merge is recognised by capabilityId, never by list position", () => {
  assert.match(mergeToolSource, /capabilityId === "merge"/);
  assert.doesNotMatch(mergeToolSource, /MERGE_TOOL_ID/);
  assert.doesNotMatch(mergeToolSource, /\bid\s*===\s*1\b/);
});

test("pro classification comes from the tier, never from the display name", () => {
  assert.doesNotMatch(appShellSource, /PRO_TOOL_NAMES/);
  assert.match(appShellSource, /tool\.tier === "pro"/);
  assert.doesNotMatch(appShellSource, /has\(tool\.en\)/);
});

test("modified tool surfaces never test tool.en in a condition", () => {
  const files = [
    "../src/components/Sidebar.tsx",
    "../src/features/shell/AppShell.tsx",
    "../src/features/home/HomePage.tsx",
    "../src/features/workspace/Workspace.tsx",
    "../src/features/workspace/WorkspaceChatPanel.tsx",
    "../src/features/workspace/useWorkspace.ts",
  ];
  for (const file of files) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(
      source,
      /tool\.en\s*(===|!==|==|!=)/,
      `${file} classifies by display name`,
    );
  }
});
