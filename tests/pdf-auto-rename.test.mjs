import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import { buildMenu } from "../src/core/capabilities/contract.mjs";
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

// A PDF whose first page carries a real, drawable line of text.
const textPdf = async (lines, { title, name = "input.pdf" } = {}) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const line of lines) {
    const page = doc.addPage([320, 160]);
    page.drawText(line, { x: 24, y: 90, size: 14, font });
  }
  if (title) doc.setTitle(title);
  return { name, bytes: new Uint8Array(await doc.save()) };
};

// A page with no text layer at all: what a scan looks like.
const blankPdf = async ({ title, name = "input.pdf" } = {}) => {
  const doc = await PDFDocument.create();
  doc.addPage([320, 160]);
  if (title) doc.setTitle(title);
  return { name, bytes: new Uint8Array(await doc.save()) };
};

const rename = (file) => runEngine("auto-rename", { files: [file] });
const stemOf = (name) => name.replace(/\.pdf$/, "");
const chars = (value) => Array.from(value).length;

const ILLEGAL = /[<>:"/\\|?*\u0000-\u001f\u007f]/;

test("auto-rename declares one file, a free local order and a files output", () => {
  const capability = menu.get("auto-rename");
  assert.ok(capability, "auto-rename is in the menu");
  assert.equal(resolveEngine(capability)?.id, "pdf");
  assert.equal(pdfEngine.supports(capability), true);
  assert.equal(capability.output, "files", "one named file comes back");
  assert.equal(capability.requiresAi, false, "a name needs no model");
  assert.deepEqual(
    { min: capability.params.files.min, max: capability.params.files.max },
    { min: 1, max: 1 },
    "one PDF per order",
  );
});

test("auto-rename takes the name from the title metadata first", async () => {
  const file = await textPdf(["Quarterly revenue", "Second line"], {
    title: "Q3 Revenue Report",
  });
  const result = await rename(file);

  assert.equal(result.ok, true);
  assert.equal(result.verified, true);
  assert.equal(result.outputs.length, 1);
  assert.equal(result.outputs[0].name, "Q3 Revenue Report.pdf");
  assert.ok(
    result.warnings.some((line) => line.includes("title metadata")),
    "the result says where the name came from",
  );
});

test("auto-rename falls back to the first text line when there is no title", async () => {
  // The first page carries no text at all (a cover), so the line has to come from page 2.
  const file = await textPdf(["", "  Board minutes  ", "Second paragraph"]);
  const result = await rename(file);

  assert.equal(result.ok, true);
  assert.equal(result.outputs[0].name, "Board minutes.pdf");
  assert.ok(
    result.warnings.some((line) =>
      line.includes("first line of text, on page 2"),
    ),
    "the result names the line and its page, and skips the text-less page",
  );
});

test("auto-rename replaces characters a file name cannot carry", async () => {
  const file = await blankPdf({ title: 'Re: Q3/Q4 "draft" <v2>|final*?' });
  const result = await rename(file);

  assert.equal(result.ok, true);
  const { name } = result.outputs[0];
  assert.equal(ILLEGAL.test(name), false, `no illegal character in "${name}"`);
  assert.equal(name, "Re Q3 Q4 draft v2 final.pdf");
  assert.equal(/\s{2,}/.test(name), false, "whitespace is collapsed");
});

test("auto-rename shortens a long name and keeps a usable extension", async () => {
  const file = await blankPdf({ title: "A".repeat(140) });
  const result = await rename(file);

  assert.equal(result.ok, true);
  const { name } = result.outputs[0];
  assert.equal(name.endsWith(".pdf"), true);
  assert.equal(chars(stemOf(name)), 80, "the stem stops at 80 characters");
  assert.ok(
    result.warnings.some((line) => line.includes("shortened")),
    "the shortening is reported, not silent",
  );
});

test("auto-rename hands back the input bytes and never changes the original", async () => {
  const file = await textPdf(["Scan of the lease"], { title: "Lease" });
  const before = file.bytes.slice();
  const result = await rename(file);

  assert.equal(result.ok, true);
  assert.deepEqual(
    result.outputs[0].bytes,
    before,
    "the output is the input, byte for byte",
  );
  assert.equal(result.outputs[0].bytes.length, before.length);
  assert.deepEqual(file.bytes, before, "the caller's buffer is untouched");
  assert.notEqual(
    result.outputs[0].bytes,
    file.bytes,
    "and it is a copy, not the same buffer",
  );
});

test("auto-rename refuses a corrupt file with unreadable_pdf and writes nothing", async () => {
  const result = await rename({
    name: "broken.pdf",
    bytes: new Uint8Array([1, 2, 3, 4, 5]),
  });

  assert.equal(result.ok, false);
  assert.equal(result.verified, false);
  assert.equal(result.error.code, "unreadable_pdf");
  assert.deepEqual(result.outputs, [], "no file comes back");
});

test("auto-rename refuses a document with no title, no text and no usable name", async () => {
  const file = await blankPdf({ name: "...pdf" });
  const result = await rename(file);

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "no_name_derivable");
  assert.deepEqual(result.outputs, [], "no half-named file comes back");
});

test("auto-rename keeps the original file name when the document carries nothing else", async () => {
  const file = await blankPdf({ name: "/tmp/uploads/Scan 2024-01-02.pdf" });
  const result = await rename(file);

  assert.equal(result.ok, true);
  assert.equal(
    result.outputs[0].name,
    "Scan 2024-01-02.pdf",
    "no directory, no double extension",
  );
  assert.ok(
    result.warnings.some((line) => line.includes("original file name")),
    "the fallback is stated",
  );
});

test("auto-rename gives the same name every time for the same file", async () => {
  const file = await textPdf(["Invoice 0042"], { title: "Invoice 0042" });
  const first = await rename(file);
  const second = await rename(file);

  assert.equal(first.outputs[0].name, second.outputs[0].name);
  assert.deepEqual(first.outputs[0].bytes, second.outputs[0].bytes);
});
