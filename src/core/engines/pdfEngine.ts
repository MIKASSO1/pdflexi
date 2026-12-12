import {
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFStream,
  StandardFonts,
  degrees,
  rgb,
} from "pdf-lib";
import type { Engine, EngineResult, Order } from "../capabilities/contract.mjs";
import {
  extractPdfText,
  renderPdfPagesToJpeg,
  type RenderBox,
  type TextItem,
} from "./pdfPageRenderer.ts";

type PdfInput = { name?: string; bytes: Uint8Array };
type PageSelection = number[] | { from: number; to: number };

const OPS = [
  "merge",
  "split",
  "rotate",
  "watermark",
  "pageNumbers",
  "repair",
  "imagesToPdf",
  "pdfToImages",
  "deletePages",
  "reorder",
  "sign",
  "batchStamp",
  "compress",
  "autoRename",
  "pdfToJson",
  "extractTablesBasic",
  "extractImages",
  "redactBasic",
] as const;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];
const ANGLES = [90, 180, 270] as const;
const WATERMARK_LIMIT = 100;

const failed = (code: string, message: string): EngineResult => ({
  ok: false,
  verified: false,
  outputs: [],
  error: { code, message },
});

const unreadable = (cause: unknown): EngineResult =>
  failed("unreadable_pdf", cause instanceof Error ? cause.message : "a file could not be read as a PDF");

const inputsOf = (order: Order): PdfInput[] => {
  const raw = order.params?.files;
  return Array.isArray(raw) ? (raw as PdfInput[]) : [];
};

const singleInput = (order: Order, op: string): PdfInput | EngineResult => {
  const [file] = inputsOf(order);
  return file ?? failed("invalid_files", `${op} needs one PDF`);
};

const selectionOf = (raw: unknown): PageSelection | null => {
  if (Array.isArray(raw) && raw.length > 0 && raw.every((page) => Number.isInteger(page))) {
    return raw as number[];
  }
  if (raw && typeof raw === "object") {
    const { from, to } = raw as { from?: unknown; to?: unknown };
    if (Number.isInteger(from) && Number.isInteger(to)) return { from: from as number, to: to as number };
  }
  return null;
};

// 1-based page numbers to 0-based indexes, in reading order, without duplicates or
// pages the document does not have.
const indexesOf = (selection: PageSelection, total: number): number[] => {
  const oneBased = Array.isArray(selection)
    ? selection
    : Array.from({ length: Math.max(0, selection.to - selection.from + 1) }, (_, offset) => selection.from + offset);
  return [...new Set(oneBased)]
    .filter((page) => page >= 1 && page <= total)
    .sort((a, b) => a - b)
    .map((page) => page - 1);
};

const verifyPages = async (doc: PDFDocument, expectedPages: number): Promise<EngineResult> => {
  const bytes = await doc.save();
  const check = await PDFDocument.load(bytes);
  if (check.getPageCount() !== expectedPages) {
    return failed("page_count_mismatch", `the output has ${check.getPageCount()} pages, expected ${expectedPages}`);
  }
  return { ok: true, verified: true, outputs: [bytes], warnings: [] };
};

const merge = async (order: Order): Promise<EngineResult> => {
  const files = inputsOf(order);
  if (files.length < 2) {
    return failed("invalid_files", "merge needs at least two PDFs");
  }

  const merged = await PDFDocument.create();
  let expectedPages = 0;
  try {
    for (const file of files) {
      const source = await PDFDocument.load(file.bytes);
      const pages = await merged.copyPages(source, source.getPageIndices());
      for (const page of pages) merged.addPage(page);
      expectedPages += source.getPageCount();
    }
  } catch (cause) {
    return unreadable(cause);
  }

  return verifyPages(merged, expectedPages);
};

