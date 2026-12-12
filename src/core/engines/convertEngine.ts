import type {
  Capability,
  Engine,
  EngineResult,
  Order,
} from "../capabilities/contract.mjs";
import {
  assertPdfBytes,
  buildDocx,
  buildXlsx,
  ConvertLibError,
  convertFailed,
  isConvertOp,
  readDocx,
  readXlsx,
  verifyDocx,
  verifyXlsx,
} from "./convertLib.ts";
import type { DocxBlock, Paragraph, Run, XlsxSheet } from "./convertLib.ts";

// The convert engine owns the four document-format operations the contract binds to
// engine "convert". Step 2 implements the PDF-out direction only: pdf-to-word and
// pdf-to-excel. word-to-pdf and excel-to-pdf stay refused, on purpose, until their
// own step. Every format read or write goes through convertLib.ts.
//
// The rule both implemented ops follow: say what the PDF actually holds, and refuse
// the file rather than produce a document that quietly lost half of it.

type Glyph = {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  bold: boolean;
  italic: boolean;
};
type Line = { glyphs: Glyph[]; x: number; right: number; y: number; h: number };

const OP_WORD = "pdfToWord";
const OP_EXCEL = "pdfToExcel";
const LINE_TOLERANCE = 0.55;
const PARAGRAPH_GAP = 1.7;
const COLUMN_TOLERANCE = 6;

type PdfjsTextItem = {
  str?: string;
  width?: number;
  height?: number;
  transform?: number[];
  fontName?: string;
};

type PdfjsPage = {
  getTextContent(): Promise<{
    items: PdfjsTextItem[];
    styles?: Record<string, { fontFamily?: string }>;
  }>;
  getOperatorList(): Promise<{ fnArray: number[] }>;
  cleanup(): void;
};

type PdfjsDocument = {
  numPages: number;
  getPage(page: number): Promise<PdfjsPage>;
  destroy(): Promise<void>;
};

type PdfjsModule = {
  getDocument(options: unknown): { promise: Promise<PdfjsDocument> };
  OPS: Record<string, number>;
};

let pdfjsPromise: Promise<PdfjsModule> | null = null;

const loadPdfjs = (): Promise<PdfjsModule> => {
  pdfjsPromise ??= (async () => {
    // Same rule as pdfPageRenderer.ts: the legacy build is chosen by the host, never
    // by whether a document object happens to exist.
    if (typeof window === "undefined") {
      const legacy = ["pdfjs-dist", "legacy", "build", "pdf.mjs"].join("/");
      return (await import(/* @vite-ignore */ legacy)) as PdfjsModule;
    }
    return (await import("pdfjs-dist")) as PdfjsModule;
  })();
  return pdfjsPromise;
};

const messageOf = (cause: unknown): string =>
  cause instanceof Error
    ? cause.message
    : typeof cause === "string"
      ? cause
      : "the file could not be read";

const fontIsBold = (family: string): boolean =>
  /bold|black|heavy|semibold|demi/i.test(family);
const fontIsItalic = (family: string): boolean =>
  /italic|oblique/i.test(family);

const glyphsOf = (
  items: PdfjsTextItem[],
  styles: Record<string, { fontFamily?: string }> = {},
): Glyph[] => {
  const glyphs: Glyph[] = [];
  for (const item of items) {
    const text = item.str ?? "";
    if (!text.trim()) continue;
    const transform = item.transform ?? [1, 0, 0, 1, 0, 0];
    const family =
      styles[item.fontName ?? ""]?.fontFamily ?? item.fontName ?? "";
    glyphs.push({
      text,
      x: transform[4] ?? 0,
      y: transform[5] ?? 0,
      w: item.width ?? text.length * 5,
      h: item.height ?? Math.abs(transform[3] ?? 10),
      bold: fontIsBold(family),
      italic: fontIsItalic(family),
    });
  }
  return glyphs;
};

