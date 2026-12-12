// The single library boundary for the convert engine. Every import that reads or
// writes an archive or a document format goes here and nowhere else, the same rule
// pdfCrypto.ts applies to @cantoo/pdf-lib. The engine decides what a document says;
// this file decides how bytes become an archive and back, and refuses bytes that
// are unsafe to open.

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

export type ConvertInput = { name?: string; bytes: Uint8Array };

export type ConvertError = { code: string; message: string };

export const convertFailed = (
  code: string,
  message: string,
): { ok: false; verified: false; outputs: never[]; error: ConvertError } => ({
  ok: false,
  verified: false,
  outputs: [],
  error: { code, message },
});

export const CONVERT_OPS = [
  "pdfToWord",
  "wordToPdf",
  "pdfToExcel",
  "excelToPdf",
] as const;

export type ConvertOp = (typeof CONVERT_OPS)[number];

export const isConvertOp = (op: string | null | undefined): op is ConvertOp =>
  !!op && (CONVERT_OPS as readonly string[]).includes(op);

// A PDF that is one submission, not a bulk job: 25 MB in, 64 MB of archive out.
// The same numbers guard both directions, so a file accepted for one op is the
// same file the other op would accept.
export const MAX_INPUT_BYTES = 25 * 1024 * 1024;
export const MAX_ARCHIVE_ENTRIES = 512;
export const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;

export class ConvertLibError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ConvertLibError";
    this.code = code;
  }
}

const isUnsafeEntryName = (name: string): boolean => {
  if (!name || name.includes("\0")) return true;
  if (name.startsWith("/") || name.startsWith("\\")) return true;
  if (/^[A-Za-z]:/.test(name)) return true;
  if (name.includes("\\")) return true;
  return name.split("/").some((segment) => segment === "..");
};

// Rejects the archive shapes a document library must never unpack: absolute paths,
// parent traversal, backslash separators, too many entries, and a total that would
// expand past the budget (the zip-bomb shape). fflate's filter sees each entry's
// original (uncompressed) size before it inflates it, so the budget is enforced
// before the memory is spent, not after.
export const unzipArchive = (bytes: Uint8Array): Record<string, Uint8Array> => {
  if (bytes.byteLength === 0) {
    throw new ConvertLibError("empty_archive", "the archive is empty");
  }
  let entries = 0;
  let total = 0;
  let archive: Record<string, Uint8Array>;
  try {
    archive = unzipSync(bytes, {
      filter: (file) => {
        entries += 1;
        if (entries > MAX_ARCHIVE_ENTRIES) {
          throw new ConvertLibError(
            "archive_too_large",
            `the archive has more than ${MAX_ARCHIVE_ENTRIES} entries`,
          );
        }
        if (isUnsafeEntryName(file.name)) {
          throw new ConvertLibError(
            "unsafe_archive_entry",
            `the archive contains an unsafe path: ${file.name.slice(0, 80)}`,
          );
        }
        total += file.originalSize;
        if (total > MAX_ARCHIVE_BYTES) {
          throw new ConvertLibError(
            "archive_too_large",
            `the archive expands past ${Math.round(MAX_ARCHIVE_BYTES / (1024 * 1024))} MB`,
          );
        }
        return true;
      },
    });
  } catch (cause) {
    if (cause instanceof ConvertLibError) throw cause;
    throw new ConvertLibError(
      "invalid_archive",
      cause instanceof Error ? cause.message : "the archive could not be read",
    );
  }
  return archive;
};

export const zipArchive = (files: Record<string, Uint8Array>): Uint8Array =>
  zipSync(files, { level: 6 });

export const textOfEntry = (
  archive: Record<string, Uint8Array>,
  path: string,
): string | null => {
  const entry = archive[path];
  return entry ? strFromU8(entry) : null;
};

