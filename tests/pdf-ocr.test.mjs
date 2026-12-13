import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { GlobalFonts, createCanvas } from "@napi-rs/canvas";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import { buildMenu, runTicket } from "../src/core/capabilities/contract.mjs";
import { listEngines, registerEngine } from "../src/core/engines/registry.ts";
import {
  ocrDocument,
  ocrEngine,
  setOcrCanvasFactory,
} from "../src/core/engines/ocrEngine.ts";
import { protectPdf } from "../src/core/engines/pdfCrypto.ts";

const { menu } = buildMenu(registryJson);
if (!listEngines().includes(ocrEngine.id)) registerEngine(ocrEngine);
setOcrCanvasFactory(() => createCanvas(1, 1));

// The data and fonts are the ones the app ships; a test that read anything else would
// prove nothing about the product.
const LANG_PATH = path.resolve("public/tessdata");
const FONT_PATH = `${path.resolve("public/pdfjs/standard_fonts")}/`;
const canvas = () => createCanvas(1, 1);
const ocr = (bytes, extra = {}) =>
  ocrDocument({
    bytes,
    createCanvas: canvas,
    langPath: LANG_PATH,
    standardFontDataUrl: FONT_PATH,
    ...extra,
  });
const at = (bytes, name = "scan.pdf") => ({ name, bytes });
const runEngine = (params) =>
  ocrEngine.execute({
    capability: menu.get("ocr"),
    order: { capabilityId: "ocr", params, provenance: "direct ocr test" },
  });

const latinPdf = async (pages, font = StandardFonts.Helvetica) => {
  const doc = await PDFDocument.create();
  const embedded = await doc.embedFont(font);
  for (const lines of pages) {
    const page = doc.addPage([480, 200]);
    lines.forEach((line, index) =>
      page.drawText(line, {
        x: 30,
        y: 150 - index * 40,
        size: 22,
        font: embedded,
      }),
    );
  }
  return new Uint8Array(await doc.save());
};

const blankPdf = async () => {
  const doc = await PDFDocument.create();
  doc.addPage([480, 200]);
  return new Uint8Array(await doc.save());
};

const arabicPdf = async (text) => {
  const registered = GlobalFonts.registerFromPath(
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "DejaVuOcr",
  );
  if (!registered) return null;
  const source = createCanvas(560, 170);
  const context = source.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, source.width, source.height);
  context.fillStyle = "#000";
  context.font = "34px DejaVuOcr";
  context.direction = "rtl";
  context.fillText(text, 520, 100);
  const doc = await PDFDocument.create();
  const image = await doc.embedPng(source.toBuffer("image/png"));
  const page = doc.addPage([560, 170]);
  page.drawImage(image, { x: 0, y: 0, width: 560, height: 170 });
  return new Uint8Array(await doc.save());
};

test("an English page is read as the text drawn on it", async () => {
  const bytes = await latinPdf([
    ["MEASURED TEXT 12345", "Invoice total 42.50 USD"],
  ]);
  const before = new Uint8Array(bytes);
  const result = await ocr(bytes);
  assert.equal(result.ok, true, result.ok ? "" : result.message);
  assert.match(result.text, /MEASURED TEXT 12345/);
  assert.match(result.text, /Invoice total 42\.50 USD/);
  assert.deepEqual(result.pages, [1]);
  assert.ok(result.confidence >= 80, `confidence was ${result.confidence}`);
  assert.deepEqual(bytes, before, "the source file must come back unchanged");
});

test("French accents survive OCR", async () => {
  const bytes = await latinPdf([
    ["Numéro de facture 42", "Total à payer 99,90 EUR"],
  ]);
  const result = await ocr(bytes, { language: "fr" });
  assert.equal(result.ok, true, result.ok ? "" : result.message);
  assert.match(result.text, /Numéro de facture 42/);
  assert.match(result.text, /Total à payer/);
  assert.equal(result.traineddata, "fra");
});

test("an Arabic page is read from its pixels", async (t) => {
  const bytes = await arabicPdf("رقم الفاتورة");
  if (!bytes) {
    t.skip("DejaVu Sans is not installed on this host");
    return;
  }
  const result = await ocr(bytes, { language: "ar" });
  assert.equal(result.ok, true, result.ok ? "" : result.message);
  assert.equal(result.language, "ar");
  assert.equal(result.traineddata, "ara");
  assert.match(result.text, /الفاتورة/);
});