const linesOf = (glyphs: Glyph[]): Line[] => {
  const ordered = [...glyphs].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: Line[] = [];
  for (const glyph of ordered) {
    const tolerance = Math.max(2, glyph.h * LINE_TOLERANCE);
    const line = lines.find(
      (candidate) => Math.abs(candidate.y - glyph.y) <= tolerance,
    );
    if (line) {
      line.glyphs.push(glyph);
      line.x = Math.min(line.x, glyph.x);
      line.right = Math.max(line.right, glyph.x + glyph.w);
      line.h = Math.max(line.h, glyph.h);
    } else {
      lines.push({
        glyphs: [glyph],
        x: glyph.x,
        right: glyph.x + glyph.w,
        y: glyph.y,
        h: glyph.h,
      });
    }
  }
  for (const line of lines) line.glyphs.sort((a, b) => a.x - b.x);
  return lines.sort((a, b) => b.y - a.y);
};

const lineText = (line: Line): string =>
  line.glyphs
    .map((glyph) => glyph.text)
    .join("")
    .replace(/\s+/g, " ")
    .trim();

// Two columns look like this: line after line where one line ends left of where the
// next begins, and the pair repeats. One figure caption beside one paragraph can do
// it twice; a two-column page does it page after page, so the pattern has to be the
// normal shape of the page before it is called a layout this engine cannot keep.
const looksMultiColumn = (lines: Line[]): boolean => {
  let disjoint = 0;
  for (let index = 1; index < lines.length; index += 1) {
    const previous = lines[index - 1];
    const current = lines[index];
    if (previous.right + 20 < current.x || current.right + 20 < previous.x)
      disjoint += 1;
  }
  return lines.length >= 4 && disjoint >= Math.ceil(lines.length / 2);
};

const hasImages = async (
  page: PdfjsPage,
  pdfjs: PdfjsModule,
): Promise<boolean> => {
  const operators = await page.getOperatorList();
  const imageOps = [
    pdfjs.OPS.paintImageXObject,
    pdfjs.OPS.paintInlineImageXObject,
    pdfjs.OPS.paintImageMaskXObject,
    pdfjs.OPS.paintJpegXObject,
  ].filter((op) => typeof op === "number");
  return operators.fnArray.some((fn) => imageOps.includes(fn));
};

type ReadResult =
  | { ok: true; pages: { lines: Line[]; images: boolean }[] }
  | { ok: false; result: EngineResult };

const readPdf = async (bytes: Uint8Array): Promise<ReadResult> => {
  try {
    assertPdfBytes(bytes);
  } catch (cause) {
    if (cause instanceof ConvertLibError)
      return { ok: false, result: convertFailed(cause.code, cause.message) };
    throw cause;
  }

  let pdfjs: PdfjsModule;
  try {
    pdfjs = await loadPdfjs();
  } catch (cause) {
    return {
      ok: false,
      result: convertFailed("pdfjs_unavailable", messageOf(cause)),
    };
  }

  let doc: PdfjsDocument | null = null;
  try {
    // pdf.js takes ownership of the buffer it is given; the caller's bytes must stay
    // usable, so it always reads a copy.
    doc = await pdfjs.getDocument({
      data: bytes.slice(),
      isEvalSupported: false,
      useSystemFonts: false,
      disableFontFace: true,
      // The same font data the renderer's own pages use, so a standard font measures
      // the same here as it does on screen. Absent in node, where pdf.js falls back
      // with a warning and the text layer still reads correctly.
      standardFontDataUrl:
        typeof window === "undefined" ? undefined : "/pdfjs/standard_fonts/",
      cMapUrl: typeof window === "undefined" ? undefined : "/pdfjs/cmaps/",
      cMapPacked: true,
    }).promise;

    const pages: { lines: Line[]; images: boolean }[] = [];
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      try {
        const content = await page.getTextContent();
        pages.push({
          lines: linesOf(glyphsOf(content.items, content.styles ?? {})),
          images: await hasImages(page, pdfjs),
        });
      } finally {
        page.cleanup();
      }
    }
    return { ok: true, pages };
  } catch (cause) {
    const name =
      typeof cause === "object" && cause !== null
        ? (cause as { name?: unknown }).name
        : "";
    const code =
      name === "PasswordException" ? "password_protected" : "unreadable_pdf";
    const message =
      code === "password_protected"
        ? "the PDF is password protected; remove the password first (Unlock PDF) and convert the copy"
        : messageOf(cause);
    return { ok: false, result: convertFailed(code, message) };
  } finally {
    await doc?.destroy().catch(() => undefined);
  }
};

const inputsOf = (order: Order): { name?: string; bytes: Uint8Array }[] => {
  const raw = order.params?.files;
  return Array.isArray(raw)
    ? (raw as { name?: string; bytes: Uint8Array }[])
    : [];
};