export const assertPdfBytes = (bytes: Uint8Array): void => {
  if (bytes.byteLength < 8) {
    throw new ConvertLibError(
      "unreadable_pdf",
      "the file is too small to be a PDF",
    );
  }
  if (bytes.byteLength > MAX_INPUT_BYTES) {
    throw new ConvertLibError(
      "file_too_large",
      `the file is larger than ${Math.round(MAX_INPUT_BYTES / (1024 * 1024))} MB`,
    );
  }
  const head = strFromU8(
    bytes.subarray(0, Math.min(bytes.byteLength, 1024)),
    true,
  );
  if (!head.includes("%PDF-")) {
    throw new ConvertLibError(
      "unreadable_pdf",
      "the file does not start with %PDF-",
    );
  }
};

const XML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

// Control characters are illegal in XML 1.0 even escaped; a text layer can carry
// them, so they are dropped rather than written into a document that will not open.
export const xmlText = (value: string): string =>
  value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/[&<>"']/g, (char) => XML_ESCAPES[char] ?? char);

export type Run = { text: string; bold?: boolean; italic?: boolean };

export type Paragraph = {
  runs: Run[];
  heading?: boolean;
  pageBreakBefore?: boolean;
};

const DOCX_CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;

const DOCX_ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

const runXml = (run: Run): string => {
  const props =
    run.bold || run.italic
      ? `<w:rPr>${run.bold ? "<w:b/>" : ""}${run.italic ? "<w:i/>" : ""}</w:rPr>`
      : "";
  return `<w:r>${props}<w:t xml:space="preserve">${xmlText(run.text)}</w:t></w:r>`;
};

const paragraphXml = (paragraph: Paragraph): string => {
  const props: string[] = [];
  if (paragraph.heading) props.push('<w:pStyle w:val="Heading1"/>');
  if (paragraph.pageBreakBefore) props.push("<w:pageBreakBefore/>");
  const pPr = props.length > 0 ? `<w:pPr>${props.join("")}</w:pPr>` : "";
  const runs = paragraph.runs.map(runXml).join("");
  return `<w:p>${pPr}${runs}</w:p>`;
};

// A Word document we can stand behind: one body, one paragraph per line the PDF
// showed, bold/italic only where the PDF's font name said so. The archive is the
// only thing this function knows about; what goes in it is the engine's call.
export const buildDocx = (paragraphs: Paragraph[]): Uint8Array => {
  const body = paragraphs.map(paragraphXml).join("");
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>`;
  return zipArchive({
    "[Content_Types].xml": strToU8(DOCX_CONTENT_TYPES),
    "_rels/.rels": strToU8(DOCX_ROOT_RELS),
    "word/document.xml": strToU8(document),
  });
};

const XLSX_CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;

const XLSX_ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

const XLSX_WORKBOOK = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`;

const XLSX_WORKBOOK_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

const XLSX_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>`;

const columnName = (index: number): string => {
  let name = "";
  let rest = index;
  do {
    name = String.fromCharCode(65 + (rest % 26)) + name;
    rest = Math.floor(rest / 26) - 1;
  } while (rest >= 0);
  return name;
};

// A number stays a number only when the text layer wrote a plain decimal; anything
// else (leading zeros, currency, thousands separators) stays text, because guessing
// would change what the cell says.
const NUMERIC = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

const cellXml = (value: string, row: number, column: number): string => {
  const ref = `${columnName(column)}${row}`;
  if (NUMERIC.test(value)) return `<c r="${ref}"><v>${value}</v></c>`;
  if (value === "") return `<c r="${ref}"/>`;
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlText(value)}</t></is></c>`;
};

// One sheet, one cell per reconstructed table cell. Every cell is written as text or
// as a plain decimal and nothing else: no formulas, no merged ranges, no styling,
// because the PDF never carried them.
export const buildXlsx = (rows: string[][]): Uint8Array => {
  const sheetRows = rows
    .map((cells, rowIndex) => {
      const row = rowIndex + 1;
      return `<row r="${row}">${cells.map((value, column) => cellXml(value, row, column)).join("")}</row>`;
    })
    .join("");
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`;
  return zipArchive({
    "[Content_Types].xml": strToU8(XLSX_CONTENT_TYPES),
    "_rels/.rels": strToU8(XLSX_ROOT_RELS),
    "xl/workbook.xml": strToU8(XLSX_WORKBOOK),
    "xl/_rels/workbook.xml.rels": strToU8(XLSX_WORKBOOK_RELS),
    "xl/styles.xml": strToU8(XLSX_STYLES),
    "xl/worksheets/sheet1.xml": strToU8(sheet),
  });
};

// The output is only reported as written after it is reopened and its mandatory
// parts are found: a zip that saved but cannot be read back is a broken file.
export const verifyDocx = (bytes: Uint8Array): void => {
  const archive = unzipArchive(bytes);
  for (const part of [
    "[Content_Types].xml",
    "_rels/.rels",
    "word/document.xml",
  ]) {
    if (!archive[part]) {
      throw new ConvertLibError(
        "output_invalid",
        `the docx is missing ${part}`,
      );
    }
  }
  const document = textOfEntry(archive, "word/document.xml") ?? "";
  if (!document.includes("<w:body>")) {
    throw new ConvertLibError("output_invalid", "the docx body is missing");
  }
};

export const verifyXlsx = (bytes: Uint8Array): void => {
  const archive = unzipArchive(bytes);
  for (const part of [
    "[Content_Types].xml",
    "_rels/.rels",
    "xl/workbook.xml",
    "xl/worksheets/sheet1.xml",
  ]) {
    if (!archive[part]) {
      throw new ConvertLibError(
        "output_invalid",
        `the xlsx is missing ${part}`,
      );
    }
  }
  const sheet = textOfEntry(archive, "xl/worksheets/sheet1.xml") ?? "";
  if (!sheet.includes("<sheetData>")) {
    throw new ConvertLibError(
      "output_invalid",
      "the xlsx sheet data is missing",
    );
  }
};

// ---------------------------------------------------------------------------
// The into-PDF direction: reading Office files. The readers are deliberately
// narrow — they understand the parts a text conversion can honestly carry and
// refuse the rest by name, with the paragraph or sheet that holds it. An Office
// file is a zip; the archive guard above runs before a single part is parsed.

export type DocxRun = { text: string; bold?: boolean; italic?: boolean };
export type DocxBlock = { runs: DocxRun[]; pageBreakBefore?: boolean };

const decodeXml = (value: string): string =>
  value
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number(code)),
    )
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code: string) =>
      String.fromCodePoint(parseInt(code, 16)),
    )
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

const XML_TEXT = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
const RUN_BLOCK = /<w:r(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g;
const PARAGRAPH_BLOCK = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
const BOLD_ON = /<w:b(?:\s+w:val="(?:1|true|on)")?\s*\/>/;
const BOLD_OFF = /<w:b\s+w:val="(?:0|false|off)"\s*\/>/;
const ITALIC_ON = /<w:i(?:\s+w:val="(?:1|true|on)")?\s*\/>/;
const ITALIC_OFF = /<w:i\s+w:val="(?:0|false|off)"\s*\/>/;

const runsOf = (paragraphXml: string): DocxRun[] => {
  const runs: DocxRun[] = [];
  for (const runMatch of paragraphXml.matchAll(RUN_BLOCK)) {
    const body = runMatch[1] ?? "";
    const parts: string[] = [];
    for (const textMatch of body.matchAll(XML_TEXT))
      parts.push(decodeXml(textMatch[1] ?? ""));
    if (parts.length === 0) continue;
    runs.push({
      text: parts.join(""),
      bold: BOLD_ON.test(body) && !BOLD_OFF.test(body),
      italic: ITALIC_ON.test(body) && !ITALIC_OFF.test(body),
    });
  }
  return runs;
};

// What a Word document can hold that a text-only PDF cannot: pictures, tables and
// embedded objects. Each is refused with the paragraph it sits in, so the user can
// go and look at that paragraph instead of guessing.
const docxRefusal = (
  body: string,
  paragraph: number,
): ConvertLibError | null => {
  if (/<w:drawing\b|<w:pict\b/.test(body)) {
    return new ConvertLibError(
      "images_present",
      `paragraph ${paragraph} carries a picture, which this conversion cannot put into a PDF. Nothing was written.`,
    );
  }
  if (/<w:tbl\b/.test(body)) {
    return new ConvertLibError(
      "table_present",
      `paragraph ${paragraph} holds a table, and tables are not carried across in this step. Nothing was written.`,
    );
  }
  if (/<w:object\b|<w:altChunk\b/.test(body)) {
    return new ConvertLibError(
      "unsupported_object",
      `paragraph ${paragraph} holds an embedded object, which this conversion cannot render. Nothing was written.`,
    );
  }
  return null;
};

export const readDocx = (bytes: Uint8Array): DocxBlock[] => {
  if (bytes.byteLength === 0) {
    throw new ConvertLibError("invalid_docx", "the file is empty");
  }
  const archive = unzipArchive(bytes);
  const document = textOfEntry(archive, "word/document.xml");
  if (document === null) {
    throw new ConvertLibError(
      "invalid_docx",
      "the file has no word/document.xml, so it is not a Word document this conversion can read",
    );
  }
  const blocks: DocxBlock[] = [];
  let paragraphNumber = 0;
  let pendingPageBreak = false;
  for (const match of document.matchAll(PARAGRAPH_BLOCK)) {
    paragraphNumber += 1;
    const body = match[1] ?? "";
    const refusal = docxRefusal(body, paragraphNumber);
    if (refusal) throw refusal;
    const forcedBreak = /<w:pageBreakBefore\b/.test(body);
    const runs = runsOf(body);
    const pieces = /<w:br\s+w:type="page"\s*\/>/.test(body);
    if (runs.length > 0) {
      blocks.push({
        runs,
        pageBreakBefore: forcedBreak || pendingPageBreak,
      });
      pendingPageBreak = false;
    }
    if (pieces) pendingPageBreak = true;
  }
  if (blocks.length === 0) {
    throw new ConvertLibError(
      "no_text_layer",
      "the Word document holds no text this conversion can read; nothing was written",
    );
  }
  return blocks;
};

export type XlsxCell = { text: string; kind: "text" | "number" };
export type XlsxSheet = { name: string; rows: XlsxCell[][] };

const CELL = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

const columnIndex = (ref: string | null): number => {
  const letters = (ref ?? "").match(/^[A-Z]+/)?.[0] ?? "";
  let index = 0;
  for (const letter of letters)
    index = index * 26 + (letter.charCodeAt(0) - 64);
  return letters ? index - 1 : -1;
};

// Cells are placed by their own reference, not by the order they arrive in: a row
// with a gap (A, C) keeps that gap as an empty cell instead of shifting C left.
const cellsOfRow = (rowXml: string, shared: string[]): XlsxCell[] => {
  const cells: XlsxCell[] = [];
  let next = 0;
  for (const match of rowXml.matchAll(CELL)) {
    const attrs = match[1] ?? "";
    const body = match[2] ?? "";
    const declared = columnIndex(ATTR(attrs, "r"));
    const column = declared >= 0 ? declared : next;
    while (cells.length < column) cells.push({ text: "", kind: "text" });
    cells.push(cellOf(attrs, body, shared));
    next = column + 1;
  }
  return cells;
};

const cellOf = (attrs: string, body: string, shared: string[]): XlsxCell => {
  const type = ATTR(attrs, "t");
  const inline = body.match(/<is>([\s\S]*?)<\/is>/);
  if (inline) {
    const text = [
      ...(inline[1] ?? "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g),
    ]
      .map((match) => decodeXml(match[1] ?? ""))
      .join("");
    return { text, kind: "text" };
  }
  const raw = body.match(/<v>([\s\S]*?)<\/v>/);
  const value = decodeXml(raw ? (raw[1] ?? "") : "");
  if (type === "s") return { text: shared[Number(value)] ?? "", kind: "text" };
  if (type === "str" || type === "b" || type === "e" || type === "d")
    return { text: value, kind: "text" };
  return { text: value, kind: "number" };
};
const ATTR = (attrs: string, name: string): string | null => {
  const match = attrs.match(new RegExp(`${name}="([^"]*)"`));
  return match ? decodeXml(match[1] ?? "") : null;
};

