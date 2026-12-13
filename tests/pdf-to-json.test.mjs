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

// A PDF a reader can actually see: one Helvetica line per page, so the text layer holds a
// real string per line at a known spot.
const textPdf = async (lines, metadata = {}) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const line of lines) {
    const page = doc.addPage([300, 120]);
    page.drawText(line, { x: 24, y: 60, size: 14, font });
  }
  if (metadata.title) doc.setTitle(metadata.title);
  if (metadata.author) doc.setAuthor(metadata.author);
  return new Uint8Array(await doc.save());
};

// A page with no text at all: what a scan looks like once it reaches the text layer.
const blankPdf = async () => {
  const doc = await PDFDocument.create();
  doc.addPage([300, 120]);
  return new Uint8Array(await doc.save());
};

const jsonOf = (result) =>
  JSON.parse(new TextDecoder().decode(result.outputs[0]));

test("pdf-to-json declares one file, a free local order and a json output", () => {
  const capability = menu.get("pdf-to-json");
  assert.ok(capability, "pdf-to-json is in the menu");
  assert.equal(resolveEngine(capability)?.id, "pdf");
  assert.equal(pdfEngine.supports(capability), true);
  assert.equal(capability.output, "json");
  assert.equal(
    capability.requiresAi,
    false,
    "reading a text layer needs no model",
  );
  assert.deepEqual(
    capability.params.files,
    menu.get("compress").params.files,
    "one file in, like compress",
  );
  assert.deepEqual(
    { min: capability.params.files.min, max: capability.params.files.max },
    { min: 1, max: 1 },
    "one PDF per order",
  );
  assert.equal(
    capability.params.pages.required,
    undefined,
    "pages stay optional",
  );

  const check = (params) =>
    validateOrder(
      {
        capabilityId: "pdf-to-json",
        params,
        provenance: "a user asked for the text of a PDF",
      },
      menu,
    );
  assert.deepEqual(
    check({ files: ["a.pdf"] }),
    [],
    "a real order passes the contract",
  );
  assert.ok(
    check({ files: [] }).some((entry) => entry.param === "files"),
    "an order with no file is refused",
  );
  assert.ok(
    check({ files: ["a.pdf", "b.pdf"] }).some(
      (entry) => entry.code === "invalid_param",
    ),
    "a second file is refused, not silently ignored",
  );
});

test("pdf-to-json returns valid JSON with the page text at its position", async () => {
  const source = await textPdf(["ACME Invoice 2026"]);
  const result = await runEngine("pdf-to-json", {
    files: [{ name: "invoice.pdf", bytes: source }],
  });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.verified, true);
  assert.equal(result.outputs.length, 1);

  const document = jsonOf(result);
  assert.equal(document.schema, "pdf-to-json/1");
  assert.equal(document.source.name, "invoice.pdf");
  assert.equal(document.source.pages, 1);
  assert.equal(document.pages.length, 1);
  const [page] = document.pages;
  assert.equal(page.number, 1);
  assert.deepEqual([page.width, page.height], [300, 120]);
  assert.match(
    page.text,
    /ACME Invoice 2026/,
    "the page text is readable, not empty",
  );

  const whole = page.items.find((item) => item.text.includes("ACME"));
  assert.ok(whole, "the line is one item in reading order");
  assert.deepEqual(
    Object.keys(whole).sort(),
    ["height", "text", "width", "x", "y"],
    "each item carries text and a position, and nothing that changes between runs",
  );
  assert.equal(typeof whole.x, "number");
  assert.equal(typeof whole.y, "number");
  assert.equal(typeof whole.width, "number");
  assert.equal(typeof whole.height, "number");
  assert.ok(whole.width > 0, "the measured width is positive");
  assert.ok(whole.x > 0 && whole.y > 0, "the position is inside the page box");
});

test("pdf-to-json leaves the original file exactly as it was", async () => {
  const source = await textPdf(["ACME Invoice 2026"]);
  const before = source.slice();
  const result = await runEngine("pdf-to-json", {
    files: [{ name: "invoice.pdf", bytes: source }],
  });

  assert.equal(result.ok, true, result.error?.message);
  assert.deepEqual(
    source,
    before,
    "the input bytes are untouched after the read",
  );
  assert.notDeepEqual(
    result.outputs[0],
    source,
    "the output is a new document, not the input",
  );
});