const split = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "split");
  if ("ok" in file) return file;

  let source: PDFDocument;
  try {
    source = await PDFDocument.load(file.bytes);
  } catch (cause) {
    return unreadable(cause);
  }

  const total = source.getPageCount();
  if (total === 0) return failed("empty_document", "this PDF has no pages to split");

  // mode "each" gives one PDF per page; mode "ranges" gives one PDF with the chosen pages.
  const each = order.params?.mode !== "ranges";
  const groups: number[][] = [];
  if (each) {
    for (let index = 0; index < total; index += 1) groups.push([index]);
  } else {
    const selection = selectionOf(order.params?.pages);
    if (!selection) {
      return failed("invalid_pages", "split with mode ranges needs a page list or a {from,to} range");
    }
    const indexes = indexesOf(selection, total);
    if (indexes.length === 0) return failed("invalid_pages", `no page of ${total} matches the selection`);
    groups.push(indexes);
  }

  const outputs: Uint8Array[] = [];
  try {
    for (const group of groups) {
      const part = await PDFDocument.create();
      const pages = await part.copyPages(source, group);
      for (const page of pages) part.addPage(page);
      const result = await verifyPages(part, group.length);
      if (!result.ok) return result;
      outputs.push(result.outputs[0] as Uint8Array);
    }
  } catch (cause) {
    return unreadable(cause);
  }

  const expectedParts = each ? total : 1;
  if (outputs.length !== expectedParts) {
    return failed("part_count_mismatch", `split produced ${outputs.length} files, expected ${expectedParts}`);
  }

  return { ok: true, verified: true, outputs, warnings: [] };
};

const rotate = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "rotate");
  if ("ok" in file) return file;

  const angle = order.params?.angle;
  if (!ANGLES.includes(angle as (typeof ANGLES)[number])) {
    return failed("invalid_angle", "the rotation must be 90, 180 or 270 degrees");
  }

  const selection = selectionOf(order.params?.pages);
  if (!selection) return failed("invalid_pages", "rotate needs a page list or a {from,to} range");

  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(file.bytes);
  } catch (cause) {
    return unreadable(cause);
  }

  const total = doc.getPageCount();
  const indexes = indexesOf(selection, total);
  if (indexes.length === 0) return failed("invalid_pages", `no page of ${total} matches the selection`);

  const expected = new Map<number, number>();
  for (const index of indexes) {
    const page = doc.getPage(index);
    const next = (((page.getRotation().angle + (angle as number)) % 360) + 360) % 360;
    page.setRotation(degrees(next));
    expected.set(index, next);
  }

  const bytes = await doc.save();
  const check = await PDFDocument.load(bytes);
  if (check.getPageCount() !== total) {
    return failed("page_count_mismatch", `the output has ${check.getPageCount()} pages, expected ${total}`);
  }
  const wrong = indexes.find((index) => check.getPage(index).getRotation().angle !== expected.get(index));
  if (wrong !== undefined) {
    return failed("rotation_mismatch", `page ${wrong + 1} did not take the rotation`);
  }

  return { ok: true, verified: true, outputs: [bytes], warnings: [] };
};

const watermark = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "watermark");
  if ("ok" in file) return file;

  const raw = order.params?.text;
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text.length === 0) return failed("invalid_text", "a watermark needs a text of 1 to 100 characters");
  if (text.length > WATERMARK_LIMIT) {
    return failed("invalid_text", `the watermark text is ${text.length} characters, at most ${WATERMARK_LIMIT} fit`);
  }

  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(file.bytes);
  } catch (cause) {
    return unreadable(cause);
  }

  try {
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const angle = Math.PI / 4;
    for (const page of doc.getPages()) {
      const width = page.getWidth();
      const height = page.getHeight();
      const size = Math.max(12, Math.round(width * 0.09));
      const textWidth = font.widthOfTextAtSize(text, size);
      page.drawText(text, {
        x: width / 2 - (textWidth / 2) * Math.cos(angle) + (size / 2) * Math.sin(angle),
        y: height / 2 - (textWidth / 2) * Math.sin(angle) - (size / 2) * Math.cos(angle),
        size,
        font,
        color: rgb(0.5, 0.5, 0.5),
        opacity: 0.3,
        rotate: degrees(45),
      });
    }
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "the watermark text could not be drawn";
    return failed("unencodable_text", `the watermark text cannot be drawn with the built-in font: ${message}`);
  }

  return verifyPages(doc, doc.getPageCount());
};

const pageNumbers = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "pageNumbers");
  if ("ok" in file) return file;

  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(file.bytes);
  } catch (cause) {
    return unreadable(cause);
  }

  const total = doc.getPageCount();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const size = 10;
  doc.getPages().forEach((page, index) => {
    const label = `${index + 1} / ${total}`;
    page.drawText(label, {
      x: (page.getWidth() - font.widthOfTextAtSize(label, size)) / 2,
      y: 20,
      size,
      font,
      color: rgb(0.2, 0.2, 0.2),
    });
  });

  return verifyPages(doc, total);
};

