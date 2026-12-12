import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { zipSync, strToU8 } from "fflate";
import convertEngine from "../src/core/engines/convertEngine.ts";
import {
  unzipArchive,
  textOfEntry,
  verifyDocx,
  verifyXlsx,
  ConvertLibError,
} from "../src/core/engines/convertLib.ts";

const PNG_1X1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const capability = (op) => ({
  id: "x",
  engine: "convert",
  op,
  output: "files",
  requiresAi: false,
  params: {},
});

const orderWith = (bytes, name = "input.pdf") => ({
  params: { files: [{ name, bytes }] },
});

const run = (op, bytes, name) =>
  convertEngine.execute({
    capability: capability(op),
    order: orderWith(bytes, name),
  });

const textPdf = async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("Quarterly report", {
    x: 72,
    y: 760,
    size: 18,
    font,
    color: rgb(0, 0, 0),
  });
  page.drawText("Revenue grew in every region this quarter.", {
    x: 72,
    y: 720,
    size: 12,
    font,
  });
  page.drawText("The board approved the plan for next year.", {
    x: 72,
    y: 704,
    size: 12,
    font,
  });
  return new Uint8Array(await doc.save());
};

const tablePdf = async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const rows = [
    ["Region", "Revenue", "Growth"],
    ["North", "1200", "12%"],
    ["South", "980", "9%"],
  ];
  rows.forEach((cells, rowIndex) => {
    cells.forEach((cell, column) => {
      page.drawText(cell, {
        x: 72 + column * 140,
        y: 760 - rowIndex * 20,
        size: 11,
        font,
      });
    });
  });
  return new Uint8Array(await doc.save());
};

const imagePdf = async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText("A page with a picture", { x: 72, y: 760, size: 14, font });
  const png = await doc.embedPng(Buffer.from(PNG_1X1, "base64"));
  page.drawImage(png, { x: 72, y: 600, width: 64, height: 64 });
  page.drawText("Text after the picture", { x: 72, y: 560, size: 12, font });
  return new Uint8Array(await doc.save());
};

test("pdf-to-word turns a clean PDF into a docx that reopens with its text in order", async () => {
  const outcome = await run("pdfToWord", await textPdf());
  assert.equal(outcome.ok, true, outcome.error?.message);
  assert.equal(outcome.verified, true);
  assert.equal(outcome.outputs.length, 1);

  const bytes = outcome.outputs[0];
  verifyDocx(bytes);
  const document = textOfEntry(unzipArchive(bytes), "word/document.xml") ?? "";
  const first = document.indexOf("Quarterly report");
  const second = document.indexOf("Revenue grew in every region this quarter.");
  const third = document.indexOf("The board approved the plan for next year.");
  assert.ok(first > 0, "the title is in the document");
  assert.ok(second > first && third > second, "paragraphs keep their order");
  assert.ok(document.includes("<w:body>") && document.includes("</w:body>"));
});

test("pdf-to-excel turns a table PDF into an xlsx with one cell per table cell", async () => {
  const outcome = await run("pdfToExcel", await tablePdf());
  assert.equal(outcome.ok, true, outcome.error?.message);
  assert.equal(outcome.verified, true);

  const bytes = outcome.outputs[0];
  verifyXlsx(bytes);
  const sheet =
    textOfEntry(unzipArchive(bytes), "xl/worksheets/sheet1.xml") ?? "";
  assert.ok(
    sheet.includes(
      '<c r="A1" t="inlineStr"><is><t xml:space="preserve">Region</t></is></c>',
    ),
  );
  assert.ok(sheet.includes(">North<"), "a text cell lands in the sheet");
  assert.ok(
    sheet.includes('<c r="B2"><v>1200</v></c>'),
    "a plain decimal stays numeric",
  );
  assert.ok(sheet.includes('<row r="3">'), "every row is written");
});

test("pdf-to-word refuses a page with an image and writes nothing", async () => {
  const outcome = await run("pdfToWord", await imagePdf());
  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, "images_present");
  assert.match(outcome.error.message, /page 1/);
  assert.equal(outcome.outputs.length, 0);
});

test("pdf-to-excel refuses a page with an image and writes nothing", async () => {
  const outcome = await run("pdfToExcel", await imagePdf());
  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, "images_present");
  assert.equal(outcome.outputs.length, 0);
});

test("a corrupt PDF is refused with a clear code, not a written file", async () => {
  const outcome = await run(
    "pdfToWord",
    strToU8("%PDF-1.4\nthis is not actually a pdf\n"),
  );
  assert.equal(outcome.ok, false);
  assert.ok(
    ["unreadable_pdf", "invalid_pdf"].includes(outcome.error.code),
    outcome.error.code,
  );
  assert.equal(outcome.outputs.length, 0);
});

test("a file that is not a PDF at all is refused before pdf.js is loaded", async () => {
  const outcome = await run("pdfToWord", strToU8("hello, this is a text file"));
  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, "unreadable_pdf");
});

test("word-to-pdf and excel-to-pdf still answer not_implemented", async () => {
  for (const op of ["wordToPdf", "excelToPdf"]) {
    const outcome = await run(op, await textPdf());
    assert.equal(outcome.ok, false, op);
    assert.equal(outcome.error.code, "not_implemented", op);
  }
});

test("the archive guard refuses parent traversal and backslash paths", () => {
  for (const name of [
    "../evil.txt",
    "word/../../evil",
    "C:/windows/file",
    "word\\document.xml",
    "/etc/passwd",
  ]) {
    const archive = zipSync({ [name]: strToU8("x") });
    assert.throws(
      () => unzipArchive(archive),
      (cause) =>
        cause instanceof ConvertLibError &&
        cause.code === "unsafe_archive_entry",
      name,
    );
  }
});

test("the archive guard refuses an entry count past the budget", () => {
  const files = {};
  for (let index = 0; index < 513; index += 1)
    files[`part-${index}.xml`] = strToU8("x");
  assert.throws(
    () => unzipArchive(zipSync(files)),
    (cause) =>
      cause instanceof ConvertLibError && cause.code === "archive_too_large",
  );
});

test("the archive guard refuses an archive that expands past the budget", () => {
  const big = new Uint8Array(65 * 1024 * 1024);
  big.fill(65);
  assert.throws(
    () => unzipArchive(zipSync({ "big.bin": big })),
    (cause) =>
      cause instanceof ConvertLibError && cause.code === "archive_too_large",
  );
});
