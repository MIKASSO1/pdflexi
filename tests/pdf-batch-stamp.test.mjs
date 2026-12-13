import test from "node:test";
import assert from "node:assert/strict";
import {
  PDFArray,
  PDFDocument,
  StandardFonts,
  decodePDFRawStream,
} from "pdf-lib";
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
    capability: menu.get("batch-stamp"),
    order: {
      capabilityId: "batch-stamp",
      params,
      provenance: "direct batch-stamp test",
    },
  });

const STYLE = {
  position: "top-left",
  size: 24,
  opacity: 1,
  color: "#000000",
  rotation: 0,
};

const makePdf = async (sizes) => {
  const doc = await PDFDocument.create();
  for (const [width, height] of sizes) doc.addPage([width, height]);
  return new Uint8Array(await doc.save());
};

const file = async (name, sizes) => ({ name, bytes: await makePdf(sizes) });

const decode = (doc, page) => {
  const contents = page.node.Contents();
  const entries =
    contents instanceof PDFArray ? contents.asArray() : [contents];
  return entries
    .map((entry) => {
      const stream = doc.context.lookup(entry);
      return new TextDecoder("latin1").decode(
        decodePDFRawStream(stream).decode(),
      );
    })
    .join("\n");
};

const decodedPages = async (bytes) => {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => decode(doc, page));
};

const tokenOf = async (text) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  return font.encodeText(text).toString();
};

const widthOf = async (text, size) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  return font.widthOfTextAtSize(text, size);
};

test("batch-stamp resolves to the pdf engine and takes one to ten files", () => {
  const capability = menu.get("batch-stamp");
  assert.ok(capability, "batch-stamp is in the menu");
  assert.equal(resolveEngine(capability)?.id, "pdf");
  assert.equal(pdfEngine.supports(capability), true);
  assert.deepEqual(capability.params.files, {
    type: "files",
    min: 1,
    max: 10,
    required: true,
  });
  assert.equal(capability.params.text.required, true);
  for (const key of ["position", "size", "opacity", "color", "rotation"]) {
    assert.equal(capability.params[key].required, true, `${key} is explicit`);
  }
});

test("every page of every file gets the stamp, and the outputs are named after the inputs", async () => {
  const a = await file("quote.pdf", [
    [200, 300],
    [300, 200],
  ]);
  const b = await file("contract.pdf", [[400, 400]]);
  const result = await runEngine({ files: [a, b], text: "PAID", ...STYLE });

  assert.equal(result.ok, true);
  assert.equal(result.verified, true);
  assert.deepEqual(
    result.outputs.map((output) => output.name),
    ["quote-stamped.pdf", "contract-stamped.pdf"],
    "names follow the inputs, in input order",
  );

  const token = await tokenOf("PAID");
  const pages = await decodedPages(result.outputs[0].bytes);
  assert.equal(pages.length, 2, "no page was added or dropped");
  for (const page of pages)
    assert.ok(page.includes(token), "the stamp is on this page");
  assert.equal((await decodedPages(result.outputs[1].bytes)).length, 1);
  assert.ok((await decodedPages(result.outputs[1].bytes))[0].includes(token));
  assert.ok(
    result.warnings.some((warning) => warning.includes("2 documents stamped")),
    "the run says how many documents it stamped",
  );
});

test("the input bytes are never changed and the output is a new file", async () => {
  const input = await file("sheet.pdf", [[200, 200]]);
  const snapshot = input.bytes.slice();
  const result = await runEngine({ files: [input], text: "DRAFT", ...STYLE });

  assert.equal(result.ok, true);
  assert.deepEqual(
    input.bytes,
    snapshot,
    "the caller's buffer is byte-for-byte the same",
  );
  assert.notDeepEqual(
    result.outputs[0].bytes,
    snapshot,
    "the output is a different file",
  );
  assert.equal(result.outputs[0].name, "sheet-stamped.pdf");
});

test("the stamp is added beside the original text, which stays selectable", async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("ORIGINAL", { x: 20, y: 40, size: 12, font });
  const input = { name: "letter.pdf", bytes: new Uint8Array(await doc.save()) };

  const result = await runEngine({ files: [input], text: "PAID", ...STYLE });
  assert.equal(result.ok, true);
  const [contents] = await decodedPages(result.outputs[0].bytes);
  assert.ok(
    contents.includes((await tokenOf("ORIGINAL")).toString()),
    "the original text is still there",
  );
  assert.ok(contents.includes(await tokenOf("PAID")), "the stamp was added");
});

test("position, size, colour and rotation are applied as given, not chosen", async () => {
  const input = await file("page.pdf", [[200, 300]]);
  const width = await widthOf("PAID", 24);

  const topLeft = await runEngine({
    files: [input],
    text: "PAID",
    position: "top-left",
    size: 24,
    opacity: 1,
    color: "#C0392B",
    rotation: 0,
  });
  const [plain] = await decodedPages(topLeft.outputs[0].bytes);
  const matrix = plain.match(
    /^([\d.]+) ([\d.]+) (-?[\d.]+) ([\d.]+) (-?[\d.]+) (-?[\d.]+) Tm$/m,
  );
  assert.ok(matrix, "the text matrix is in the page");
  assert.equal(Number(matrix[5]), 24, "left at the 24-point margin");
  assert.equal(Number(matrix[6]), 300 - 24 - 24, "top at the 24-point margin");
  const colour = plain.match(/^([\d.]+) ([\d.]+) ([\d.]+) rg$/m);
  assert.ok(colour, "the colour is set in the page");
  assert.ok(Math.abs(Number(colour[1]) - 192 / 255) < 1e-6);
  assert.ok(Math.abs(Number(colour[2]) - 57 / 255) < 1e-6);
  assert.ok(Math.abs(Number(colour[3]) - 43 / 255) < 1e-6);

  const turned = await runEngine({
    files: [input],
    text: "PAID",
    position: "bottom-right",
    size: 24,
    opacity: 1,
    color: "#000000",
    rotation: 90,
  });
  const [rotated] = await decodedPages(turned.outputs[0].bytes);
  const turnedMatrix = rotated.match(
    /^(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) Tm$/m,
  );
  assert.ok(turnedMatrix, "the rotated text matrix is in the page");
  assert.ok(Math.abs(Number(turnedMatrix[1])) < 1e-9, "cos(90) is 0");
  assert.ok(Math.abs(Number(turnedMatrix[2]) - 1) < 1e-9, "sin(90) is 1");
  assert.equal(
    Number(turnedMatrix[5]),
    200 - 24,
    "the turned box keeps the right margin",
  );
  assert.equal(
    Number(turnedMatrix[6]),
    24,
    "the turned box keeps the bottom margin",
  );
  assert.ok(width > 0, "the text has a width");
});