// Loading and saving with pdf-lib rewrites the file structure, which is as far as
// recovery goes: pages that cannot be read at all come back as an error, not a throw.
const repair = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "repair");
  if ("ok" in file) return file;

  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(file.bytes);
  } catch (cause) {
    return unreadable(cause);
  }

  const pages = doc.getPageCount();
  if (pages === 0) return failed("empty_document", "the repaired document has no pages, so nothing was recovered");

  const bytes = await doc.save();
  if (bytes.length === 0) return failed("empty_output", "the repaired document came back empty");

  return { ok: true, verified: true, outputs: [bytes], warnings: [] };
};

// The image format comes from the bytes, not the file name: a picked file can arrive
// without an extension, and pdf-lib's embedJpg throws on anything that is not a JPEG.
const imageKind = (bytes: Uint8Array): "png" | "jpeg" | null => {
  if (bytes.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    return "png";
  }
  if (bytes.length >= JPEG_SIGNATURE.length && JPEG_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
    return "jpeg";
  }
  return null;
};

// One page per image, the page exactly the image's pixel size: no A4 fit, no rotation,
// no margin. The order of the outputs is the order of the inputs.
const imagesToPdf = async (order: Order): Promise<EngineResult> => {
  const files = inputsOf(order);
  if (files.length === 0) return failed("invalid_files", "jpg to pdf needs at least one image");

  const doc = await PDFDocument.create();
  for (const [index, file] of files.entries()) {
    const kind = imageKind(file.bytes);
    if (!kind) {
      return failed("unsupported_image", `image ${index + 1} is not a JPG or PNG file`);
    }
    try {
      const image = kind === "png" ? await doc.embedPng(file.bytes) : await doc.embedJpg(file.bytes);
      const page = doc.addPage([image.width, image.height]);
      page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "the image could not be read";
      return failed("unsupported_image", `image ${index + 1} could not be embedded: ${message}`);
    }
  }

  const bytes = await doc.save();
  if (bytes.length === 0) return failed("empty_output", "the image PDF came back empty");
  const check = await PDFDocument.load(bytes);
  if (check.getPageCount() !== files.length) {
    return failed("page_count_mismatch", `the output has ${check.getPageCount()} pages, expected ${files.length}`);
  }

  return { ok: true, verified: true, outputs: [bytes], warnings: [] };
};

const isJpeg = (bytes: Uint8Array): boolean =>
  bytes.length > JPEG_SIGNATURE.length && JPEG_SIGNATURE.every((byte, index) => bytes[index] === byte);

// What makes a render trustworthy: one image per requested page, and every image a JPEG.
// Returns the failure code, or null when the outputs can be handed to the user.
export const imageFailure = (images: Uint8Array[], expected: number): string | null => {
  if (images.length !== expected) return "page_count_mismatch";
  if (images.some((image) => !isJpeg(image))) return "jpeg_encode_failed";
  return null;
};

const pageNumbersOf = (selection: PageSelection): number[] =>
  Array.isArray(selection)
    ? [...new Set(selection)]
    : Array.from({ length: Math.max(0, selection.to - selection.from + 1) }, (_, offset) => selection.from + offset);

// pdf.js draws each page on a canvas and the canvas encodes the JPEG. The engine trusts
// bytes only: one JPEG per selected page and a JPEG signature on every one, or the run
// fails instead of handing the user files that no viewer opens.
const pdfToImages = async (order: Order, signal?: AbortSignal): Promise<EngineResult> => {
  const file = singleInput(order, "pdf to jpg");
  if ("ok" in file) return file;

  const params = (order.params ?? {}) as { pages?: unknown; dpi?: number; quality?: number };
  const selection = params.pages === undefined ? undefined : selectionOf(params.pages);
  if (params.pages !== undefined && !selection) {
    return failed("invalid_pages", "pdf to jpg needs a page list or a {from,to} range");
  }

  const rendered = await renderPdfPagesToJpeg({
    bytes: file.bytes,
    pages: selection ? pageNumbersOf(selection) : undefined,
    dpi: typeof params.dpi === "number" ? params.dpi : undefined,
    quality: typeof params.quality === "number" ? params.quality : undefined,
    signal,
  });
  if (!rendered.ok) return failed(rendered.code, rendered.message);

  const problem = imageFailure(rendered.images, rendered.pages.length);
  if (problem === "page_count_mismatch") {
    return failed(
      "page_count_mismatch",
      `rendered ${rendered.images.length} images, expected ${rendered.pages.length}`,
    );
  }
  if (problem === "jpeg_encode_failed") {
    return failed("jpeg_encode_failed", "the renderer returned something that is not a JPEG");
  }

  return { ok: true, verified: true, outputs: rendered.images, warnings: [] };
};