const singleInput = (order: Order, op: string): Uint8Array | EngineResult => {
  const [file] = inputsOf(order);
  if (!file || !(file.bytes instanceof Uint8Array)) {
    return convertFailed("invalid_files", `${op} needs one file`);
  }
  return file.bytes;
};

const firstRefusal = (pages: { images: boolean }[]): EngineResult | null => {
  const withImages = pages.findIndex((page) => page.images);
  if (withImages >= 0) {
    return convertFailed(
      "images_present",
      `page ${withImages + 1} carries an image, and this conversion cannot carry images across. Nothing was written.`,
    );
  }
  return null;
};

const paragraphsOf = (
  pages: { lines: Line[] }[],
  op: string,
): EngineResult | Paragraph[] => {
  const paragraphs: Paragraph[] = [];
  pages.forEach((page, pageIndex) => {
    if (page.lines.length === 0) return;
    let lastLine: Line | null = null;
    for (const line of page.lines) {
      const text = lineText(line);
      if (!text) continue;
      const gap = lastLine ? lastLine.y - line.y : 0;
      const startsParagraph =
        !lastLine ||
        gap > Math.max(lastLine.h, line.h) * PARAGRAPH_GAP ||
        line.x > lastLine.x + 12;
      const runs: Run[] = [];
      for (const glyph of line.glyphs) {
        const run = runs[runs.length - 1];
        if (run && !!run.bold === glyph.bold && !!run.italic === glyph.italic)
          run.text += glyph.text;
        else
          runs.push({
            text: glyph.text,
            bold: glyph.bold,
            italic: glyph.italic,
          });
      }
      const trimmed = runs.map((run) => ({
        ...run,
        text: run.text.replace(/\s+/g, " "),
      }));
      if (startsParagraph || paragraphs.length === 0) {
        paragraphs.push({
          runs: trimmed,
          pageBreakBefore: pageIndex > 0 && lastLine === null,
        });
      } else {
        const current = paragraphs[paragraphs.length - 1];
        current.runs = [...current.runs, { text: " " }, ...trimmed];
      }
      lastLine = line;
    }
    if (pageIndex < pages.length - 1 && lastLine) {
      const next = pages[pageIndex + 1];
      if (next.lines.length > 0)
        paragraphs[paragraphs.length - 1].pageBreakBefore = true;
    }
  });
  if (paragraphs.length === 0) {
    return convertFailed(
      "no_text_layer",
      `${op} needs a text layer, and this PDF has none (it is a scan); OCR it first, then convert`,
    );
  }
  return paragraphs;
};

const pdfToWord = async (order: Order): Promise<EngineResult> => {
  const bytes = singleInput(order, "pdf-to-word");
  if (!(bytes instanceof Uint8Array)) return bytes;

  const read = await readPdf(bytes);
  if (!read.ok) return read.result;

  for (const [index, page] of read.pages.entries()) {
    if (looksMultiColumn(page.lines)) {
      return convertFailed(
        "layout_not_supported",
        `page ${index + 1} is laid out in several columns, and this conversion writes one column of text. Nothing was written.`,
      );
    }
  }
  const images = firstRefusal(read.pages);
  if (images) return images;

  const paragraphs = paragraphsOf(read.pages, "pdf-to-word");
  if (!Array.isArray(paragraphs)) return paragraphs;

  const output = buildDocx(paragraphs);
  try {
    verifyDocx(output);
  } catch (cause) {
    return convertFailed(
      cause instanceof ConvertLibError ? cause.code : "output_invalid",
      cause instanceof Error
        ? cause.message
        : "the docx could not be read back",
    );
  }
  return {
    ok: true,
    verified: true,
    outputs: [output],
    warnings: [
      "character styling is kept only where the PDF's font name said bold or italic; page layout is written as one column",
    ],
  };
};

type Row = { y: number; cells: { x: number; text: string; right: number }[] };

const rowsOf = (line: Line): Row => ({
  y: line.y,
  cells: line.glyphs.map((glyph) => ({
    x: glyph.x,
    text: glyph.text,
    right: glyph.x + glyph.w,
  })),
});