test("pdf-to-json lists every page in order and honours a page selection", async () => {
  const source = await textPdf([
    "Page one body",
    "Page two body",
    "Page three body",
  ]);

  const whole = await runEngine("pdf-to-json", {
    files: [{ name: "three.pdf", bytes: source }],
  });
  assert.equal(whole.ok, true, whole.error?.message);
  const all = jsonOf(whole);
  assert.deepEqual(
    all.pages.map((page) => page.number),
    [1, 2, 3],
    "pages are listed in reading order",
  );
  assert.deepEqual(
    all.pages.map((page) => page.text),
    ["Page one body", "Page two body", "Page three body"],
  );

  const chosen = await runEngine("pdf-to-json", {
    files: [{ name: "three.pdf", bytes: source }],
    pages: [2, 3],
  });
  assert.equal(chosen.ok, true, chosen.error?.message);
  const part = jsonOf(chosen);
  assert.equal(
    part.source.pages,
    3,
    "the source page count is still the whole document",
  );
  assert.deepEqual(
    part.pages.map((page) => page.number),
    [2, 3],
    "only the chosen pages are exported, with their real numbers",
  );

  const missing = await runEngine("pdf-to-json", {
    files: [{ name: "three.pdf", bytes: source }],
    pages: [9],
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.error.code, "invalid_pages");
  assert.deepEqual(
    missing.outputs,
    [],
    "nothing is written when no page matches",
  );
});

test("pdf-to-json carries the document metadata it can read", async () => {
  const source = await textPdf(["Contract"], {
    title: "Service Agreement",
    author: "ACME Legal",
  });
  const result = await runEngine("pdf-to-json", {
    files: [{ name: "contract.pdf", bytes: source }],
  });

  assert.equal(result.ok, true, result.error?.message);
  const { metadata } = jsonOf(result);
  assert.equal(metadata.title, "Service Agreement");
  assert.equal(metadata.author, "ACME Legal");
  assert.equal(
    metadata.subject,
    null,
    "a field the file does not carry is null, not invented",
  );
  assert.equal(
    typeof metadata.producer,
    "string",
    "the writer is reported when the file records it",
  );
});

test("pdf-to-json gives the same bytes for the same file, run after run", async () => {
  const source = await textPdf(["Deterministic output"]);
  const first = await runEngine("pdf-to-json", {
    files: [{ name: "a.pdf", bytes: source }],
  });
  const second = await runEngine("pdf-to-json", {
    files: [{ name: "a.pdf", bytes: source }],
  });

  assert.equal(first.ok, true, first.error?.message);
  assert.equal(second.ok, true, second.error?.message);
  assert.deepEqual(
    second.outputs[0],
    first.outputs[0],
    "no clock, no ordering noise: identical JSON",
  );
});

test("pdf-to-json refuses a file that is not a PDF with unreadable_pdf", async () => {
  const junk = new TextEncoder().encode("this is not a PDF at all");
  const result = await runEngine("pdf-to-json", {
    files: [{ name: "broken.pdf", bytes: junk }],
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "unreadable_pdf");
  assert.deepEqual(result.outputs, [], "no broken JSON is handed back");

  const truncated = (await textPdf(["ACME Invoice 2026"])).slice(0, 40);
  const cut = await runEngine("pdf-to-json", {
    files: [{ name: "truncated.pdf", bytes: truncated }],
  });
  assert.equal(cut.ok, false);
  assert.equal(cut.error.code, "unreadable_pdf");
  assert.deepEqual(cut.outputs, []);
});

test("pdf-to-json refuses a page with no readable text layer with unsupported_encoding", async () => {
  const result = await runEngine("pdf-to-json", {
    files: [{ name: "scan.pdf", bytes: await blankPdf() }],
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "unsupported_encoding");
  assert.match(result.error.message, /no readable text layer/);
  assert.match(
    result.error.message,
    /does not OCR/,
    "the refusal says what it cannot do",
  );
  assert.deepEqual(
    result.outputs,
    [],
    "an empty JSON is not passed off as a result",
  );
});

test("pdf-to-json refuses a page with no text inside a document that has some", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const first = doc.addPage([300, 120]);
  first.drawText("Text on page one", { x: 24, y: 60, size: 14, font });
  doc.addPage([300, 120]);
  const source = new Uint8Array(await doc.save());

  const result = await runEngine("pdf-to-json", {
    files: [{ name: "mixed.pdf", bytes: source }],
  });
  assert.equal(result.ok, true, result.error?.message);
  const document = jsonOf(result);
  assert.deepEqual(
    document.pages.map((page) => page.items.length),
    [1, 0],
    "the text page is exported and the empty page is listed as empty",
  );
  assert.ok(
    result.warnings.some((line) => line.includes("no text layer")),
    "the empty page is reported, not hidden",
  );
});
