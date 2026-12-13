import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFDict, StandardFonts } from "pdf-lib";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import { buildMenu } from "../src/core/capabilities/contract.mjs";
import {
  listEngines,
  registerEngine,
  resolveEngine,
} from "../src/core/engines/registry.ts";
import { pdfEngine } from "../src/core/engines/pdfEngine.ts";
import { protectPdf } from "../src/core/engines/pdfCrypto.ts";

const { menu } = buildMenu(registryJson);
if (!listEngines().includes(pdfEngine.id)) registerEngine(pdfEngine);

const runEngine = (params) =>
  pdfEngine.execute({
    capability: menu.get("redact-basic"),
    order: {
      capabilityId: "redact-basic",
      params,
      provenance: "direct redact-basic test",
    },
  });

const redact = (file, rects) => runEngine({ files: [file], rects });
const at = (bytes, name = "statement.pdf") => ({ name, bytes });
const codesOf = (result) => (result.ok ? [] : [result.error.code]);

const pageContent = async (bytes, pageNumber = 1) => {
  const { PDFArray, decodePDFRawStream } = await import("pdf-lib");
  const doc = await PDFDocument.load(bytes);
  const contents = doc.getPages()[pageNumber - 1].node.Contents();
  const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
  return refs
    .map((ref) =>
      Buffer.from(
        decodePDFRawStream(doc.context.lookup(ref)).decode(),
      ).toString("latin1"),
    )
    .join("\n");
};

const pdfjsLegacy = ["pdfjs-dist", "legacy", "build", "pdf.mjs"].join("/");
const pageTexts = async (bytes) => {
  const pdfjs = await import(pdfjsLegacy);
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

// The rectangle is measured from the real font metrics, not guessed: it starts where the
// first character of the needle starts and ends where its last advance ends.
const SIZE = 14;
const BASE_X = 60;
const BASE_Y = 700;
const measureOf = async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  return (text) => font.widthOfTextAtSize(text, SIZE);
};
const rectOf = (measure, line, needle) => {
  const start = line.indexOf(needle);
  assert.ok(start >= 0, `"${needle}" is in "${line}"`);
  return {
    page: 1,
    x: BASE_X + measure(line.slice(0, start)),
    y: BASE_Y - SIZE * 0.3,
    width: measure(needle),
    height: SIZE * 1.1,
  };
};

const linePdf = async (lines) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const line of lines) {
    const page = doc.addPage([595, 842]);
    page.drawText(line, { x: BASE_X, y: BASE_Y, size: SIZE, font });
  }
  return new Uint8Array(await doc.save());
};

test("redact-basic declares one file, explicit rectangles and no model", () => {
  const capability = menu.get("redact-basic");
  assert.ok(capability, "redact-basic is in the menu");
  assert.equal(resolveEngine(capability)?.id, "pdf");
  assert.equal(pdfEngine.supports(capability), true);
  assert.equal(capability.requiresAi, false, "plain removal needs no model");
  assert.equal(capability.output, "pdf");
  assert.deepEqual(capability.params.files, menu.get("compress").params.files);
  assert.equal(capability.params.rects.type, "rects");
  assert.equal(capability.params.rects.min, 1);
  assert.equal(capability.params.rects.max, 100);
  assert.equal(capability.params.rects.required, true);

  // The new rule is redact-basic's alone: no other capability gained or lost a param.
  for (const [id, other] of menu) {
    if (id === "redact-basic") continue;
    assert.ok(!("rects" in other.params), `${id} does not take rects`);
  }
});

test("a rectangle takes the characters it covers out of the page and leaves the rest", async () => {
  const measure = await measureOf();
  const line = "Alice Morgan 1234 5678";
  const file = at(await linePdf([line]));
  assert.match((await pageTexts(file.bytes))[0], /Alice Morgan 1234 5678/);

  const result = await redact(file, [rectOf(measure, line, "1234 5678")]);
  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.verified, true);
  assert.equal(result.outputs.length, 1);

  const after = (await pageTexts(result.outputs[0].bytes))[0];
  assert.match(after, /Alice Morgan/, "text left of the rectangle stays");
  assert.ok(
    !/\d/.test(after),
    `no digit of the redacted run is left to extract: "${after}"`,
  );

  // The characters are gone from the page and a black box is drawn where they were.
  const rect = rectOf(measure, line, "1234 5678");
  const content = await pageContent(result.outputs[0].bytes);
  assert.match(content, /0 0 0 rg/, "a black fill is in the page");
  assert.ok(
    content.includes(`1 0 0 1 ${rect.x} ${rect.y} cm`),
    "the black box sits at the rectangle the order named",
  );
});