// The columns come from the page as a whole: every cell start is clustered, and a
// cell that lands halfway between two columns means the grid is irregular and the
// table cannot be rebuilt without guessing where its borders were.
const columnsOf = (
  rows: Row[],
): { columns: number[]; offGrid: { row: number; x: number } | null } => {
  const starts: number[] = [];
  for (const row of rows) for (const cell of row.cells) starts.push(cell.x);
  starts.sort((a, b) => a - b);
  const columns: number[] = [];
  for (const start of starts) {
    const last = columns[columns.length - 1];
    if (last === undefined || start - last > COLUMN_TOLERANCE)
      columns.push(start);
  }
  for (const [rowIndex, row] of rows.entries()) {
    for (const cell of row.cells) {
      const nearest = columns.reduce(
        (best, column) =>
          Math.abs(column - cell.x) < Math.abs(best - cell.x) ? column : best,
        columns[0],
      );
      if (Math.abs(nearest - cell.x) > COLUMN_TOLERANCE * 3)
        return { columns, offGrid: { row: rowIndex + 1, x: cell.x } };
    }
  }
  return { columns, offGrid: null };
};

const tableRowsOf = (
  pages: { lines: Line[] }[],
  op: string,
): EngineResult | string[][] => {
  const table: string[][] = [];
  for (const [pageIndex, page] of pages.entries()) {
    const rows = page.lines.map(rowsOf).filter((row) => row.cells.length > 0);
    if (rows.length === 0) continue;
    const { columns, offGrid } = columnsOf(rows);
    if (offGrid) {
      return convertFailed(
        "table_not_reconstructable",
        `page ${pageIndex + 1} has text between its columns (row ${offGrid.row}), so its table cannot be rebuilt without guessing. Nothing was written.`,
      );
    }
    if (columns.length < 2) {
      return convertFailed(
        "no_table",
        `page ${pageIndex + 1} has no table: its text sits in one column. ${op} needs a table with at least two columns.`,
      );
    }
    if (rows.length < 2) {
      return convertFailed(
        "no_table",
        `page ${pageIndex + 1} has a single row, which is not a table this conversion can rebuild.`,
      );
    }
    if (table.length > 0) table.push([]);
    for (const row of rows) {
      const cells = columns.map(() => "");
      for (const cell of row.cells) {
        const nearest = columns.reduce(
          (best, column) =>
            Math.abs(column - cell.x) < Math.abs(best - cell.x) ? column : best,
          columns[0],
        );
        const index = columns.indexOf(nearest);
        cells[index] = cells[index]
          ? `${cells[index]} ${cell.text}`.trim()
          : cell.text;
      }
      table.push(cells.map((cell) => cell.replace(/\s+/g, " ").trim()));
    }
  }
  if (table.length === 0) {
    return convertFailed("no_table", `${op} found no text to read as a table`);
  }
  return table;
};

const pdfToExcel = async (order: Order): Promise<EngineResult> => {
  const bytes = singleInput(order, "pdf-to-excel");
  if (!(bytes instanceof Uint8Array)) return bytes;

  const read = await readPdf(bytes);
  if (!read.ok) return read.result;

  // Excel has no image cell to put a picture in, and no honest way to keep one.
  for (const [index, page] of read.pages.entries()) {
    if (page.images) {
      return convertFailed(
        "images_present",
        `page ${index + 1} carries an image, which an xlsx from a text layer cannot hold. Nothing was written.`,
      );
    }
  }

  const rows = tableRowsOf(read.pages, "pdf-to-excel");
  if (!Array.isArray(rows)) return rows;

  const output = buildXlsx(rows);
  try {
    verifyXlsx(output);
  } catch (cause) {
    return convertFailed(
      cause instanceof ConvertLibError ? cause.code : "output_invalid",
      cause instanceof Error
        ? cause.message
        : "the xlsx could not be read back",
    );
  }
  return {
    ok: true,
    verified: true,
    outputs: [output],
    warnings: [
      "one sheet, cells rebuilt from text positions; merged cells and styling are not carried over",
    ],
  };
};

// ---------------------------------------------------------------------------
// The into-PDF direction. The contract inputs are Office files; the readers live
// in convertLib.ts (the only place an archive or an Office part is touched), the
// layout below is pdf-lib's, the same library the PDF engine draws with.

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 64;
const BODY_SIZE = 11;
const LINE_HEIGHT = 16;