const SIGN_LIMIT = 64;
const STAMP_LIMIT = 120;
const ROW_TOLERANCE = 4;
const CELL_GAP = 12;

const clamp01 = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;

const freshCopy = (original: Uint8Array, current: Uint8Array): boolean =>
  original.length === current.length && original.every((byte, index) => byte === current[index]);

const messageOfCause = (cause: unknown, fallback: string): string =>
  cause instanceof Error ? cause.message : fallback;

const loadOrFail = async (bytes: Uint8Array): Promise<PDFDocument | EngineResult> => {
  try {
    return await PDFDocument.load(bytes);
  } catch (cause) {
    return unreadable(cause);
  }
};

// Removes the selected pages and keeps the rest in their original order.
const deletePages = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "delete pages");
  if ("ok" in file) return file;

  const selection = selectionOf(order.params?.pages);
  if (!selection) return failed("invalid_pages", "delete pages needs a page list or a {from,to} range");

  const doc = await loadOrFail(file.bytes);
  if ("ok" in doc) return doc;

  const total = doc.getPageCount();
  const indexes = indexesOf(selection, total);
  if (indexes.length === 0) return failed("invalid_pages", `no page of ${total} matches the selection`);
  if (indexes.length === total) {
    return failed("empty_document", `all ${total} pages were selected, so deleting them leaves nothing`);
  }

  for (const index of [...indexes].sort((a, b) => b - a)) doc.removePage(index);
  return verifyPages(doc, total - indexes.length);
};

// The order list must be every page exactly once, so a wrong list is refused instead of
// quietly dropping or repeating a page.
const reorder = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "reorder");
  if ("ok" in file) return file;

  const raw = order.params?.order;
  const wanted = Array.isArray(raw) ? raw.filter((page): page is number => Number.isInteger(page)) : [];

  const doc = await loadOrFail(file.bytes);
  if ("ok" in doc) return doc;

  const total = doc.getPageCount();
  const unique = new Set(wanted);
  if (
    wanted.length !== total ||
    unique.size !== total ||
    wanted.some((page) => page < 1 || page > total)
  ) {
    return failed(
      "invalid_order",
      `the order must list every page number 1-${total} exactly once, got ${wanted.length} entries`,
    );
  }

  let rebuilt: PDFDocument;
  try {
    rebuilt = await PDFDocument.create();
    const pages = await rebuilt.copyPages(doc, wanted.map((page) => page - 1));
    for (const page of pages) rebuilt.addPage(page);
  } catch (cause) {
    return unreadable(cause);
  }

  const check = await verifyPages(rebuilt, total);
  if (!check.ok) return check;
  const widths = (await PDFDocument.load(check.outputs[0] as Uint8Array)).getPages().map((page) => page.getWidth());
  const expected = wanted.map((page) => doc.getPage(page - 1).getWidth());
  if (widths.some((width, index) => Math.abs(width - expected[index]) > 0.01)) {
    return failed("order_mismatch", "the rebuilt document did not keep the requested page order");
  }
  return check;
};