test("two rectangles on two pages each redact only their own page", async () => {
  const measure = await measureOf();
  const first = "Page one says SECRET";
  const second = "Page two says PUBLIC";
  const file = at(await linePdf([first, second]));
  const result = await redact(file, [
    rectOf(measure, first, "SECRET"),
    { ...rectOf(measure, second, "PUBLIC"), page: 2 },
  ]);
  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.outputs[0].name, "statement-redacted.pdf");

  const after = await pageTexts(result.outputs[0].bytes);
  assert.match(
    after[0],
    /Page one says/,
    `page one keeps its lead-in: "${after[0]}"`,
  );
  assert.match(
    after[1],
    /Page two says/,
    `page two keeps its lead-in: "${after[1]}"`,
  );
  assert.ok(!/SECRET/.test(after.join(" ")));
  assert.ok(!/PUBLIC/.test(after.join(" ")));
});

test("the input file is never touched and the output is a new named PDF", async () => {
  const measure = await measureOf();
  const line = "Keep this, lose that";
  const bytes = await linePdf([line]);
  const snapshot = bytes.slice();
  const file = at(bytes, "note.pdf");

  const result = await redact(file, [rectOf(measure, line, "lose")]);
  assert.equal(result.ok, true, result.error?.message);
  assert.deepEqual(
    [...file.bytes],
    [...snapshot],
    "the caller's bytes are unchanged",
  );
  assert.equal(result.outputs[0].name, "note-redacted.pdf");
  assert.notDeepEqual([...result.outputs[0].bytes], [...snapshot]);

  const reopened = await PDFDocument.load(result.outputs[0].bytes);
  assert.equal(reopened.getPageCount(), 1, "the page count did not change");
  const after = (await pageTexts(result.outputs[0].bytes))[0];
  assert.match(after, /Keep this/, `the rest of the line survives: "${after}"`);
  assert.ok(!/lose/.test(after), `the covered word is gone: "${after}"`);
});

test("an image a rectangle covers stops being drawn and leaves the page", async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([300, 300]);
  page.drawText("photo below", { x: 20, y: 260, size: 12, font });
  const png = Uint8Array.from(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    ),
  );
  page.drawImage(await doc.embedPng(png), {
    x: 60,
    y: 80,
    width: 120,
    height: 120,
  });
  const file = at(new Uint8Array(await doc.save()), "photo.pdf");

  const result = await redact(file, [
    { page: 1, x: 50, y: 70, width: 140, height: 140 },
  ]);
  assert.equal(result.ok, true, result.error?.message);

  const output = await PDFDocument.load(result.outputs[0].bytes);
  const xobjects = output
    .getPages()[0]
    .node.Resources()
    ?.lookupMaybe(PDFName.of("XObject"), PDFDict);
  const images = [];
  for (const key of xobjects ? xobjects.keys() : []) {
    const entry = xobjects.get(key);
    const stream = entry?.dict ? entry : output.context.lookup(entry);
    if (
      stream?.dict?.lookup(PDFName.of("Subtype"))?.asString?.() === "/Image"
    ) {
      images.push(key.asString());
    }
  }
  assert.deepEqual(
    images,
    [],
    "the covered image is no longer in the page's resources",
  );
  const text = (await pageTexts(result.outputs[0].bytes))[0];
  assert.match(text, /photo below/, "text away from the rectangle survives");
});

test("every malformed order is refused with its own code and no output", async () => {
  const file = at(await linePdf(["hello"]));
  const execute = (rects) =>
    pdfEngine.execute({
      capability: {
        id: "redact-basic",
        engine: "pdf",
        op: "redactBasic",
        output: "pdf",
      },
      order: {
        capabilityId: "redact-basic",
        params: { files: [file], rects },
        provenance: "direct",
      },
    });

  for (const rects of [
    [],
    [{ page: 0, x: 10, y: 10, width: 10, height: 10 }],
    [{ page: 1, x: -1, y: 10, width: 10, height: 10 }],
    [{ page: 1, x: 10, y: 10, width: 0, height: 10 }],
    [{ page: 1, x: 10, y: 10, width: 10 }],
    [{ page: 1, x: 10, y: 10, width: 10, height: 10, colour: "black" }],
    [{ page: 1.5, x: 10, y: 10, width: 10, height: 10 }],
  ]) {
    assert.deepEqual(
      codesOf(await execute(rects)),
      ["invalid_rect"],
      JSON.stringify(rects),
    );
  }

  const outside = await redact(file, [
    { page: 1, x: 500, y: 800, width: 200, height: 100 },
  ]);
  assert.deepEqual(
    codesOf(outside),
    ["invalid_rect"],
    "past the page edge is refused, not clipped",
  );

  const beyond = await redact(file, [
    { page: 3, x: 10, y: 10, width: 10, height: 10 },
  ]);
  assert.deepEqual(codesOf(beyond), ["invalid_pages"]);

  const empty = await redact(file, [
    { page: 1, x: 400, y: 300, width: 60, height: 40 },
  ]);
  assert.deepEqual(
    codesOf(empty),
    ["nothing_to_redact"],
    "an empty rectangle writes nothing",
  );
  assert.deepEqual(empty.outputs, []);
});