type PdfRun = { text: string; bold?: boolean; italic?: boolean };

const layoutRuns = (
  runs: PdfRun[],
  fonts: Record<
    "regular" | "bold" | "italic" | "boldItalic",
    { widthOfTextAtSize(text: string, size: number): number }
  >,
  size: number,
  maxWidth: number,
): { text: string; width: number; font: keyof typeof fonts }[][] => {
  const lines: { text: string; width: number; font: keyof typeof fonts }[][] =
    [];
  let line: { text: string; width: number; font: keyof typeof fonts }[] = [];
  let width = 0;
  const pushLine = () => {
    lines.push(line);
    line = [];
    width = 0;
  };
  for (const run of runs) {
    const key =
      run.bold && run.italic
        ? "boldItalic"
        : run.bold
          ? "bold"
          : run.italic
            ? "italic"
            : "regular";
    const words = run.text.split(/(\s+)/).filter((word) => word !== "");
    for (const word of words) {
      const wordWidth = fonts[key].widthOfTextAtSize(word, size);
      if (width + wordWidth > maxWidth && line.length > 0) pushLine();
      if (/^\s+$/.test(word) && line.length === 0) continue;
      line.push({ text: word, width: wordWidth, font: key });
      width += wordWidth;
    }
  }
  if (line.length > 0) pushLine();
  return lines.length > 0 ? lines : [[]];
};

const wordToPdf = async (order: Order): Promise<EngineResult> => {
  const bytes = singleInput(order, "word-to-pdf");
  if (!(bytes instanceof Uint8Array)) return bytes;

  let blocks: DocxBlock[];
  try {
    blocks = readDocx(bytes);
  } catch (cause) {
    if (cause instanceof ConvertLibError)
      return convertFailed(cause.code, cause.message);
    return convertFailed("invalid_docx", messageOf(cause));
  }

  try {
    const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
    const doc = await PDFDocument.create();
    const fonts = {
      regular: await doc.embedFont(StandardFonts.Helvetica),
      bold: await doc.embedFont(StandardFonts.HelveticaBold),
      italic: await doc.embedFont(StandardFonts.HelveticaOblique),
      boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
    };
    let page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    let y = PAGE_HEIGHT - MARGIN;
    let wrote = 0;

    const newPage = () => {
      page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      y = PAGE_HEIGHT - MARGIN;
    };

    for (const block of blocks) {
      if (block.pageBreakBefore && wrote > 0) newPage();
      const lines = layoutRuns(
        block.runs,
        fonts,
        BODY_SIZE,
        PAGE_WIDTH - MARGIN * 2,
      );
      for (const line of lines) {
        if (y < MARGIN + LINE_HEIGHT) newPage();
        let x = MARGIN;
        for (const segment of line) {
          page.drawText(segment.text, {
            x,
            y,
            size: BODY_SIZE,
            font: fonts[segment.font],
            color: rgb(0, 0, 0),
          });
          x += segment.width;
        }
        y -= LINE_HEIGHT;
        wrote += 1;
      }
      y -= 6;
    }

    if (wrote === 0) {
      return convertFailed(
        "no_text_layer",
        "the Word document holds no text this conversion can lay out; nothing was written",
      );
    }

    const output = new Uint8Array(await doc.save());
    const check = await verifyPdfOutput(output, { pages: doc.getPageCount() });
    if (check) return check;
    return {
      ok: true,
      verified: true,
      outputs: [output],
      warnings: [
        "layout is A4 with one text column: page size, fonts, images and tables from the Word file are not carried over",
      ],
    };
  } catch (cause) {
    return convertFailed("render_failed", messageOf(cause));
  }
};