const sharedStringsOf = (archive: Record<string, Uint8Array>): string[] => {
  const xml = textOfEntry(archive, "xl/sharedStrings.xml");
  if (!xml) return [];
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((match) =>
    [...(match[1] ?? "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
      .map((text) => decodeXml(text[1] ?? ""))
      .join(""),
  );
};

const sheetPathsOf = (
  archive: Record<string, Uint8Array>,
): { name: string; path: string }[] => {
  const workbook = textOfEntry(archive, "xl/workbook.xml");
  if (!workbook) {
    throw new ConvertLibError(
      "invalid_xlsx",
      "the file has no xl/workbook.xml, so it is not a workbook this conversion can read",
    );
  }
  const rels = textOfEntry(archive, "xl/_rels/workbook.xml.rels") ?? "";
  const targets = new Map<string, string>();
  for (const match of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = ATTR(match[1] ?? "", "Id");
    const target = ATTR(match[1] ?? "", "Target");
    if (id && target)
      targets.set(id, target.replace(/^\/?xl\//, "").replace(/^\.\//, ""));
  }
  const sheets: { name: string; path: string }[] = [];
  for (const match of workbook.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const attrs = match[1] ?? "";
    const name = ATTR(attrs, "name") ?? `Sheet${sheets.length + 1}`;
    const id = ATTR(attrs, "r:id");
    const target = id ? targets.get(id) : undefined;
    if (target) sheets.push({ name, path: `xl/${target}` });
  }
  if (sheets.length === 0) {
    throw new ConvertLibError(
      "invalid_xlsx",
      "the workbook lists no readable sheets",
    );
  }
  return sheets;
};

// A workbook is refused rather than flattened when it holds something a
// text-to-PDF page cannot honestly show: a merged range, a picture, or a formula
// whose value would have to be recomputed to be true.
const xlsxRefusal = (
  sheetXml: string,
  sheet: string,
): ConvertLibError | null => {
  if (/<mergeCells\b/.test(sheetXml)) {
    return new ConvertLibError(
      "merged_cells",
      `sheet "${sheet}" has merged cells, which this conversion cannot lay out honestly. Nothing was written.`,
    );
  }
  if (/<drawing\b|<picture\b/.test(sheetXml)) {
    return new ConvertLibError(
      "images_present",
      `sheet "${sheet}" carries a picture, which a PDF made of table cells cannot hold. Nothing was written.`,
    );
  }
  if (/<f(?:\s[^>]*)?>/.test(sheetXml)) {
    return new ConvertLibError(
      "formula_present",
      `sheet "${sheet}" holds formulas, and this conversion will not recompute them. Paste the values and try again.`,
    );
  }
  return null;
};

export const readXlsx = (bytes: Uint8Array): XlsxSheet[] => {
  if (bytes.byteLength === 0) {
    throw new ConvertLibError("invalid_xlsx", "the file is empty");
  }
  const archive = unzipArchive(bytes);
  const shared = sharedStringsOf(archive);
  const sheets: XlsxSheet[] = [];
  for (const sheet of sheetPathsOf(archive)) {
    const xml = textOfEntry(archive, sheet.path);
    if (xml === null) continue;
    const refusal = xlsxRefusal(xml, sheet.name);
    if (refusal) throw refusal;
    const rows: XlsxCell[][] = [];
    for (const rowMatch of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      rows.push(cellsOfRow(rowMatch[1] ?? "", shared));
    }
    if (rows.length > 0) sheets.push({ name: sheet.name, rows });
  }
  if (sheets.length === 0) {
    throw new ConvertLibError(
      "no_text_layer",
      "the workbook holds no cells this conversion can read; nothing was written",
    );
  }
  return sheets;
};