test("a corrupt file and a locked file are refused honestly, with no output", async () => {
  const corrupt = await redact(
    at(Uint8Array.from([1, 2, 3, 4, 5]), "broken.pdf"),
    [{ page: 1, x: 10, y: 10, width: 10, height: 10 }],
  );
  assert.deepEqual(codesOf(corrupt), ["unreadable_pdf"]);
  assert.deepEqual(corrupt.outputs, []);

  const plain = await linePdf(["locked text"]);
  const locked = await protectPdf(plain, {
    password: "hunter2",
    ownerPassword: "owner",
  });
  const lockedResult = await redact(at(locked.bytes, "locked.pdf"), [
    { page: 1, x: 55, y: 693, width: 100, height: 22 },
  ]);
  assert.deepEqual(codesOf(lockedResult), ["unreadable_pdf"]);
  assert.match(
    lockedResult.error.message,
    /unlock/i,
    "the message says to unlock it first",
  );
  assert.deepEqual(lockedResult.outputs, []);
});

test("the same order twice gives the same bytes and removes every glyph it covers", async () => {
  const measure = await measureOf();
  const line = "Invoice 9911 total 400";
  const file = at(await linePdf([line]));
  const rects = [rectOf(measure, line, "9911")];
  const first = await redact(file, rects);
  const second = await redact(file, rects);
  assert.equal(first.ok, true, first.error?.message);
  assert.deepEqual([...first.outputs[0].bytes], [...second.outputs[0].bytes]);

  const after = (await pageTexts(first.outputs[0].bytes))[0];
  assert.ok(!/9911/.test(after), `the digits are gone: "${after}"`);
  assert.match(after, /Invoice/, `the lead-in survives: "${after}"`);
  assert.match(
    after,
    /total 400/,
    `the rest of the line keeps its characters: "${after}"`,
  );
  assert.match(
    first.warnings.join(" "),
    /rectangle/,
    "the run says what it removed",
  );
});

// pdf.js hands back runs, not glyphs, so "the word is gone" would also be true if the whole
// line had been thrown away. Cutting one letter out of the middle of a word and getting the
// letters on both sides back proves the removal is per character.
test("one glyph in the middle of a word goes and the letters around it stay", async () => {
  const measure = await measureOf();
  const line = "Keep SECRET tail";
  const file = at(await linePdf([line]));
  const word = rectOf(measure, line, "SECRET");
  const letter = "E";
  const offset = line.indexOf("SECRET") + 2;
  const rect = {
    ...word,
    x: BASE_X + measure(line.slice(0, offset)),
    width: measure(letter),
    height: SIZE,
    y: BASE_Y - SIZE * 0.1,
  };

  const result = await redact(file, [rect]);
  assert.equal(result.ok, true, result.error?.message);
  const after = (await pageTexts(result.outputs[0].bytes))[0];
  assert.match(
    after,
    /Keep S/,
    `the letters before the cut survive: "${after}"`,
  );
  assert.match(
    after,
    /RET tail/,
    `the letters after the cut survive: "${after}"`,
  );
  assert.ok(
    !after.includes("SECRET"),
    `the cut letter is not extractable: "${after}"`,
  );
});

// The check reads text back with the same baseline box the remover uses for a glyph. A
// rectangle above that box removes nothing, so it must be refused as empty — not reported
// as text left behind because a reader's looser box happens to reach into it.
test("a rectangle above the drawn text removes nothing and is refused as empty", async () => {
  const measure = await measureOf();
  const line = "Nothing here is covered";
  const file = at(await linePdf([line]));
  const rect = {
    page: 1,
    x: BASE_X,
    y: BASE_Y + SIZE * 0.8,
    width: measure(line),
    height: SIZE * 0.15,
  };

  const result = await redact(file, [rect]);
  assert.deepEqual(codesOf(result), ["nothing_to_redact"]);
  assert.deepEqual(result.outputs, []);
});
