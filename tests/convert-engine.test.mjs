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

// The Office directions read real archives, so the tests build real (small) ones:
// a docx is paragraphs of runs, an xlsx is a workbook with one sheet of cells.
const docxBytes = (blocks) => {
  const paragraphs = blocks
    .map(({ runs = [], drawing }) => {
      const body = drawing
        ? "<w:r><w:drawing><wp:inline/></w:drawing></w:r>"
        : runs.map((text) => `<w:r><w:t>${text}</w:t></w:r>`).join("");
      return `<w:p>${body}</w:p>`;
    })
    .join("");
  return zipSync({
    "[Content_Types].xml": strToU8("<Types/>"),
    "word/document.xml": strToU8(
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}</w:body></w:document>`,
    ),
  });
};

const xlsxBytes = (rows, { mergeCells } = {}) => {
  const rowXml = rows
    .map((cells, rowIndex) => {
      const cellsXml = cells
        .map((value, columnIndex) => {
          const ref = `${String.fromCharCode(65 + columnIndex)}${rowIndex + 1}`;
          return typeof value === "number"
            ? `<c r="${ref}"><v>${value}</v></c>`
            : `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;
        })
        .join("");
      return `<row r="${rowIndex + 1}">${cellsXml}</row>`;
    })
    .join("");
  const merged = mergeCells
    ? `<mergeCells count="1"><mergeCell ref="${mergeCells}"/></mergeCells>`
    : "";
  return zipSync({
    "[Content_Types].xml": strToU8("<Types/>"),
    "xl/workbook.xml": strToU8(
      '<workbook><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      `<worksheet><sheetData>${rowXml}</sheetData>${merged}</worksheet>`,
    ),
  });
};

const pdfjsLegacy = ["pdfjs-dist", "legacy", "build", "pdf.mjs"].join("/");
const pdfTextOf = async (bytes) => {
  const pdfjs = await import(pdfjsLegacy);
  const doc = await pdfjs.getDocument({
    data: bytes.slice(),
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
  }).promise;
  let text = "";
  for (let index = 1; index <= doc.numPages; index += 1) {
    const page = await doc.getPage(index);
    const content = await page.getTextContent();
    text += `${content.items.map((item) => item.str ?? "").join(" ")}\n`;
  }
  await doc.destroy();
  return text;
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

test("all four convert ops are wired, none answer not_implemented", async () => {
  const docx = await run(
    "wordToPdf",
    docxBytes([{ runs: ["hello from Word"] }]),
  );
  assert.equal(docx.ok, true);
  const xlsx = await run("excelToPdf", xlsxBytes([["Only cell"]]));
  assert.equal(xlsx.ok, true);
  for (const outcome of [docx, xlsx]) {
    assert.notEqual(outcome.error?.code, "not_implemented");
  }
});

test("word-to-pdf keeps paragraph text in order and the PDF reopens", async () => {
  const outcome = await run(
    "wordToPdf",
    docxBytes([
      { runs: ["First paragraph of the report."] },
      { runs: ["Second paragraph follows it."] },
    ]),
  );
  assert.equal(outcome.ok, true, outcome.error?.message);
  assert.equal(outcome.verified, true);
  const [pdf] = outcome.outputs;
  assert.equal(new TextDecoder().decode(pdf.slice(0, 5)), "%PDF-");
  const text = (await pdfTextOf(pdf)).replace(/\s+/g, " ");
  const first = text.indexOf("First paragraph of the report.");
  const second = text.indexOf("Second paragraph follows it.");
  assert.ok(first >= 0, text);
  assert.ok(second > first, text);
});

test("excel-to-pdf keeps numbers and text apart and the PDF reopens", async () => {
  const outcome = await run(
    "excelToPdf",
    xlsxBytes([
      ["Region", "Total", "Code"],
      ["North", 1200, "007"],
    ]),
  );
  assert.equal(outcome.ok, true, outcome.error?.message);
  const text = await pdfTextOf(outcome.outputs[0]);
  assert.match(text, /Region/);
  assert.match(text, /1200/);
  assert.match(text, /007/);
});

test("a Word file with a picture is refused by paragraph and nothing is written", async () => {
  const outcome = await run(
    "wordToPdf",
    docxBytes([
      { runs: ["Text before the picture."] },
      { runs: [], drawing: true },
    ]),
  );
  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, "images_present");
  assert.match(outcome.error.message, /paragraph 2/);
  assert.equal(outcome.outputs.length, 0);
});

test("a workbook with merged cells is refused by sheet and nothing is written", async () => {
  const outcome = await run(
    "excelToPdf",
    xlsxBytes([["Merged", "Range"]], { mergeCells: "A1:B1" }),
  );
  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, "merged_cells");
  assert.match(outcome.error.message, /Sheet1/);
  assert.equal(outcome.outputs.length, 0);
});

test("a Word file without word/document.xml is refused as invalid_docx", async () => {
  const bytes = zipSync({ "[Content_Types].xml": strToU8("<Types/>") });
  const outcome = await run("wordToPdf", bytes);
  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, "invalid_docx");
  assert.equal(outcome.outputs.length, 0);
});

test("a corrupt Office file is refused with a clear code, not a written PDF", async () => {
  const garbage = strToU8("this is not a zip archive at all");
  for (const [op, code] of [
    ["wordToPdf", "invalid_archive"],
    ["excelToPdf", "invalid_archive"],
  ]) {
    const outcome = await run(op, garbage.slice());
    assert.equal(outcome.ok, false, op);
    assert.equal(outcome.error.code, code, op);
    assert.equal(outcome.outputs.length, 0, op);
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