test("page selection reads only the chosen page", async () => {
  const bytes = await latinPdf([
    ["PAGE ONE ALPHA"],
    ["PAGE TWO BRAVO"],
    ["PAGE THREE CHARLIE"],
  ]);
  const result = await ocr(bytes, { pages: [2] });
  assert.equal(result.ok, true, result.ok ? "" : result.message);
  assert.deepEqual(result.pages, [2]);
  assert.match(result.text, /BRAVO/);
  assert.doesNotMatch(result.text, /ALPHA|CHARLIE/);
});

test("the language defaults to en and is recorded", async () => {
  const bytes = await latinPdf([["DEFAULT LANGUAGE CHECK"]]);
  const result = await ocr(bytes);
  assert.equal(result.ok, true, result.ok ? "" : result.message);
  assert.equal(result.language, "en");
  assert.equal(result.traineddata, "eng");
});

test("only ocr gained a required single-file input", () => {
  const ocrBinding = menu.get("ocr");
  assert.equal(ocrBinding.params.files.type, "files");
  assert.equal(ocrBinding.params.files.min, 1);
  assert.equal(ocrBinding.params.files.max, 1);
  assert.equal(ocrBinding.params.files.required, true);
  assert.equal(ocrBinding.output, "text");

  const withoutFiles = [...menu.values()].filter(
    (capability) =>
      ["pdf", "convert", "ocr"].includes(capability.engine) &&
      !capability.params?.files,
  );
  assert.deepEqual(
    withoutFiles.map((capability) => capability.id),
    [],
  );
});

test("an order with no file is refused before the engine runs", async () => {
  const outcome = await runTicket(
    {
      schemaVersion: 1,
      goal: "ocr without a file",
      steps: [
        {
          id: "s1",
          capabilityId: "ocr",
          params: {},
          provenance: "ocr without a file",
        },
      ],
    },
    { menu, resolveEngine: () => ocrEngine },
  );
  assert.equal(outcome.ok, false);
  assert.equal(outcome.status, "invalid");
  assert.ok(outcome.issues.some((issue) => issue.code === "missing_param"));
  assert.equal(outcome.results.length, 0);
});

test("corrupt bytes are refused unreadable_pdf", async () => {
  const result = await ocr(new Uint8Array([1, 2, 3, 4, 5]));
  assert.equal(result.ok, false);
  assert.equal(result.code, "unreadable_pdf");
});

test("a password-protected file is refused with the unlock message", async () => {
  const plain = await latinPdf([["SECRET PAYLOAD"]]);
  const { bytes } = await protectPdf(plain, {
    password: "open-me",
    ownerPassword: "owner",
  });
  const result = await ocr(bytes);
  assert.equal(result.ok, false);
  assert.equal(result.code, "unreadable_pdf");
  assert.match(result.message, /unlock it first/);
});

test("a page with no text is refused nothing_to_ocr", async () => {
  const result = await ocr(await blankPdf());
  assert.equal(result.ok, false);
  assert.equal(result.code, "nothing_to_ocr");
});

test("a source that changes mid-run is refused input_mutated", async () => {
  const bytes = await latinPdf([["MUTATION GUARD"]]);
  const result = await ocr(bytes, {
    createCanvas: () => {
      // The caller's own array changes while the run is in flight.
      bytes[bytes.length - 1] = (bytes[bytes.length - 1] + 1) % 256;
      return createCanvas(1, 1);
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "input_mutated");
});

test("OCR runs with the network disabled", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error("network is disabled for this test");
  };
  try {
    const bytes = await latinPdf([["OFFLINE OCR 777"]]);
    const result = await ocr(bytes);
    assert.equal(result.ok, true, result.ok ? "" : result.message);
    assert.match(result.text, /OFFLINE OCR 777/);
  } finally {
    globalThis.fetch = original;
  }
});

test("the engine returns exactly one text output", async () => {
  const bytes = await latinPdf([["ENGINE OUTPUT CHECK 31415"]]);
  const result = await runEngine({ files: [at(bytes)], language: "en" });
  assert.equal(result.ok, true, result.ok ? "" : result.error.message);
  assert.equal(result.outputs.length, 1);
  assert.equal(typeof result.outputs[0], "string");
  assert.match(result.outputs[0], /ENGINE OUTPUT CHECK 31415/);
});

test("an unsupported language code is refused", async () => {
  const bytes = await latinPdf([["LANGUAGE GUARD"]]);
  const result = await ocr(bytes, { language: "de" });
  assert.equal(result.ok, false);
  assert.equal(result.code, "unsupported_language");
});
