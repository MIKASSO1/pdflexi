import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  buildMenu,
  runTicket,
  validateOrder,
} from "../src/core/capabilities/contract.mjs";

const capabilities = JSON.parse(
  readFileSync(
    new URL("../src/data/capabilities.json", import.meta.url),
    "utf8",
  ),
);
const { menu, issues: menuIssues } = buildMenu(capabilities);

const NEW_IDS = [
  "extract-images",
  "extract-tables-basic",
  "redact-basic",
  "auto-rename",
  "pdf-to-json",
  "bank-statement-excel",
  "smart-split-content",
  "generate-quiz",
  "simplify-text",
  "extract-tables-ai",
  "redact-ai",
];

const LEGACY_IDS = {
  merge: 1,
  split: 2,
  compress: 3,
  "pdf-to-word": 4,
  "word-to-pdf": 5,
  "pdf-to-excel": 6,
  "excel-to-pdf": 7,
  "pdf-to-jpg": 8,
  "jpg-to-pdf": 9,
  "delete-pages": 10,
  rotate: 11,
  reorder: 12,
  watermark: 13,
  "page-numbers": 14,
  protect: 15,
  unlock: 16,
  sign: 17,
  "edit-text": 18,
  repair: 19,
  ocr: 20,
  "extract-images": 21,
  "extract-tables-basic": 22,
  "redact-basic": 23,
  "auto-rename": 24,
  "pdf-to-json": 25,
  "chat-pdf": 26,
  "summarize-contract": 27,
  "contract-risks": 28,
  "forgery-signals": 29,
  "compare-contracts": 30,
  "invoice-excel": 31,
  "fill-form": 32,
  "translate-layout": 33,
  "tailor-cv": 34,
  "batch-stamp": 35,
  "bank-statement-excel": 36,
  "smart-split-content": 37,
  "generate-quiz": 38,
  "simplify-text": 39,
  "extract-tables-ai": 40,
  "redact-ai": 41,
  "edit-text-ai": 42,
};

const sample = (overrides) => ({
  capabilityId: "extract-images",
  params: { files: ["report.pdf"], pages: [1, 2] },
  provenance: "extract the images from this PDF",
  ...overrides,
});

test("the menu covers all 42 capabilities with no binding problems", () => {
  assert.equal(menu.size, 42);
  assert.deepEqual(menuIssues, []);
});

test("the eleven new capabilities declare engine, op, output and params", () => {
  for (const id of NEW_IDS) {
    const capability = menu.get(id);
    assert.ok(capability, `${id} is in the menu`);
    assert.equal(typeof capability.engine, "string", `${id} engine`);
    assert.equal(typeof capability.op, "string", `${id} op`);
    assert.ok(
      ["pdf", "files", "text", "json"].includes(capability.output),
      `${id} output`,
    );
    assert.ok(
      capability.params && typeof capability.params === "object",
      `${id} params`,
    );
  }
});

test("every capability has a unique numeric legacyId matching the showcase ids", () => {
  const legacy = capabilities.map((c) => c.legacyId);
  assert.equal(legacy.length, 42);
  assert.equal(new Set(legacy).size, 42);
  for (const capability of capabilities) {
    assert.equal(
      capability.legacyId,
      LEGACY_IDS[capability.id],
      `${capability.id} legacyId`,
    );
  }
});

test("an unknown parameter on a new capability is rejected", () => {
  const issues = validateOrder(
    sample({ params: { files: ["report.pdf"], pages: [1], flavour: "x" } }),
    menu,
  );
  assert.deepEqual(
    issues.map((i) => i.code),
    ["unknown_param"],
  );
  assert.equal(issues[0].param, "flavour");
});

test("a correct order for a new capability passes validation", () => {
  assert.deepEqual(validateOrder(sample(), menu), []);
});

test("running a new capability without an engine reports unavailable instead of throwing", async () => {
  const ticket = {
    schemaVersion: 1,
    goal: "extract images",
    steps: [{ ...sample(), id: "step-1" }],
  };
  const outcome = await runTicket(ticket, {
    menu,
    resolveEngine: () => undefined,
  });
  assert.equal(outcome.status, "unavailable");
  assert.equal(outcome.ok, false);
  assert.equal(outcome.failedStep, "step-1");
});