const sign = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "sign");
  if ("ok" in file) return file;

  const raw = order.params?.signature;
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text.length === 0 || text.length > SIGN_LIMIT) {
    return failed("invalid_text", `a signature needs 1 to ${SIGN_LIMIT} characters`);
  }

  const before = file.bytes.slice();
  const doc = await loadOrFail(file.bytes);
  if ("ok" in doc) return doc;

  const total = doc.getPageCount();
  const pageNumber = typeof order.params?.page === "number" ? order.params.page : total;
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > total) {
    return failed("invalid_pages", `page ${pageNumber} is not in this ${total}-page PDF`);
  }

  const page = doc.getPage(pageNumber - 1);
  let font;
  try {
    font = await doc.embedFont(StandardFonts.HelveticaOblique);
  } catch (cause) {
    return failed("unencodable_text", messageOfCause(cause, "the signature font could not be embedded"));
  }

  const size = Math.max(14, Math.round(page.getHeight() * 0.03));
  const x = clamp01(order.params?.x, 0.55) * page.getWidth();
  const y = clamp01(order.params?.y, 0.12) * page.getHeight();
  try {
    page.drawText(text, {
      x: Math.min(x, Math.max(0, page.getWidth() - font.widthOfTextAtSize(text, size) - 4)),
      y: Math.min(y, Math.max(0, page.getHeight() - size - 4)),
      size,
      font,
      color: rgb(0.05, 0.05, 0.45),
    });
  } catch (cause) {
    return failed("unencodable_text", messageOfCause(cause, "the signature text cannot be drawn with the built-in font"));
  }

  const result = await verifyPages(doc, total);
  if (!result.ok) return result;
  if (!freshCopy(before, file.bytes)) {
    return failed("input_mutated", "the input file changed while signing, so the run was stopped");
  }
  if ((result.outputs[0] as Uint8Array).length <= before.length) {
    return failed("unsigned_output", "the signed document is not larger than the input, so no signature was drawn");
  }
  return result;
};

const batchStamp = async (order: Order): Promise<EngineResult> => {
  const files = inputsOf(order);
  if (files.length === 0) return failed("invalid_files", "batch stamp needs at least one PDF");

  const raw = order.params?.text;
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text.length === 0 || text.length > STAMP_LIMIT) {
    return failed("invalid_text", `a stamp needs a text of 1 to ${STAMP_LIMIT} characters`);
  }

  const outputs: Uint8Array[] = [];
  for (const file of files) {
    const doc = await loadOrFail(file.bytes);
    if ("ok" in doc) return doc;
    const total = doc.getPageCount();
    let font;
    try {
      font = await doc.embedFont(StandardFonts.Helvetica);
    } catch (cause) {
      return failed("unencodable_text", messageOfCause(cause, "the stamp font could not be embedded"));
    }
    const size = 9;
    const width = font.widthOfTextAtSize(text, size);
    for (const page of doc.getPages()) {
      page.drawText(text, {
        x: Math.max(4, page.getWidth() - width - 12),
        y: 10,
        size,
        font,
        color: rgb(0.45, 0.45, 0.45),
      });
    }
    const result = await verifyPages(doc, total);
    if (!result.ok) return result;
    outputs.push(result.outputs[0] as Uint8Array);
  }

  if (outputs.length !== files.length) {
    return failed("file_count_mismatch", `batch stamp produced ${outputs.length} files, expected ${files.length}`);
  }
  return { ok: true, verified: true, outputs, warnings: [] };
};

// pdf-lib rewrites the file structure and keeps every embedded image stream as it was, so
// a file that is already compact does not shrink. The result says which happened.
const compress = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "compress");
  if ("ok" in file) return file;

  const level = order.params?.level;
  const mode = level === "low" || level === "high" ? level : "medium";

  const doc = await loadOrFail(file.bytes);
  if ("ok" in doc) return doc;

  const total = doc.getPageCount();
  if (total === 0) return failed("empty_document", "this PDF has no pages to compress");
  if (mode === "high") {
    doc.setTitle("");
    doc.setAuthor("");
    doc.setSubject("");
    doc.setKeywords([]);
    doc.setProducer("PDFlexi");
    doc.setCreator("PDFlexi");
  }

  const bytes = await doc.save({ useObjectStreams: true });
  if (bytes.length === 0) return failed("empty_output", "the compressed document came back empty");

  const check = await PDFDocument.load(bytes);
  if (check.getPageCount() !== total) {
    return failed("page_count_mismatch", `the output has ${check.getPageCount()} pages, expected ${total}`);
  }

  const warnings = [
    "pdf-lib rewrites the structure only and keeps embedded images as they are, so a file that is already compact may not shrink",
  ];
  if (bytes.length >= file.bytes.length) {
    warnings.push("this file was already compact: the rewrite did not make it smaller");
  } else {
    const saved = Math.round((1 - bytes.length / file.bytes.length) * 100);
    warnings.push(`${saved}% smaller than the input`);
  }
  return { ok: true, verified: true, outputs: [bytes], warnings };
};