test("the same order gives the same bytes, and a different style gives different bytes", async () => {
  const input = await file("same.pdf", [
    [200, 200],
    [200, 200],
  ]);
  const params = { files: [input], text: "PAID", ...STYLE };
  const first = await runEngine(params);
  const second = await runEngine(params);
  assert.deepEqual(
    first.outputs[0].bytes,
    second.outputs[0].bytes,
    "deterministic",
  );

  const other = await runEngine({ ...params, opacity: 0.4, rotation: 180 });
  assert.notDeepEqual(
    first.outputs[0].bytes,
    other.outputs[0].bytes,
    "the style is in the output",
  );
});

test("two inputs with the same name are numbered instead of overwriting", async () => {
  const a = await file("invoice.pdf", [[200, 200]]);
  const b = await file("invoice.pdf", [[200, 200]]);
  const result = await runEngine({ files: [a, b], text: "PAID", ...STYLE });
  assert.equal(result.ok, true);
  assert.deepEqual(
    result.outputs.map((output) => output.name),
    ["invoice-stamped.pdf", "invoice-2-stamped.pdf"],
  );
});

test("nothing is written when no file, too many files, or no usable text is given", async () => {
  const empty = await runEngine({ files: [], text: "PAID", ...STYLE });
  assert.equal(empty.ok, false);
  assert.equal(empty.error.code, "invalid_files");

  const many = Array.from({ length: 11 }, (_, index) => ({
    name: `doc-${index + 1}.pdf`,
    bytes: new Uint8Array([1]),
  }));
  const eleven = await runEngine({ files: many, text: "PAID", ...STYLE });
  assert.equal(eleven.ok, false);
  assert.equal(eleven.error.code, "invalid_files");

  const input = await file("blank.pdf", [[200, 200]]);
  for (const text of ["", "   "]) {
    const result = await runEngine({ files: [input], text, ...STYLE });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "invalid_text");
    assert.deepEqual(result.outputs, [], "no output at all");
  }
});

test("every style value is checked, and a bad one refuses the whole batch", async () => {
  const input = await file("style.pdf", [[200, 200]]);
  const cases = [
    [{ position: "middle" }, "invalid_position"],
    [{ size: 3 }, "invalid_size"],
    [{ size: 24.5 }, "invalid_size"],
    [{ opacity: 0 }, "invalid_opacity"],
    [{ opacity: 1.5 }, "invalid_opacity"],
    [{ color: "red" }, "invalid_color"],
    [{ color: "#FFF" }, "invalid_color"],
    [{ rotation: 45 }, "invalid_rotation"],
  ];
  for (const [override, code] of cases) {
    const result = await runEngine({
      files: [input],
      text: "PAID",
      ...STYLE,
      ...override,
    });
    assert.equal(result.ok, false, `${JSON.stringify(override)} is refused`);
    assert.equal(
      result.error.code,
      code,
      `${JSON.stringify(override)} says ${code}`,
    );
    assert.deepEqual(result.outputs, []);
  }
});

test("a corrupt or protected file refuses the run, and no half-written batch comes back", async () => {
  const good = await file("good.pdf", [[200, 200]]);
  const corrupt = {
    name: "broken.pdf",
    bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]),
  };
  const mixed = await runEngine({
    files: [good, corrupt],
    text: "PAID",
    ...STYLE,
  });
  assert.equal(mixed.ok, false);
  assert.equal(mixed.error.code, "unreadable_pdf");
  assert.deepEqual(
    mixed.outputs,
    [],
    "the good file is not handed back on its own",
  );

  const sealed = await protectPdf(good.bytes, {
    password: "open sesame",
    ownerPassword: "owner secret",
  });
  const locked = await runEngine({
    files: [{ name: "locked.pdf", bytes: sealed.bytes }],
    text: "PAID",
    ...STYLE,
  });
  assert.equal(locked.ok, false);
  assert.equal(locked.error.code, "unreadable_pdf");
  assert.match(
    locked.error.message,
    /unlock/i,
    "the message says to unlock first",
  );
});

test("a page too small for the requested stamp is refused, not shrunk", async () => {
  const tiny = await file("tiny.pdf", [[60, 60]]);
  const result = await runEngine({ files: [tiny], text: "PAID", ...STYLE });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "stamp_too_wide");
  assert.deepEqual(result.outputs, []);
});

test("text the built-in font cannot draw is refused instead of written wrong", async () => {
  const input = await file("arabic.pdf", [[400, 400]]);
  const result = await runEngine({ files: [input], text: "مدفوع", ...STYLE });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "unencodable_text");
  assert.deepEqual(result.outputs, []);
});