const excelToPdf = async (order: Order): Promise<EngineResult> => {
  const bytes = singleInput(order, "excel-to-pdf");
  if (!(bytes instanceof Uint8Array)) return bytes;

  let sheets: XlsxSheet[];
  try {
    sheets = readXlsx(bytes);
  } catch (cause) {
    if (cause instanceof ConvertLibError)
      return convertFailed(cause.code, cause.message);
    return convertFailed("invalid_xlsx", messageOf(cause));
  }

  try {
    const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const size = 9;
    const rowHeight = 16;
    const columnGap = 12;

    for (const sheet of sheets) {
      let page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      let y = PAGE_HEIGHT - MARGIN;
      const columns = Math.max(...sheet.rows.map((row) => row.length), 1);
      const widths = Array.from({ length: columns }, (_, column) => {
        const longest = Math.max(
          ...sheet.rows.map((row) => (row[column]?.text ?? "").length),
          1,
        );
        return Math.min(220, Math.max(40, longest * size * 0.55 + columnGap));
      });

      const drawHeading = (text: string) => {
        page.drawText(text, {
          x: MARGIN,
          y,
          size: 13,
          font: bold,
          color: rgb(0, 0, 0),
        });
        y -= 24;
      };
      drawHeading(sheet.name);

      sheet.rows.forEach((row, rowIndex) => {
        if (y < MARGIN + rowHeight) {
          page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
          y = PAGE_HEIGHT - MARGIN;
          drawHeading(`${sheet.name} (continued)`);
        }
        let x = MARGIN;
        row.forEach((cell, column) => {
          const width = widths[column] ?? 40;
          // A number sits against its column's right edge, the way a spreadsheet
          // shows it; text sits against the left edge. Empty cells draw nothing.
          const isNumber = cell.kind === "number" && cell.text !== "";
          const textWidth = font.widthOfTextAtSize(cell.text, size);
          page.drawText(cell.text, {
            x: isNumber ? x + Math.max(0, width - columnGap - textWidth) : x,
            y,
            size,
            font: rowIndex === 0 ? bold : font,
            color: rgb(0, 0, 0),
          });
          x += width;
        });
        y -= rowHeight;
      });
    }

    const output = new Uint8Array(await doc.save());
    const check = await verifyPdfOutput(output, { pages: doc.getPageCount() });
    if (check) return check;
    return {
      ok: true,
      verified: true,
      outputs: [output],
      warnings: [
        "each sheet becomes text rows on A4 pages; borders, colours, column widths and number formats are not carried over",
      ],
    };
  } catch (cause) {
    return convertFailed("render_failed", messageOf(cause));
  }
};

// The output is reported as written only after it is reopened: a PDF that saves but
// cannot be read back, or comes back with the wrong page count or an empty text
// layer, is a failure with no file.
const verifyPdfOutput = async (
  bytes: Uint8Array,
  expected: { pages: number },
): Promise<EngineResult | null> => {
  assertPdfBytes(bytes);
  const pdfjs = await loadPdfjs();
  let doc: PdfjsDocument | null = null;
  try {
    doc = await pdfjs.getDocument({
      data: bytes.slice(),
      isEvalSupported: false,
    }).promise;
    if (doc.numPages !== expected.pages) {
      return convertFailed(
        "output_invalid",
        `the PDF reopens with ${doc.numPages} pages, expected ${expected.pages}`,
      );
    }
    const page = await doc.getPage(1);
    const content = await page.getTextContent();
    const text = content.items.map((item) => item.str ?? "").join("");
    if (text.trim() === "") {
      return convertFailed(
        "output_invalid",
        "the PDF reopens with an empty text layer",
      );
    }
    return null;
  } catch (cause) {
    return convertFailed(
      "output_invalid",
      `the PDF could not be reopened: ${messageOf(cause)}`,
    );
  } finally {
    await doc?.destroy().catch(() => undefined);
  }
};

const RUN: Partial<Record<string, (order: Order) => Promise<EngineResult>>> = {
  [OP_WORD]: pdfToWord,
  [OP_EXCEL]: pdfToExcel,
  wordToPdf,
  excelToPdf,
};

const convertEngine: Engine = {
  id: "convert",
  supports(capability: Capability): boolean {
    return capability.engine === "convert" && isConvertOp(capability.op);
  },
  async execute(input: {
    capability: Capability;
    order: Order;
    signal?: AbortSignal;
  }): Promise<EngineResult> {
    if (input.signal?.aborted)
      return convertFailed("aborted", "the convert order was aborted");
    const op = input.capability.op ?? "";
    if (!isConvertOp(op)) {
      return convertFailed(
        "unsupported_op",
        `the convert engine does not implement ${op || "this op"}`,
      );
    }
    const run = RUN[op];
    if (!run) {
      return convertFailed(
        "not_implemented",
        `${op} is registered but not implemented yet; it arrives in the next step`,
      );
    }
    return run(input.order);
  },
};

export default convertEngine;