const firstLineOf = (items: TextItem[]): string => {
  const rows = rowsOf(items);
  for (const row of rows) {
    const line = row.map((cell) => cell.text).join(" ").trim();
    if (line.length >= 4) return line;
  }
  return "";
};

const slug = (line: string): string =>
  line
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

const autoRename = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "auto rename");
  if ("ok" in file) return file;

  const text = await extractPdfText({ bytes: file.bytes, pages: [1] });
  if (!text.ok) return failed(text.code, text.message);

  const line = firstLineOf(text.pages[0]?.items ?? []);
  let name = line ? slug(line) : "";
  if (!name) {
    const doc = await loadOrFail(file.bytes);
    if ("ok" in doc) return doc;
    name = slug(doc.getTitle() ?? "");
  }
  if (!name) {
    return failed("no_text", "this PDF has no readable text or title to name it from");
  }
  return { ok: true, verified: true, outputs: [`${name}.pdf`], warnings: text.truncated ? ["the text layer was cut, so the name comes from the first page only"] : [] };
};

const round = (value: number): number => Math.round(value * 100) / 100;

const pdfToJson = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "pdf to json");
  if ("ok" in file) return file;

  const params = order.params ?? {};
  const selection = params.pages === undefined ? null : selectionOf(params.pages);
  if (params.pages !== undefined && !selection) {
    return failed("invalid_pages", "pages must be a page list or a {from,to} range");
  }

  const text = await extractPdfText({
    bytes: file.bytes,
    pages: selection ? pageNumbersOf(selection) : undefined,
  });
  if (!text.ok) return failed(text.code, text.message);

  const payload = {
    truncated: text.truncated,
    pages: text.pages.map((page) => ({
      page: page.page,
      width: round(page.width),
      height: round(page.height),
      text: page.items.map((item) => item.text).join(" ").replace(/\s+/g, " ").trim(),
      items: page.items.map((item) => ({
        text: item.text,
        x: round(item.x),
        y: round(item.y),
        width: round(item.width),
      })),
    })),
  };
  if (payload.pages.length === 0) return failed("no_pages", "no page was read from this PDF");

  const warnings = text.truncated ? ["the text layer was cut at the run limit"] : [];
  return { ok: true, verified: true, outputs: [payload], warnings };
};

type RowCell = { text: string; x: number };
type Row = RowCell[];

// Lines are found by baseline: items whose y is within ROW_TOLERANCE points belong to the
// same line. A horizontal gap wider than CELL_GAP starts a new cell, which is what a
// table column looks like in a text layer.
const rowsOf = (items: TextItem[]): Row[] => {
  // pdf.js pads big gaps with zero-height whitespace runs; left in, they bridge two
  // columns into one cell, so they are dropped before the row is rebuilt.
  const usable = items.filter((item) => item.text.trim() !== "" || item.height > 0);
  // y grows downward in text-layer space, so the smallest y is the top of the page.
  const sorted = [...usable].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Row[] = [];
  let current: TextItem[] = [];
  let baseline = Number.NaN;
  const flush = () => {
    if (current.length === 0) return;
    const cells: Row = [];
    let text = "";
    let startX = Number.NaN;
    let endX = Number.NaN;
    for (const item of [...current].sort((a, b) => a.x - b.x)) {
      const gap = Number.isNaN(endX) ? 0 : item.x - endX;
      if (text.length > 0 && gap > CELL_GAP) {
        cells.push({ text: text.trim(), x: startX });
        text = "";
        startX = Number.NaN;
      }
      if (Number.isNaN(startX)) startX = item.x;
      text += item.text;
      endX = item.x + item.width;
    }
    if (text.trim().length > 0) cells.push({ text: text.trim(), x: startX });
    if (cells.length > 0) rows.push(cells);
    current = [];
  };
  for (const item of sorted) {
    if (Number.isNaN(baseline) || Math.abs(item.y - baseline) <= ROW_TOLERANCE) {
      if (Number.isNaN(baseline)) baseline = item.y;
      current.push(item);
    } else {
      flush();
      baseline = item.y;
      current.push(item);
    }
  }
  flush();
  return rows;
};

const csvCell = (value: string): string =>
  /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

