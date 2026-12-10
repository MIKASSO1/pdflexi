import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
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
import {
  parsePageRange,
  splitFileNames,
} from "../src/features/home/pageRange.ts";

const { menu } = buildMenu(registryJson);

if (!listEngines().includes(pdfEngine.id)) registerEngine(pdfEngine);

const makePdf = async (count) => {
  const doc = await PDFDocument.create();
  for (let index = 0; index < count; index += 1) doc.addPage([300, 400]);
  return new Uint8Array(await doc.save());
};

const order = (capabilityId, params) => ({
  capabilityId,
  params,
  provenance: `${capabilityId} from the tools list`,
});

const runStep = async (capabilityId, params) => {
  const capability = menu.get(capabilityId);
  assert.ok(capability, `${capabilityId} exists in the menu`);
  assert.equal(
    resolveEngine(capability)?.id,
    "pdf",
    `${capabilityId} resolves to the pdf engine`,
  );
  assert.deepEqual(
    validateOrder(order(capabilityId, params), menu),
    [],
    `${capabilityId} params validate`,
  );
  return pdfEngine.execute({ capability, order: order(capabilityId, params) });
};

const pagesOf = async (bytes) => (await PDFDocument.load(bytes)).getPageCount();

const single = (bytes, name = "input.pdf") => [{ name, bytes }];

test("watermark runs on a 3-page PDF and keeps the page count", async () => {
  const source = await makePdf(3);
  const result = await runStep("watermark", {
    files: single(source),
    text: "CONFIDENTIAL",
  });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.verified, true);
  assert.equal(result.outputs.length, 1);
  assert.equal(await pagesOf(result.outputs[0]), 3);
  assert.ok(
    result.outputs[0].length > source.length,
    "the watermarked file is larger than the source",
  );
});

test("a watermark text longer than 100 characters is rejected by validateOrder", () => {
  const long = "x".repeat(101);
  const issues = validateOrder(
    order("watermark", { files: single(new Uint8Array([1])), text: long }),
    menu,
  );

  assert.equal(issues.length, 1);
  assert.equal(issues[0].code, "invalid_param");
  assert.equal(issues[0].param, "text");
});

test("the watermark engine refuses a text past the limit instead of drawing a cut one", async () => {
  const source = await makePdf(1);
  const capability = menu.get("watermark");
  const result = await pdfEngine.execute({
    capability,
    order: {
      capabilityId: "watermark",
      params: { files: single(source), text: "y".repeat(101) },
    },
  });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, "invalid_text");
});

test("page numbers runs on a 3-page PDF and keeps the page count", async () => {
  const source = await makePdf(3);
  const result = await runStep("page-numbers", { files: single(source) });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.verified, true);
  assert.equal(result.outputs.length, 1);
  assert.equal(await pagesOf(result.outputs[0]), 3);
  assert.ok(
    result.outputs[0].length > source.length,
    "the numbered file is larger than the source",
  );
});

test("repair runs on a valid PDF and hands back a loadable file", async () => {
  const source = await makePdf(3);
  const result = await runStep("repair", { files: single(source) });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.verified, true);
  assert.equal(result.outputs.length, 1);
  assert.equal(await pagesOf(result.outputs[0]), 3);
  assert.ok(result.outputs[0].length > 0);
});

test("repair reports a file that cannot be read as a PDF", async () => {
  const capability = menu.get("repair");
  const result = await pdfEngine.execute({
    capability,
    order: {
      capabilityId: "repair",
      params: { files: single(new TextEncoder().encode("not a pdf at all")) },
    },
  });

  assert.equal(result.ok, false);
  assert.equal(result.error?.code, "unreadable_pdf");
  assert.equal(result.outputs.length, 0);
});

test("split by contract range 2-3 on a 5-page PDF gives one 2-page file", async () => {
  const source = await makePdf(5);
  const result = await runStep("split", {
    files: single(source),
    mode: "ranges",
    pages: { from: 2, to: 3 },
  });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.outputs.length, 1);
  assert.equal(await pagesOf(result.outputs[0]), 2);
});

test("split without a mode keeps giving one PDF per page", async () => {
  const source = await makePdf(5);
  const result = await runStep("split", {
    files: single(source),
    mode: "each",
  });

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.outputs.length, 5);
  for (const output of result.outputs) assert.equal(await pagesOf(output), 1);
});

test("the split prompt turns a page number and a range into engine params", () => {
  assert.deepEqual(parsePageRange("3", 5), { mode: "ranges", pages: [3] });
  assert.deepEqual(parsePageRange("2-5", 5), {
    mode: "ranges",
    pages: { from: 2, to: 5 },
  });
  assert.deepEqual(parsePageRange(" 2 - 5 ", 5), {
    mode: "ranges",
    pages: { from: 2, to: 5 },
  });
  assert.deepEqual(parsePageRange("", 5), { mode: "each" });
});

test("the split prompt cancels on input the file cannot satisfy", () => {
  for (const bad of ["abc", "0", "6", "5-2", "2-6", "1-", "-3", "1,2"]) {
    assert.equal(
      parsePageRange(bad, 5),
      null,
      `${JSON.stringify(bad)} is refused`,
    );
  }
});

test("split downloads are named after the pages that were extracted", () => {
  assert.deepEqual(splitFileNames(parsePageRange("3", 5), 5, "report"), [
    "pages-3.pdf",
  ]);
  assert.deepEqual(splitFileNames(parsePageRange("2-5", 5), 5, "report"), [
    "pages-2-5.pdf",
  ]);
  assert.deepEqual(splitFileNames(parsePageRange("", 3), 3, "report"), [
    "report-page-1.pdf",
    "report-page-2.pdf",
    "report-page-3.pdf",
  ]);
});
