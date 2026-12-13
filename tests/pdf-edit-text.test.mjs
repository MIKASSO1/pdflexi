import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import {
  buildMenu,
  validateOrder,
} from "../src/core/capabilities/contract.mjs";
import {
  listEngines,
  registerEngine,
  resolveEngine,
} from "../src/core/engines/registry.ts";
import { pdfEngine } from "../src/core/engines/pdfEngine.ts";

const { menu } = buildMenu(registryJson);
if (!listEngines().includes(pdfEngine.id)) registerEngine(pdfEngine);

const runEngine = (capabilityId, params) =>
  pdfEngine.execute({
    capability: menu.get(capabilityId),
    order: { capabilityId, params, provenance: `direct ${capabilityId} test` },
  });

// A PDF a reader can actually see: each page draws one line with Helvetica,
// so its content stream holds a plain literal string per line.
const textPdf = async (lines) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const line of lines) {
    const page = doc.addPage([300, 120]);
    page.drawText(line, { x: 24, y: 60, size: 14, font });
  }
  return new Uint8Array(await doc.save());
};

const pdfjsLegacy = ["pdfjs-dist", "legacy", "build", "pdf.mjs"].join("/");
const pageTexts = async (bytes) => {
  const pdfjs = await import(pdfjsLegacy);
  // Same reason as the engine: without font data pdf.js fetches it on demand, and how it
  // maps a non-embedded standard font depends on whether that fetch has landed. Point it
  // at the installed copy so the answer is the same on every run.
  const doc = await pdfjs.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    standardFontDataUrl: "node_modules/pdfjs-dist/standard_fonts/",
  }).promise;
  try {
    const texts = [];
    for (let index = 1; index <= doc.numPages; index += 1) {
      const page = await doc.getPage(index);
      const content = await page.getTextContent();
      texts.push(content.items.map((item) => item.str ?? "").join(" "));
    }
    return texts;
  } finally {
    await doc.destroy();
  }
};

test("edit-text declares one file and a free, deterministic find/replace order", () => {
  const capability = menu.get("edit-text");
  assert.ok(capability, "edit-text is in the menu");
  assert.equal(resolveEngine(capability)?.id, "pdf");
  assert.equal(pdfEngine.supports(capability), true);
  assert.equal(
    capability.requiresAi,
    false,
    "plain replacement needs no model",
  );
  assert.deepEqual(capability.params.files, menu.get("compress").params.files);
  assert.ok(capability.params.find, "find is declared");
  assert.ok(capability.params.replace, "replace is declared");
  assert.deepEqual(
    { min: capability.params.find.min, max: capability.params.find.max },
    { min: 1, max: 200 },
    "find takes 1-200 characters",
  );
  assert.deepEqual(
    { min: capability.params.replace.min, max: capability.params.replace.max },
    { min: 1, max: 200 },
    "replace takes 1-200 characters: an empty replacement is not a deletion",
  );
  assert.equal(
    capability.params.pages.required,
    undefined,
    "pages stay optional so a whole document can be replaced",
  );

  const check = (params) =>
    validateOrder(
      {
        capabilityId: "edit-text",
        params,
        provenance: "a user asked to replace text in a PDF",
      },
      menu,
    );

  assert.deepEqual(
    check({ files: ["a.pdf"], find: "ACME", replace: "Beta" }),
    [],
    "a real order passes the contract",
  );
  const empty = check({ files: ["a.pdf"], find: "ACME", replace: "" });
  assert.deepEqual(
    empty.map((entry) => [entry.code, entry.param]),
    [["invalid_param", "replace"]],
    "an empty replacement is refused as an invalid parameter, never applied as a deletion",
  );
  assert.ok(
    check({ files: ["a.pdf"], replace: "Beta" }).some(
      (entry) => entry.param === "find",
    ),
    "find is required",
  );
});

test("edit-text refuses an empty replacement even when called straight at the engine", async () => {
  const bytes = await textPdf(["ACME Corp"]);
  const result = await runEngine("edit-text", {
    files: [{ name: "a.pdf", bytes }],
    find: "ACME",
    replace: "",
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "invalid_param");
  assert.match(result.error.message, /at least one character/);
  assert.deepEqual(result.outputs, [], "nothing is written");
});

test("edit-text replaces the text, keeps the page readable and leaves the original alone", async () => {
  const before = await textPdf(["ACME Corp annual report"]);
  const copy = before.slice();
  assert.deepEqual(await pageTexts(before), ["ACME Corp annual report"]);

  const result = await runEngine("edit-text", {
    files: [{ name: "a.pdf", bytes: before }],
    find: "ACME",
    replace: "Beta",
  });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.verified, true);
  assert.equal(result.outputs.length, 1);
  assert.deepEqual(before, copy, "the input bytes are untouched");

  const [text] = await pageTexts(result.outputs[0]);
  assert.match(text, /Beta Corp annual report/);
  assert.doesNotMatch(text, /ACME/);
});

test("edit-text edits only the chosen pages", async () => {
  const before = await textPdf(["ACME first page", "ACME second page"]);
  const result = await runEngine("edit-text", {
    files: [{ name: "a.pdf", bytes: before }],
    find: "ACME",
    replace: "Beta",
    pages: [2],
  });

  assert.equal(result.ok, true, result.error?.message);
  const texts = await pageTexts(result.outputs[0]);
  assert.match(texts[0], /ACME first page/, "page 1 is untouched");
  assert.match(texts[1], /Beta second page/, "page 2 is edited");
});

test("edit-text refuses text it cannot find instead of writing a broken file", async () => {
  const result = await runEngine("edit-text", {
    files: [{ name: "a.pdf", bytes: await textPdf(["Nothing to see here"]) }],
    find: "ACME",
    replace: "Beta",
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "text_not_found");
  assert.deepEqual(result.outputs, [], "no file is returned on failure");
});

test("edit-text refuses a replacement the page encoding cannot hold", async () => {
  const result = await runEngine("edit-text", {
    files: [{ name: "a.pdf", bytes: await textPdf(["ACME Corp"]) }],
    find: "ACME",
    replace: "شركة",
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "unsupported_encoding");
  assert.deepEqual(result.outputs, []);
});

test("edit-text refuses a file that is not a PDF", async () => {
  const result = await runEngine("edit-text", {
    files: [{ name: "a.pdf", bytes: new Uint8Array([1, 2, 3, 4]) }],
    find: "ACME",
    replace: "Beta",
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "unreadable_pdf");
});