const extractTablesBasic = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "extract tables");
  if ("ok" in file) return file;

  const params = order.params ?? {};
  const selection = params.pages === undefined ? null : selectionOf(params.pages);
  if (params.pages !== undefined && !selection) {
    return failed("invalid_pages", "pages must be a page list or a {from,to} range");
  }

  const text = await extractPdfText({
    bytes: file.bytes,
    pages: selection ? pageNumbersOf(selection) : undefined,
  });
  if (!text.ok) return failed(text.code, text.message);

  const encoder = new TextEncoder();
  const outputs: Uint8Array[] = [];
  const warnings: string[] = [];
  for (const page of text.pages) {
    const rows = rowsOf(page.items).filter((row) => row.length >= 2);
    if (rows.length === 0) {
      warnings.push(`page ${page.page} has no row with more than one column`);
      continue;
    }
    const csv = rows.map((row) => row.map((cell) => csvCell(cell.text)).join(",")).join("\n");
    outputs.push(encoder.encode(`${csv}\n`));
  }

  if (outputs.length === 0) {
    return failed(
      "no_tables",
      "no table was found: this PDF has no text layer with columns, and a scan needs the AI table reader",
    );
  }
  if (text.truncated) warnings.push("the text layer was cut at the run limit");
  return { ok: true, verified: true, outputs, warnings };
};

const isJpegBytes = (bytes: Uint8Array): boolean =>
  bytes.length >= JPEG_SIGNATURE.length &&
  JPEG_SIGNATURE.every((byte, index) => bytes[index] === byte);

// Embedded images are pulled out of the page resources without re-encoding. Only JPEG
// streams (DCTDecode) come back byte for byte; anything else is counted and skipped
// instead of being guessed at.
const extractImages = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "extract images");
  if ("ok" in file) return file;

  const doc = await loadOrFail(file.bytes);
  if ("ok" in doc) return doc;

  const total = doc.getPageCount();
  const selection = selectionOf(order.params?.pages);
  const indexes = selection ? indexesOf(selection, total) : doc.getPageIndices();
  if (indexes.length === 0) return failed("invalid_pages", `no page of ${total} matches the selection`);

  const outputs: Uint8Array[] = [];
  const seen = new Set<unknown>();
  let skipped = 0;

  for (const index of indexes) {
    const page = doc.getPage(index);
    const resources = page.node.Resources();
    const xobjects = resources?.lookup(PDFName.of("XObject"));
    if (!(xobjects instanceof PDFDict)) continue;
    for (const raw of xobjects.values()) {
      const stream =
        raw instanceof PDFRef ? doc.context.lookup(raw) : raw;
      if (!(stream instanceof PDFStream)) continue;
      if (stream.dict.get(PDFName.of("Subtype"))?.toString() !== "/Image") continue;
      if (seen.has(stream)) continue;
      seen.add(stream);
      const filter = stream.dict.get(PDFName.of("Filter"));
      const filters = filter ? filter.toString() : "";
      if (!filters.includes("/DCTDecode") || filters.includes("/FlateDecode")) {
        skipped += 1;
        continue;
      }
      const contents = stream instanceof PDFRawStream ? stream.contents : null;
      if (!contents || !isJpegBytes(contents)) {
        skipped += 1;
        continue;
      }
      outputs.push(contents);
    }
  }

  if (outputs.length === 0) {
    return failed(
      "no_images",
      skipped > 0
        ? `this PDF has ${skipped} image(s) in a format that is not JPEG; only embedded JPEG images can be extracted here`
        : "no embedded image was found in the selected pages",
    );
  }
  const warnings = skipped > 0 ? [`${skipped} image(s) skipped: not stored as JPEG`] : [];
  return { ok: true, verified: true, outputs, warnings };
};

const REDACT_CATEGORIES: Record<string, RegExp> = {
  email: /[\w.+-]+@[\w-]+\.[\w.-]+/g,
  phone: /(?:\+?\d[\d\s().-]{6,}\d)/g,
  card: /\b(?:\d[ -]?){13,19}\b/g,
  iban: /\b[A-Z]{2}\d{2}[A-Z0-9]{10,30}\b/g,
};

const patternList = (record: unknown): { patterns: RegExp[] } | EngineResult => {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    return failed("invalid_patterns", "redaction needs a pattern record, for example { email: true }");
  }
  const patterns: RegExp[] = [];
  for (const [name, value] of Object.entries(record as Record<string, unknown>)) {
    if (typeof value === "string" && value.length > 0) {
      try {
        patterns.push(new RegExp(value, "g"));
      } catch (cause) {
        return failed("invalid_patterns", `the pattern "${name}" is not a valid expression: ${messageOfCause(cause, "parse error")}`);
      }
      continue;
    }
    if (value === true) {
      const builtin = REDACT_CATEGORIES[name];
      if (!builtin) {
        return failed(
          "invalid_patterns",
          `"${name}" is not a known category; use ${Object.keys(REDACT_CATEGORIES).join(", ")} or pass an expression`,
        );
      }
      patterns.push(new RegExp(builtin.source, builtin.flags));
      continue;
    }
    if (value === false || value === null || value === undefined) continue;
    return failed("invalid_patterns", `the value of "${name}" must be true or an expression`);
  }
  if (patterns.length === 0) return failed("invalid_patterns", "no pattern was enabled, so nothing would be redacted");
  return { ok: true, patterns };
};

// The text a pattern finds is blacked out and the page is then re-encoded as an image, so
// the characters are gone instead of hidden behind a rectangle: the run reads the output
// back and fails if any match is still there.
const redactBasic = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "redact");
  if ("ok" in file) return file;

  const list = patternList(order.params?.patterns);
  if (!("patterns" in list)) return list;

  const text = await extractPdfText({ bytes: file.bytes });
  if (!text.ok) return failed(text.code, text.message);

  const boxes: RenderBox[] = [];
  const matches = (value: string): boolean =>
    list.patterns.some((pattern) => {
      pattern.lastIndex = 0;
      return pattern.test(value);
    });
  for (const page of text.pages) {
    for (const item of page.items) {
      if (!matches(item.text)) continue;
      boxes.push({
        page: page.page,
        x: Math.max(0, item.x - 1),
        y: Math.max(0, page.height - item.y - item.height - 1),
        width: item.width + 2,
        height: item.height + 2,
      });
    }
  }
  if (boxes.length === 0) {
    return failed("no_matches", "none of the enabled patterns was found in this PDF");
  }

  const pages = text.pages.map((page) => page.page);
  const rendered = await renderPdfPagesToJpeg({
    bytes: file.bytes,
    pages,
    dpi: 150,
    overlays: boxes,
  });
  if (!rendered.ok) return failed(rendered.code, rendered.message);
  const problem = imageFailure(rendered.images, pages.length);
  if (problem) return failed("render_failed", `the redacted pages could not be rebuilt: ${problem}`);

  let rebuilt: PDFDocument;
  try {
    rebuilt = await PDFDocument.create();
    for (const image of rendered.images) {
      const embedded = await rebuilt.embedJpg(image);
      const page = rebuilt.addPage([embedded.width, embedded.height]);
      page.drawImage(embedded, {
        x: 0,
        y: 0,
        width: embedded.width,
        height: embedded.height,
      });
    }
  } catch (cause) {
    return unreadable(cause);
  }

  const result = await verifyPages(rebuilt, pages.length);
  if (!result.ok) return result;

  const after = await extractPdfText({ bytes: result.outputs[0] as Uint8Array });
  if (after.ok) {
    const leaked = after.pages.some((page) => page.items.some((item) => matches(item.text)));
    if (leaked) return failed("redaction_leaked", "a matched value is still readable in the output, so the redaction was refused");
  }

  return {
    ok: true,
    verified: true,
    outputs: result.outputs,
    warnings: ["the pages were re-encoded as images so the hidden text is really gone; the PDF is no longer searchable"],
  };
};

const RUN = {
  merge,
  split,
  rotate,
  watermark,
  pageNumbers,
  repair,
  imagesToPdf,
  pdfToImages,
  deletePages,
  reorder,
  sign,
  batchStamp,
  compress,
  autoRename,
  pdfToJson,
  extractTablesBasic,
  extractImages,
  redactBasic,
} as const;

export const pdfEngine: Engine = {
  id: "pdf",
  supports: (capability) => capability.engine === "pdf" && OPS.includes(capability.op as (typeof OPS)[number]),
  execute: async ({ capability, order, signal }) => {
    const run: ((order: Order, signal?: AbortSignal) => Promise<EngineResult>) | undefined =
      RUN[capability.op as keyof typeof RUN];
    if (!run) {
      return failed("unsupported_op", `the pdf engine does not implement ${capability.op ?? "this op"} yet`);
    }
    return run(order, signal);
  },
};
