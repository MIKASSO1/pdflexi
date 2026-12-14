import {
  PDFArray,
  PDFDocument,
  PDFDict,
  PDFName,
  PDFNumber,
  PDFPage,
  PDFRawStream,
  PDFRef,
  type PDFFont,
  StandardFonts,
  decodePDFRawStream,
  degrees,
  EncryptedPDFError,
  rgb,
} from "pdf-lib";
import { PdfCryptoError, protectPdf, unlockPdf } from "./pdfCrypto.ts";
import { Encodings, Font as StandardFontMetrics, FontNames } from "@pdf-lib/standard-fonts";
import type { Engine, EngineResult, Order } from "../capabilities/contract.mjs";
import { renderPdfPagesToJpeg } from "./pdfPageRenderer.ts";
import pako from "pako";
import zlib from "node:zlib";

type PdfInput = { name?: string; bytes: Uint8Array };
type PageSelection = number[] | { from: number; to: number };

const hasEncryptionDictionary = (bytes: Uint8Array): boolean =>
  /\/Encrypt\s+\d+\s+\d+\s+R/.test(new TextDecoder("latin1").decode(bytes));

// pdf-lib warns on its own channel ("Trying to parse invalid object") before it throws on a
// file whose cross-reference table is missing, so a truncated file is refused here instead of
// being handed to the parser.
const completePdfOrNull = (bytes: Uint8Array): Error | null => {
  const text = new TextDecoder("latin1").decode(bytes);
  if (!text.slice(0, 1024).includes("%PDF-")) return new Error("the file does not start with a PDF header");
  if (!/startxref\s+\d+/.test(text.slice(Math.max(0, text.length - 2048)))) {
    return new Error("the file is not a complete PDF: its cross-reference table is missing");
  }
  return null;
};

const loadPdf = (bytes: Uint8Array, options?: Parameters<typeof PDFDocument.load>[1]) => {
  const broken = completePdfOrNull(bytes);
  if (broken) return Promise.reject(broken);
  return hasEncryptionDictionary(bytes) ? Promise.reject(new EncryptedPDFError()) : PDFDocument.load(bytes, options);
};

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
  "compress",
  "protect",
  "unlock",
  "editText",
  "pdfToJson",
  "autoRename",
  "extractImages",
  "extractTablesBasic",
  "batchStamp",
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
  const check = await loadPdf(bytes);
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
      const source = await loadPdf(file.bytes);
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
    source = await loadPdf(file.bytes);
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
    doc = await loadPdf(file.bytes);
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
  const check = await loadPdf(bytes);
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
    doc = await loadPdf(file.bytes);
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
    doc = await loadPdf(file.bytes);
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
    doc = await loadPdf(file.bytes);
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
  const check = await loadPdf(bytes);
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
const PASSWORD_MAX = 128;
// The signing date is set when the run starts, so a signature states when it was made.
const SIGN_DATE = new Date().toLocaleDateString("en-GB", { year: "numeric", month: "short", day: "numeric" });

const clamp01 = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;

const freshCopy = (original: Uint8Array, current: Uint8Array): boolean =>
  original.length === current.length && original.every((byte, index) => byte === current[index]);

const messageOfCause = (cause: unknown, fallback: string): string =>
  cause instanceof Error ? cause.message : fallback;

const loadOrFail = async (bytes: Uint8Array): Promise<PDFDocument | EngineResult> => {
  try {
    return await loadPdf(bytes);
  } catch (cause) {
    return unreadable(cause);
  }
};

// Read from order.params.pages, one page list or a {from,to} range.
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
  if (wanted.length !== total || unique.size !== total || wanted.some((page) => page < 1 || page > total)) {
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
  const widths = (await loadPdf(check.outputs[0] as Uint8Array)).getPages().map((page) => page.getWidth());
  const expected = wanted.map((page) => doc.getPage(page - 1).getWidth());
  if (widths.some((width, index) => Math.abs(width - expected[index]) > 0.01)) {
    return failed("order_mismatch", "the rebuilt document did not keep the requested page order");
  }
  return check;
};

// A visible text signature on one page (the last by default), drawn with a built-in font
// so signing never needs a network font or an AI call.
const sign = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "sign");
  if ("ok" in file) return file;

  const raw = order.params?.signature;
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text.length === 0 || text.length > SIGN_LIMIT) {
    return failed("invalid_text", `a signature needs 1 to ${SIGN_LIMIT} characters`);
  }
  if (typeof order.params?.x !== "undefined" && typeof order.params?.x !== "number") {
    return failed("invalid_position", "x must be a number between 0 and 1 (share of the page width)");
  }
  if (typeof order.params?.y !== "undefined" && typeof order.params?.y !== "number") {
    return failed("invalid_position", "y must be a number between 0 and 1 (share of the page height)");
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

  // The name on its own line, and the signing date under it, both drawn as text so the
  // result is visible and verifiable without any image or AI step.
  const size = Math.max(14, Math.round(page.getHeight() * 0.03));
  const width = Math.max(
    font.widthOfTextAtSize(text, size),
    font.widthOfTextAtSize(SIGN_DATE, Math.round(size * 0.75)),
  );
  const x = clamp01(order.params?.x, 0.55) * page.getWidth();
  const y = clamp01(order.params?.y, 0.12) * page.getHeight();
  try {
    page.drawText(text, {
      x: Math.min(x, Math.max(0, page.getWidth() - width - 4)),
      y: Math.min(y + size, Math.max(0, page.getHeight() - size - 4)),
      size,
      font,
      color: rgb(0.05, 0.05, 0.45),
    });
    page.drawText(SIGN_DATE, {
      x: Math.min(x, Math.max(0, page.getWidth() - width - 4)),
      y: Math.min(y, Math.max(0, page.getHeight() - size * 2 - 8)),
      size: Math.round(size * 0.75),
      font,
      color: rgb(0.15, 0.15, 0.15),
    });
  } catch (cause) {
    return failed(
      "unencodable_text",
      messageOfCause(cause, "the signature text cannot be drawn with the built-in font"),
    );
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

// pdf-lib rewrites the structure (object streams, compacted xref) but keeps embedded
// images byte for byte, so this never claims an image-quality win it did not make.
const compress = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "compress");
  if ("ok" in file) return file;

  const level = order.params?.level;
  const mode = level === "low" || level === "high" ? level : "medium";
  const deflateLevel = mode === "low" ? 6 : 9;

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

  // Recompress every embedded FlateDecode stream (images, content streams) at the level
  // the run asks for: producers often ship level 1-6, level 9 with stripped metadata
  // usually wins real bytes. The old stream is unregistered so the file does not keep
  // both copies. DCTDecode (JPEG) bytes pass untouched.
  let recompressed = 0;
  const seen = new Set<string>();
  for (const pageObj of doc.getPages()) {
    for (const dict of [pageObj.node.Resources?.(), pageObj.node]) {
      if (!(dict instanceof PDFDict)) continue;
      const xoDict = dict.get(PDFName.of("XObject"));
      const xo = xoDict instanceof PDFDict ? xoDict : doc.context.lookup(xoDict) ?? undefined;
      if (!(xo instanceof PDFDict)) continue;
      for (const [name, value] of xo.entries()) {
        const key = `${name.toString()}@${pageObj.ref.toString()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const stream = value instanceof PDFRawStream ? value : doc.context.lookup(value);
        if (!(stream instanceof PDFRawStream)) continue;
        const streamDict = stream.dict;
        const filter = streamDict.get(PDFName.of("Filter"))?.toString?.();
        if (filter !== "/FlateDecode") continue;
        let decoded: Uint8Array;
        try {
          decoded = new Uint8Array(zlib.inflateSync(Buffer.from(stream.contents)));
        } catch {
          continue;
        }
        const packed = pako.deflate(decoded, { level: deflateLevel });
        if (packed.length >= stream.contents.length) continue;
        const replacement = doc.context.stream(packed, {
          Type: streamDict.get(PDFName.of("Type")),
          Subtype: streamDict.get(PDFName.of("Subtype")),
          Width: streamDict.get(PDFName.of("Width")),
          Height: streamDict.get(PDFName.of("Height")),
          ColorSpace: streamDict.get(PDFName.of("ColorSpace")),
          BitsPerComponent: streamDict.get(PDFName.of("BitsPerComponent")),
          Filter: "FlateDecode",
        });
        const oldRef = value;
        xo.set(name, doc.context.register(replacement));
        if (oldRef instanceof PDFRef) doc.context.delete(oldRef);
        recompressed += 1;
      }
    }
  }

  const bytes = await doc.save({ useObjectStreams: true });
  if (bytes.length === 0) return failed("empty_output", "the compressed document came back empty");

  const check = await loadPdf(bytes);
  if (check.getPageCount() !== total) {
    return failed("page_count_mismatch", `the output has ${check.getPageCount()} pages, expected ${total}`);
  }

  const warnings = recompressed > 0
    ? [`${recompressed} compressed stream${recompressed === 1 ? "" : "s"} recompressed at level ${deflateLevel}`]
    : ["no embedded stream could be recompressed: the structure rewrite is all that changed"];
  if (bytes.length >= file.bytes.length) {
    warnings.push("this file was already compact: the rewrite did not make it smaller");
  } else {
    const saved = Math.round((1 - bytes.length / file.bytes.length) * 100);
    warnings.push(`${saved}% smaller than the input`);
  }
  return { ok: true, verified: true, outputs: [bytes], warnings };
};

const cryptoFailed = (cause: unknown): EngineResult =>
  cause instanceof PdfCryptoError ? failed(cause.code, cause.message) : unreadable(cause);

const passwordOf = (order: Order): string | EngineResult => {
  const raw = order.params?.password;
  const password = typeof raw === "string" ? raw : "";
  if (password.length < 1 || password.length > PASSWORD_MAX) {
    return failed("invalid_password", `a password needs 1 to ${PASSWORD_MAX} characters`);
  }
  return password;
};

const protect = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "protect");
  if ("ok" in file) return file;
  const password = passwordOf(order);
  if (typeof password !== "string") return password;

  // The owner password controls rights and defaults to the opening password; a separate
  // ownerPassword in the order keeps the two apart.
  const rawOwner = order.params?.ownerPassword;
  const ownerPassword = typeof rawOwner === "string" && rawOwner.length > 0 ? rawOwner : password;
  if (ownerPassword.length > PASSWORD_MAX) {
    return failed("invalid_password", `an owner password needs 1 to ${PASSWORD_MAX} characters`);
  }

  try {
    const { bytes, warnings } = await protectPdf(file.bytes, { password, ownerPassword });
    return {
      ok: true,
      verified: true,
      outputs: [bytes],
      warnings: [
        ...warnings,
        "AES-256 needs a recent viewer; keep an unprotected copy before locking a file you may need to edit",
      ],
    };
  } catch (cause) {
    return cryptoFailed(cause);
  }
};

// The password work itself lives in pdfCrypto.ts, next to the encryption-capable library
// it needs; this side only validates the order and reports what came back.
const unlock = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "unlock");
  if ("ok" in file) return file;
  const password = passwordOf(order);
  if (typeof password !== "string") return password;

  try {
    const { bytes, keptTrees, leftBehind } = await unlockPdf(file.bytes, password);
    return {
      ok: true,
      verified: true,
      outputs: [bytes],
      warnings: [
        "only use this on a file you are allowed to open: it removes the password, it does not guess it",
        ...(keptTrees.length > 0 ? [`copied with the pages: ${keptTrees.join(", ")}`] : []),
        ...(leftBehind.length > 0
          ? [`this PDF had none of ${leftBehind.join(", ")}, so nothing document-level was carried over`]
          : []),
      ],
    };
  } catch (cause) {
    return cryptoFailed(cause);
  }
};

// ---------------------------------------------------------------------------
// edit-text — deterministic find and replace inside text-showing strings.
//
// It rewrites the literal and hex strings that feed Tj, TJ, ' and " in the
// page's content streams, so the old text leaves the text layer instead of being
// covered by a patch. It does not reflow, restyle or re-encode a font: the glyphs
// keep their font and position, and a string that is not there in one piece is
// reported, never approximated.
// ---------------------------------------------------------------------------

type ContentToken = {
  type: "string" | "word" | "other";
  start: number;
  end: number;
  hex?: boolean;
  bytes?: Uint8Array;
  word?: string;
};

type TextString = { start: number; end: number; hex: boolean; bytes: Uint8Array };

const PDF_WHITESPACE = new Set([0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]);
const PDF_DELIMITERS = new Set([0x28, 0x29, 0x3c, 0x3e, 0x5b, 0x5d, 0x7b, 0x7d, 0x2f, 0x25]);
const TEXT_OPERATORS = new Set(["Tj", "TJ", "'", "\""]);
const LITERAL_ESCAPES: Record<number, number> = {
  0x6e: 0x0a,
  0x72: 0x0d,
  0x74: 0x09,
  0x62: 0x08,
  0x66: 0x0c,
};

const latin1Of = (bytes: Uint8Array): string => {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
};

const concatBytes = (parts: Uint8Array[]): Uint8Array => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

const tokenizeContent = (stream: Uint8Array): ContentToken[] => {
  const tokens: ContentToken[] = [];
  let index = 0;
  while (index < stream.length) {
    const byte = stream[index];
    if (PDF_WHITESPACE.has(byte)) {
      index += 1;
      continue;
    }
    if (byte === 0x25) {
      while (index < stream.length && stream[index] !== 0x0a && stream[index] !== 0x0d) index += 1;
      continue;
    }
    if (byte === 0x28) {
      const start = index;
      const bytes: number[] = [];
      let depth = 0;
      index += 1;
      while (index < stream.length) {
        const current = stream[index];
        if (current === 0x5c) {
          const next = stream[index + 1];
          if (next in LITERAL_ESCAPES) {
            bytes.push(LITERAL_ESCAPES[next]);
            index += 2;
            continue;
          }
          if (next === 0x0d && stream[index + 2] === 0x0a) {
            index += 3;
            continue;
          }
          if (next === 0x0a || next === 0x0d) {
            index += 2;
            continue;
          }
          if (next >= 0x30 && next <= 0x37) {
            let octal = 0;
            let digits = 0;
            index += 1;
            while (digits < 3 && index < stream.length && stream[index] >= 0x30 && stream[index] <= 0x37) {
              octal = octal * 8 + (stream[index] - 0x30);
              index += 1;
              digits += 1;
            }
            bytes.push(octal & 0xff);
            continue;
          }
          bytes.push(next);
          index += 2;
          continue;
        }
        if (current === 0x28) {
          depth += 1;
          bytes.push(current);
          index += 1;
          continue;
        }
        if (current === 0x29) {
          if (depth === 0) {
            index += 1;
            break;
          }
          depth -= 1;
          bytes.push(current);
          index += 1;
          continue;
        }
        if (current === 0x0d) {
          bytes.push(0x0a);
          index += 1;
          if (stream[index] === 0x0a) index += 1;
          continue;
        }
        bytes.push(current);
        index += 1;
      }
      tokens.push({ type: "string", start, end: index, hex: false, bytes: Uint8Array.from(bytes) });
      continue;
    }
    if (byte === 0x3c && stream[index + 1] !== 0x3c) {
      const start = index;
      const bytes: number[] = [];
      let high = -1;
      index += 1;
      while (index < stream.length && stream[index] !== 0x3e) {
        const current = stream[index];
        const value =
          current >= 0x30 && current <= 0x39
            ? current - 0x30
            : current >= 0x41 && current <= 0x46
              ? current - 0x37
              : current >= 0x61 && current <= 0x66
                ? current - 0x57
                : -1;
        index += 1;
        if (value < 0) continue;
        if (high < 0) high = value;
        else {
          bytes.push(high * 16 + value);
          high = -1;
        }
      }
      if (high >= 0) bytes.push(high * 16);
      if (index < stream.length) index += 1;
      tokens.push({ type: "string", start, end: index, hex: true, bytes: Uint8Array.from(bytes) });
      continue;
    }
    if ((byte === 0x3c || byte === 0x3e) && stream[index + 1] === byte) {
      tokens.push({ type: "other", start: index, end: index + 2 });
      index += 2;
      continue;
    }
    if (PDF_DELIMITERS.has(byte)) {
      tokens.push({ type: "other", start: index, end: index + 1 });
      index += 1;
      continue;
    }
    const start = index;
    while (index < stream.length && !PDF_WHITESPACE.has(stream[index]) && !PDF_DELIMITERS.has(stream[index])) {
      index += 1;
    }
    tokens.push({ type: "word", start, end: index, hex: false });
  }
  for (const token of tokens) {
    if (token.type === "word") token.word = latin1Of(stream.subarray(token.start, token.end));
  }
  return tokens;
};

// Only the strings that are operands of a text-showing operator are text; the
// same bytes elsewhere in the stream are graphics data and are left alone.
const textStringsOf = (stream: Uint8Array): TextString[] => {
  const marked: TextString[] = [];
  let operands: ContentToken[] = [];
  for (const token of tokenizeContent(stream)) {
    if (token.type !== "word") {
      operands.push(token);
      continue;
    }
    if (token.word && TEXT_OPERATORS.has(token.word)) {
      const strings = operands.filter(
        (operand): operand is ContentToken & { bytes: Uint8Array } =>
          operand.type === "string" && operand.bytes !== undefined,
      );
      if (token.word === "TJ") {
        for (const entry of strings) {
          marked.push({ start: entry.start, end: entry.end, hex: entry.hex === true, bytes: entry.bytes });
        }
      } else if (strings.length > 0) {
        const entry = strings[strings.length - 1];
        marked.push({ start: entry.start, end: entry.end, hex: entry.hex === true, bytes: entry.bytes });
      }
    }
    operands = [];
  }
  return marked;
};

const decodeTextBytes = (bytes: Uint8Array): { text: string; wide: boolean } => {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let text = "";
    for (let index = 2; index + 1 < bytes.length; index += 2) {
      text += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
    }
    return { text, wide: true };
  }
  return { text: latin1Of(bytes), wide: false };
};

const fitsEncoding = (text: string, wide: boolean): boolean => {
  if (wide) return true;
  for (const character of text) if (character.charCodeAt(0) > 0xff) return false;
  return true;
};

const encodeTextBytes = (text: string, wide: boolean): Uint8Array => {
  if (!wide) {
    const out = new Uint8Array(text.length);
    for (let index = 0; index < text.length; index += 1) out[index] = text.charCodeAt(index);
    return out;
  }
  const out = new Uint8Array(2 + text.length * 2);
  out[0] = 0xfe;
  out[1] = 0xff;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    out[2 + index * 2] = code >> 8;
    out[3 + index * 2] = code & 0xff;
  }
  return out;
};

const literalToken = (bytes: Uint8Array): Uint8Array => {
  const parts: number[] = [0x28];
  for (const byte of bytes) {
    if (byte === 0x5c || byte === 0x28 || byte === 0x29) {
      parts.push(0x5c, byte);
    } else if (byte < 0x20 || byte > 0x7e) {
      parts.push(0x5c, 0x30 + ((byte >> 6) & 0x07), 0x30 + ((byte >> 3) & 0x07), 0x30 + (byte & 0x07));
    } else {
      parts.push(byte);
    }
  }
  parts.push(0x29);
  return Uint8Array.from(parts);
};

const hexToken = (bytes: Uint8Array): Uint8Array => {
  const digits = "0123456789abcdef";
  const parts: number[] = [0x3c];
  for (const byte of bytes) parts.push(digits.charCodeAt(byte >> 4), digits.charCodeAt(byte & 0x0f));
  parts.push(0x3e);
  return Uint8Array.from(parts);
};

const replaceInContent = (
  stream: Uint8Array,
  find: string,
  replace: string,
): { bytes: Uint8Array; count: number; refused: boolean } => {
  const strings = textStringsOf(stream);
  const hits: { entry: TextString; next: Uint8Array }[] = [];
  let refused = false;
  for (const entry of strings) {
    const { text, wide } = decodeTextBytes(entry.bytes);
    if (!text.includes(find)) continue;
    if (!fitsEncoding(replace, wide)) {
      refused = true;
      continue;
    }
    hits.push({ entry, next: encodeTextBytes(text.split(find).join(replace), wide) });
  }
  if (refused || hits.length === 0) return { bytes: stream, count: 0, refused };
  const parts: Uint8Array[] = [];
  let cursor = 0;
  for (const hit of hits) {
    parts.push(stream.subarray(cursor, hit.entry.start));
    parts.push(hit.entry.hex ? hexToken(hit.next) : literalToken(hit.next));
    cursor = hit.entry.end;
  }
  parts.push(stream.subarray(cursor));
  return { bytes: concatBytes(parts), count: hits.length, refused: false };
};

const decodedContents = (doc: PDFDocument, page: PDFPage): Uint8Array | null | "unsupported" => {
  const contents = page.node.Contents();
  if (!contents) return null;
  const entries = contents instanceof PDFArray ? contents.asArray() : [contents];
  const parts: Uint8Array[] = [];
  for (const entry of entries) {
    const object = entry instanceof PDFRef ? doc.context.lookup(entry) : entry;
    if (!(object instanceof PDFRawStream)) return "unsupported";
    try {
      parts.push(decodePDFRawStream(object).decode());
    } catch {
      return "unsupported";
    }
  }
  if (parts.length === 0) return null;
  return concatBytes(parts.flatMap((part, index) => (index === 0 ? [part] : [new Uint8Array([0x0a]), part])));
};

type PdfjsTextItem = {
  str?: string;
  transform?: number[];
  width?: number;
  height?: number;
  fontName?: string;
  hasEOL?: boolean;
};
type PdfjsTextPage = {
  getTextContent(): Promise<{
    items: PdfjsTextItem[];
    styles?: Record<string, { fontFamily?: string }>;
  }>;
};
type PdfjsTextDocument = {
  numPages: number;
  getPage(page: number): Promise<PdfjsTextPage>;
  destroy(): Promise<void>;
};
type PdfjsTextModule = { getDocument(options: unknown): { promise: Promise<PdfjsTextDocument> } };

let textPdfjs: Promise<PdfjsTextModule> | null = null;

const loadTextPdfjs = (): Promise<PdfjsTextModule> => {
  textPdfjs ??= (async () => {
    if (typeof window === "undefined") {
      const legacy = ["pdfjs-dist", "legacy", "build", "pdf.mjs"].join("/");
      return (await import(/* @vite-ignore */ legacy)) as PdfjsTextModule;
    }
    return (await import("pdfjs-dist")) as PdfjsTextModule;
  })();
  return textPdfjs;
};

// pdf.js fetches standard-font data lazily while reading text. Left to itself that fetch
// is a race against the reader: reads usually finish first and only warn, but under load
// they reject and the verification step then reports a failure that has nothing to do with
// the edit. Point pdf.js at the same assets the renderer uses so there is nothing to fetch.
// `data` is always a copy: pdf.js is allowed to transfer its buffer, the input is not.
const pdfjsTextOptions = (bytes: Uint8Array) => ({
  data: bytes.slice(),
  isEvalSupported: false,
  useSystemFonts: false,
  disableFontFace: true,
  standardFontDataUrl:
    typeof window === "undefined" ? "node_modules/pdfjs-dist/standard_fonts/" : "/pdfjs/standard_fonts/",
  cMapUrl: typeof window === "undefined" ? "node_modules/pdfjs-dist/cmaps/" : "/pdfjs/cmaps/",
  cMapPacked: true,
});

// Read the edited pages back the way a reader sees them, not the way we wrote them.
const readBackText = async (
  bytes: Uint8Array,
  pageIndexes: number[],
): Promise<Array<{ tight: string; loose: string }> | null> => {
  let doc: PdfjsTextDocument | null = null;
  try {
    const pdfjs = await loadTextPdfjs();
    doc = await pdfjs.getDocument(pdfjsTextOptions(bytes)).promise;
    const texts: Array<{ tight: string; loose: string }> = [];
    for (const index of pageIndexes) {
      const page = await doc.getPage(index + 1);
      const content = await page.getTextContent();
      const items = content.items.map((item) => item.str ?? "");
      texts.push({ tight: items.join(""), loose: items.join(" ") });
    }
    return texts;
  } catch {
    return null;
  } finally {
    // A document left open keeps a worker and its font cache alive, so the next read in
    // the same process inherits whatever state the failed one left behind.
    await doc?.destroy().catch(() => undefined);
  }
};

export type PdfTextPage = { number: number; text: string };

// Plain text for the AI engine: the same pdf.js reader pdfToJson uses, joined per page.
// `limit` is a hard cap on how many pages are read, so a caller that will refuse a long
// document does not pay to read it, and a cut read is reported (`truncated`) instead of
// being used as if it were the whole document.
export const readPdfText = async (
  bytes: Uint8Array,
  options?: { limit?: number; pages?: number[]; what?: string },
): Promise<
  | { ok: true; total: number; truncated: boolean; pages: PdfTextPage[] }
  | { ok: false; code: "unreadable_pdf" | "invalid_pages"; message: string }
> => {
  const limit = options?.limit ?? Infinity;
  const chosen = options?.pages;
  let doc: PdfjsTextDocument | null = null;
  try {
    const pdfjs = await loadTextPdfjs();
    doc = await pdfjs.getDocument(pdfjsTextOptions(bytes)).promise;
    const total = doc.numPages;
    const pages: PdfTextPage[] = [];
    // A named page list is read exactly as named: the caller asked for those pages, so a
    // page that does not exist is refused instead of being dropped from the list.
    const indexes =
      chosen === undefined
        ? Array.from({ length: Math.min(total, limit) }, (_, index) => index + 1)
        : [...new Set(chosen)].sort((left, right) => left - right);
    if (chosen !== undefined) {
      const outside = indexes.filter((number) => number < 1 || number > total);
      if (outside.length > 0) {
        return {
          ok: false,
          code: "invalid_pages",
          message: `page ${outside.join(", ")} does not exist in a ${total}-page PDF`,
        };
      }
    }
    for (const pageNumber of indexes) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => (item.str ?? "").trim())
        .filter((part) => part.length > 0)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      pages.push({ number: pageNumber, text });
    }
    return { ok: true, total, truncated: chosen === undefined && total > limit, pages };
  } catch (cause) {
    if (cause instanceof Error && cause.name === "PasswordException") {
      return {
        ok: false,
        code: "unreadable_pdf",
        message:
          "this PDF is password-protected, so its text cannot be read; unlock it first and export the unlocked copy",
      };
    }
    return {
      ok: false,
      code: "unreadable_pdf",
      message: `this PDF's text cannot be read (a scan, or a damaged file), so no ${options?.what ?? "output"} was written`,
    };
  } finally {
    // Same rule as the edit-text read-back: a document left open keeps a worker and its
    // font cache alive, and the next read inherits whatever state the failed one left.
    await doc?.destroy().catch(() => undefined);
  }
};

const editText = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "edit-text");
  if ("ok" in file) return file;

  const find = typeof order.params?.find === "string" ? order.params.find : "";
  const replace = typeof order.params?.replace === "string" ? order.params.replace : undefined;
  if (find.trim().length === 0) {
    return failed("invalid_param", "edit-text needs the exact text to find");
  }
  if (replace === undefined || replace.length === 0) {
    return failed(
      "invalid_param",
      "edit-text needs a replacement of at least one character; removing text is its own operation, not an empty replacement",
    );
  }

  let doc: PDFDocument;
  try {
    doc = await loadPdf(file.bytes.slice());
  } catch (cause) {
    return unreadable(cause);
  }

  const total = doc.getPageCount();
  const selection = selectionOf(order.params?.pages);
  const indexes = selection ? indexesOf(selection, total) : Array.from({ length: total }, (_, index) => index);
  if (indexes.length === 0) {
    return failed("invalid_pages", `none of the chosen pages exist in a ${total}-page PDF`);
  }

  const edited: number[] = [];
  let replacements = 0;

  for (const index of indexes) {
    const decoded = decodedContents(doc, doc.getPage(index));
    if (decoded === "unsupported") {
      return failed(
        "unsupported_content",
        `page ${index + 1} has a content stream this build cannot rewrite, so nothing was written`,
      );
    }
    if (decoded === null) continue;
    const result = replaceInContent(decoded, find, replace);
    if (result.refused) {
      return failed(
        "unsupported_encoding",
        `page ${index + 1} stores its text in an encoding that cannot hold the replacement, so nothing was written`,
      );
    }
    if (result.count === 0) continue;
    const stream = doc.context.flateStream(result.bytes);
    doc.getPage(index).node.set(PDFName.of("Contents"), doc.context.register(stream));
    edited.push(index + 1);
    replacements += result.count;
  }

  if (replacements === 0) {
    return failed(
      "text_not_found",
      `"${find}" was not found as one piece of text on any chosen page; this build does not guess across split text runs`,
    );
  }

  const bytes = await doc.save();
  const readBack = await readBackText(
    bytes,
    edited.map((page) => page - 1),
  );
  if (!readBack) {
    return failed("edit_failed", "the edited PDF could not be reopened to check the change");
  }
  const stillThere = edited.filter((_page, position) => {
    const text = readBack[position];
    return text.tight.includes(find) || text.loose.includes(find);
  });
  if (stillThere.length > 0) {
    return failed("edit_failed", `the old text is still readable on page ${stillThere.join(", ")}, so no file was written`);
  }
  if (replace.length > 0) {
    const missing = edited.filter((_page, position) => {
      const text = readBack[position];
      return !text.tight.includes(replace) && !text.loose.includes(replace);
    });
    if (missing.length > 0) {
      return failed("edit_failed", `the replacement is not readable on page ${missing.join(", ")}, so no file was written`);
    }
  }

  const untouched = indexes.length - edited.length;
  return {
    ok: true,
    verified: true,
    outputs: [bytes],
    warnings: [
      `${replacements} piece${replacements === 1 ? "" : "s"} of text replaced on page ${edited.join(", ")}; each was rewritten in place, so its font and position stay as they were`,
      ...(untouched > 0
        ? [`"${find}" was not on ${untouched} chosen page${untouched === 1 ? "" : "s"}; ${untouched === 1 ? "it was" : "they were"} left untouched`]
        : []),
    ],
  };
};

const PDF_TO_JSON_SCHEMA = "pdf-to-json/1";

const roundThousandth = (value: number): number => Math.round(value * 1000) / 1000;

type JsonItem = { text: string; x: number; y: number; width: number; height: number };

type JsonPage = {
  number: number;
  width: number;
  height: number;
  rotation: number;
  items: JsonItem[];
  text: string;
};

// Reading order as pdf.js sees it: an item that ends its line starts a new line, two items
// on the same line are one space apart. Nothing is re-ordered or dropped.
const pageTextOf = (items: JsonItem[], endsLine: boolean[]): string => {
  let text = "";
  let previousEndedLine = false;
  for (const [position, item] of items.entries()) {
    if (text.length > 0) text += previousEndedLine ? "\n" : " ";
    text += item.text;
    previousEndedLine = endsLine[position] === true;
  }
  return text;
};

const metadataOf = (
  doc: PDFDocument,
): Record<string, string | null> => {
  const text = (read: () => string | undefined): string | null => {
    try {
      const value = read();
      return typeof value === "string" && value.length > 0 ? value : null;
    } catch {
      return null;
    }
  };
  const date = (read: () => Date | undefined): string | null => {
    try {
      const value = read();
      return value instanceof Date && !Number.isNaN(value.getTime()) ? value.toISOString() : null;
    } catch {
      return null;
    }
  };
  const keywords = ((): string | null => {
    try {
      const value = doc.getKeywords();
      return Array.isArray(value) && value.length > 0 ? value.join(", ") : null;
    } catch {
      return null;
    }
  })();
  return {
    title: text(() => doc.getTitle()),
    author: text(() => doc.getAuthor()),
    subject: text(() => doc.getSubject()),
    keywords,
    creator: text(() => doc.getCreator()),
    producer: text(() => doc.getProducer()),
    creationDate: date(() => doc.getCreationDate()),
    modificationDate: date(() => doc.getModificationDate()),
  };
};

// The JSON we hand back is the one we read: if a page lost items or text on the way through
// JSON.stringify, nothing is returned. This checks the emitted bytes, not the object.
const verifyJsonPages = (bytes: Uint8Array, pages: JsonPage[], total: number): string | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return "the JSON document could not be read back, so nothing was written";
  }
  const document = parsed as { schema?: unknown; source?: { pages?: unknown }; pages?: unknown };
  if (document.schema !== PDF_TO_JSON_SCHEMA) {
    return "the JSON document went out without its schema marker, so nothing was written";
  }
  if (document.source?.pages !== total) {
    return `the JSON document reports the wrong page count for this ${total}-page PDF, so nothing was written`;
  }
  if (!Array.isArray(document.pages) || document.pages.length !== pages.length) {
    return "the JSON document lost a page on the way out, so nothing was written";
  }
  for (const [position, page] of pages.entries()) {
    const emitted = document.pages[position] as { number?: unknown; items?: unknown; text?: unknown };
    if (
      emitted.number !== page.number ||
      !Array.isArray(emitted.items) ||
      emitted.items.length !== page.items.length ||
      emitted.text !== page.text
    ) {
      return `page ${page.number} did not survive the JSON write, so nothing was written`;
    }
  }
  return null;
};

const pdfToJson = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "pdf-to-json");
  if ("ok" in file) return file;

  // Load a copy: the source file is read, never rewritten. `updateMetadata: false` keeps
  // pdf-lib from stamping the current clock over the file's own modification date: the
  // JSON must report what the file says, and two runs must agree.
  let doc: PDFDocument;
  try {
    doc = await loadPdf(file.bytes.slice(), { updateMetadata: false });
  } catch (cause) {
    return unreadable(cause);
  }

  const total = doc.getPageCount();
  const selection = selectionOf(order.params?.pages);
  const indexes = selection ? indexesOf(selection, total) : Array.from({ length: total }, (_, index) => index);
  if (indexes.length === 0) {
    return failed("invalid_pages", `none of the chosen pages exist in a ${total}-page PDF`);
  }

  const pages: JsonPage[] = [];
  let textDoc: PdfjsTextDocument | null = null;
  try {
    const pdfjs = await loadTextPdfjs();
    textDoc = await pdfjs.getDocument(pdfjsTextOptions(file.bytes)).promise;
    for (const index of indexes) {
      const page = doc.getPage(index);
      const size = page.getSize();
      const detail = await textDoc.getPage(index + 1);
      const content = await detail.getTextContent();
      const items: JsonItem[] = [];
      const endsLine: boolean[] = [];
      for (const item of content.items) {
        const text = (item.str ?? "").trim();
        if (text.length === 0) continue;
        const transform = item.transform ?? [];
        items.push({
          text,
          x: roundThousandth(transform[4] ?? 0),
          y: roundThousandth(transform[5] ?? 0),
          width: roundThousandth(item.width ?? 0),
          height: roundThousandth(item.height ?? 0),
        });
        endsLine.push(item.hasEOL === true);
      }
      pages.push({
        number: index + 1,
        width: roundThousandth(size.width),
        height: roundThousandth(size.height),
        rotation: ((page.getRotation().angle % 360) + 360) % 360,
        items,
        text: pageTextOf(items, endsLine),
      });
    }
  } catch (cause) {
    if (cause instanceof Error && cause.name === "PasswordException") {
      return failed(
        "unreadable_pdf",
        "this PDF is password-protected, so its text cannot be read; unlock it first and export the unlocked copy",
      );
    }
    return unreadable(cause);
  } finally {
    // Same rule as the edit-text read-back: a document left open keeps a worker and its
    // font cache alive, and the next read inherits whatever state the failed one left.
    await textDoc?.destroy().catch(() => undefined);
  }

  const withText = pages.filter((page) => page.items.length > 0);
  if (withText.length === 0) {
    return failed(
      "unsupported_encoding",
      `this ${total}-page PDF has no readable text layer on the chosen page${pages.length === 1 ? "" : "s"} (a scan has none); this build does not OCR, so no JSON was written`,
    );
  }

  const payload = {
    schema: PDF_TO_JSON_SCHEMA,
    source: {
      name: typeof file.name === "string" && file.name.length > 0 ? file.name : null,
      bytes: file.bytes.length,
      pages: total,
    },
    metadata: metadataOf(doc),
    pages,
  };
  const bytes = new TextEncoder().encode(`${JSON.stringify(payload, null, 2)}\n`);
  const problem = verifyJsonPages(bytes, pages, total);
  if (problem) return failed("json_invalid", problem);

  const itemCount = pages.reduce((count, page) => count + page.items.length, 0);
  const emptyPages = pages.filter((page) => page.items.length === 0).map((page) => page.number);
  return {
    ok: true,
    verified: true,
    outputs: [bytes],
    warnings: [
      `${itemCount} text item${itemCount === 1 ? "" : "s"} from ${pages.length} page${pages.length === 1 ? "" : "s"}; positions are PDF points measured from the page's bottom-left corner, before rotation`,
      ...(emptyPages.length > 0
        ? [`page ${emptyPages.join(", ")} has no text layer; ${emptyPages.length === 1 ? "it is" : "they are"} listed with empty items rather than guessed at`]
        : []),
    ],
  };
};

// Auto rename has no document to hand back: the bytes are the caller's own file, unchanged,
// and the only new thing is the name. Returning both together means a caller never has to
// read the file again to save it under the derived name.
export type PdfRenameOutput = { name: string; bytes: Uint8Array };

const RENAME_STEM_LIMIT = 80;
// How many pages a title-less file is read for a first line. A cover page can be a scan,
// so a few pages are worth looking at; a whole 500-page document for a file name is not.
const RENAME_SCAN_PAGES = 10;
// Every character a file name cannot carry on the platforms the app runs on, plus the
// control characters. The `/g` copy is for replacing; the plain copy is for `test`, so a
// check never depends on where the last replacement stopped.
const RENAME_ILLEGAL = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;
const RENAME_ILLEGAL_TEST = /[<>:"/\\|?*\u0000-\u001f\u007f]/;

type CleanName = { stem: string; clipped: boolean };

// A name a filesystem, a ZIP and a download header all accept: normalized, with the
// characters they refuse replaced, whitespace collapsed, no edge dots (a leading dot hides
// the file, a trailing one names nothing on Windows) and a fixed length.
const cleanNameStem = (raw: string): CleanName => {
  const collapsed = (raw ?? "")
    .normalize("NFKC")
    .replace(RENAME_ILLEGAL, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[. ]+/, "")
    .replace(/[. ]+$/, "");
  const points = Array.from(collapsed);
  const stem = points
    .slice(0, RENAME_STEM_LIMIT)
    .join("")
    .replace(/[. ]+$/, "");
  return { stem, clipped: points.length > RENAME_STEM_LIMIT };
};

// A stem a person would recognise as a name: two characters or more, with at least one
// letter or digit. "|", "..." and "12" are not names.
const isNameStem = (stem: string): boolean => Array.from(stem).length >= 2 && /[\p{L}\p{N}]/u.test(stem);

// The first line of the text layer with something in it, read the way a reader sees it.
// A file whose text layer cannot be read is not a refusal: the original name is still a
// name, so the search reports nothing found and the caller falls back.
const firstMeaningfulLine = async (
  bytes: Uint8Array,
  total: number,
): Promise<{ line: string; page: number } | { password: true } | null> => {
  let doc: PdfjsTextDocument | null = null;
  try {
    const pdfjs = await loadTextPdfjs();
    doc = await pdfjs.getDocument(pdfjsTextOptions(bytes)).promise;
    const last = Math.min(total, RENAME_SCAN_PAGES);
    for (let number = 1; number <= last; number += 1) {
      const page = await doc.getPage(number);
      const content = await page.getTextContent();
      let line = "";
      const lines: string[] = [];
      for (const item of content.items) {
        line += item.str ?? "";
        if (item.hasEOL === true) {
          lines.push(line);
          line = "";
        }
      }
      if (line.length > 0) lines.push(line);
      for (const candidate of lines) {
        const { stem } = cleanNameStem(candidate);
        if (isNameStem(stem)) return { line: stem, page: number };
      }
    }
    return null;
  } catch (cause) {
    if (cause instanceof Error && cause.name === "PasswordException") return { password: true };
    return null;
  } finally {
    // Same rule as edit-text and pdf-to-json: a document left open keeps a worker and its
    // font cache alive, and the next read inherits whatever state the failed one left.
    await doc?.destroy().catch(() => undefined);
  }
};

// The name the file arrived with, without its directory and without a .pdf extension.
const originalStem = (name: string | undefined): string =>
  ((name ?? "").split(/[\\/]/).pop() ?? "").replace(/\.pdf$/i, "");

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((value, index) => value === b[index]);

// The name is checked as a name, not trusted: every rule the clean-up applies is asserted
// again on the finished string, so a bug in the clean-up cannot hand out an unusable file.
const renameProblem = (name: string, stem: string): string | null => {
  if (!name.endsWith(".pdf")) return `the derived name "${name}" lost its .pdf extension, so nothing was renamed`;
  if (!isNameStem(stem)) return "the derived name has no letters or digits, so nothing was renamed";
  if (RENAME_ILLEGAL_TEST.test(name))
    return `the derived name "${name}" holds a character a file name cannot carry, so nothing was renamed`;
  if (Array.from(name).length > RENAME_STEM_LIMIT + 4)
    return `the derived name "${name}" is longer than ${RENAME_STEM_LIMIT} characters, so nothing was renamed`;
  if (cleanNameStem(stem).stem !== stem)
    return `the derived name "${name}" is not stable under a second clean-up pass, so nothing was renamed`;
  return null;
};

const autoRename = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "auto-rename");
  if ("ok" in file) return file;

  // The copy is what pdf-lib reads; the caller's buffer is never opened for writing.
  let doc: PDFDocument;
  try {
    doc = await loadPdf(file.bytes.slice(), { updateMetadata: false });
  } catch (cause) {
    return unreadable(cause);
  }
  const total = doc.getPageCount();
  if (total === 0) {
    return failed("empty_document", "this PDF has no pages, so there is nothing to name; no file was written");
  }

  let title = "";
  try {
    title = doc.getTitle() ?? "";
  } catch {
    title = "";
  }
  const fromTitle = cleanNameStem(title);
  let chosen: { stem: string; clipped: boolean; source: string } | null = isNameStem(fromTitle.stem)
    ? { ...fromTitle, source: "the PDF's title metadata" }
    : null;
  let textSearched = false;
  if (!chosen) {
    textSearched = true;
    const found = await firstMeaningfulLine(file.bytes, total);
    if (found && "password" in found) {
      return failed(
        "unreadable_pdf",
        "this PDF is password-protected, so its text cannot be read; unlock it first and rename the unlocked copy",
      );
    }
    if (found) {
      const cleaned = cleanNameStem(found.line);
      if (isNameStem(cleaned.stem)) {
        chosen = { ...cleaned, source: `the first line of text, on page ${found.page}` };
      }
    }
  }
  if (!chosen) {
    const cleaned = cleanNameStem(originalStem(file.name));
    if (isNameStem(cleaned.stem)) chosen = { ...cleaned, source: "the original file name" };
  }
  if (!chosen) {
    return failed(
      "no_name_derivable",
      "this PDF has no title, no usable line of text and no usable file name, so there is nothing to derive a name from; no file was written",
    );
  }

  const name = `${chosen.stem}.pdf`;
  const problem = renameProblem(name, chosen.stem);
  if (problem) return failed("invalid_name", problem);

  const bytes = file.bytes.slice();
  if (!sameBytes(file.bytes, bytes)) {
    return failed("input_mutated", "the bytes handed back do not match the input, so nothing was renamed");
  }

  const warnings = [`the name comes from ${chosen.source}`];
  if (chosen.clipped) warnings.push(`the name was shortened to ${RENAME_STEM_LIMIT} characters`);
  if (chosen.source === "the original file name" && textSearched) {
    const scanned = Math.min(total, RENAME_SCAN_PAGES);
    warnings.push(
      `no title and no readable line of text on the first ${scanned} page${scanned === 1 ? "" : "s"}, so the original file name was kept`,
    );
  }
  return { ok: true, verified: true, outputs: [{ name, bytes }], warnings };
};

// ---- extract-images -------------------------------------------------------
// The bytes written are the bytes stored in the PDF. A DCTDecode stream is a complete
// JPEG file and a JPXDecode stream a complete JPEG 2000 file, so both are copied as they
// are: no screenshot of the page, no second compression. A FlateDecode or LZWDecode
// bitmap is not a file but raw pixel samples, so it is wrapped in a PNG container around
// those same samples — the pixels are not resampled and the colours are not converted.

const IMAGE_FORMAT: Record<string, string> = { DCTDecode: "jpg", JPXDecode: "jp2" };
const IMAGE_MATCHERS: Record<string, number[]> = {
  jpg: JPEG_SIGNATURE,
  png: PNG_SIGNATURE,
  jp2: [0x00, 0x00, 0x00, 0x0c, 0x6a, 0x50, 0x20, 0x20],
};

const filtersOf = (dict: PDFDict): string[] => {
  const raw = dict.get(PDFName.of("Filter"));
  const entries = raw instanceof PDFArray ? raw.asArray() : raw ? [raw] : [];
  return entries
    .map((entry) => (entry instanceof PDFName ? entry.asString().replace(/^\//, "") : ""))
    .filter((name) => name.length > 0);
};

const numberIn = (dict: PDFDict, key: string): number | null => {
  const raw = dict.get(PDFName.of(key));
  return raw instanceof PDFNumber ? raw.asNumber() : null;
};

// PNG supports one or three channels; anything else (CMYK, Indexed, Lab) would have to
// be converted, and a conversion is a change to the stored image.
const colorChannelsOf = (doc: PDFDocument, dict: PDFDict): number | null => {
  const raw = dict.get(PDFName.of("ColorSpace"));
  const value = raw instanceof PDFRef ? doc.context.lookup(raw) : raw;
  if (value instanceof PDFName) {
    const name = value.asString().replace(/^\//, "");
    if (name === "DeviceGray" || name === "CalGray") return 1;
    if (name === "DeviceRGB" || name === "CalRGB") return 3;
    return null;
  }
  if (value instanceof PDFArray) {
    const [family, profileRef] = value.asArray();
    if (!(family instanceof PDFName) || family.asString() !== "/ICCBased" || !profileRef) return null;
    const profile = profileRef instanceof PDFRef ? doc.context.lookup(profileRef) : profileRef;
    if (!(profile instanceof PDFRawStream)) return null;
    const channels = numberIn(profile.dict, "N");
    return channels === 1 || channels === 3 ? channels : null;
  }
  return null;
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

const pngChunk = (type: string, data: Uint8Array): Uint8Array => {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  for (let index = 0; index < 4; index += 1) chunk[4 + index] = type.charCodeAt(index);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  return chunk;
};

const pngOf = (width: number, height: number, channels: number, samples: Uint8Array): Uint8Array => {
  const stride = width * channels;
  const raw = new Uint8Array((stride + 1) * height);
  for (let row = 0; row < height; row += 1) {
    // Filter byte 0 ("none"): the samples are stored exactly as the PDF holds them.
    raw.set(samples.subarray(row * stride, (row + 1) * stride), row * (stride + 1) + 1);
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 8;
  header[9] = channels === 1 ? 0 : 2;
  return concatBytes([
    new Uint8Array(PNG_SIGNATURE),
    pngChunk("IHDR", header),
    pngChunk("IDAT", new Uint8Array(zlib.deflateSync(raw, { level: 9 }))),
    pngChunk("IEND", new Uint8Array(0)),
  ]);
};

// Reads the PNG this file just wrote back to its samples: the check that the container
// carries the same pixels the PDF holds, not a picture that merely looks similar.
const pngSamplesOf = (bytes: Uint8Array): { width: number; height: number; channels: number; samples: Uint8Array } | null => {
  if (!PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let cursor = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const parts: Uint8Array[] = [];
  while (cursor + 8 <= bytes.length) {
    const length = view.getUint32(cursor);
    const type = String.fromCharCode(...bytes.subarray(cursor + 4, cursor + 8));
    const data = bytes.subarray(cursor + 8, cursor + 8 + length);
    if (type === "IHDR") {
      width = view.getUint32(cursor + 8);
      height = view.getUint32(cursor + 12);
      const colorType = data[9];
      if (data[8] !== 8 || (colorType !== 0 && colorType !== 2)) return null;
      channels = colorType === 0 ? 1 : 3;
    } else if (type === "IDAT") {
      parts.push(data);
    } else if (type === "IEND") {
      break;
    }
    cursor += 12 + length;
  }
  if (!width || !height || !channels) return null;
  let inflated: Uint8Array;
  try {
    inflated = new Uint8Array(zlib.inflateSync(Buffer.from(concatBytes(parts))));
  } catch {
    return null;
  }
  const stride = width * channels;
  if (inflated.length !== (stride + 1) * height) return null;
  const samples = new Uint8Array(stride * height);
  for (let row = 0; row < height; row += 1) {
    if (inflated[row * (stride + 1)] !== 0) return null;
    samples.set(inflated.subarray(row * (stride + 1) + 1, (row + 1) * (stride + 1)), row * stride);
  }
  return { width, height, channels, samples };
};

type ImagePayload = { bytes: Uint8Array; format: string } | { skip: string };

const imagePayload = (doc: PDFDocument, stream: PDFRawStream): ImagePayload => {
  const filters = filtersOf(stream.dict);
  const mask = stream.dict.lookup(PDFName.of("ImageMask"));
  if (mask instanceof PDFName && mask.asString() === "/true") {
    return { skip: "it is a stencil mask, not a picture" };
  }

  if (filters.length === 1 && IMAGE_FORMAT[filters[0]]) {
    const format = IMAGE_FORMAT[filters[0]];
    const bytes = stream.contents.slice();
    const prefix = IMAGE_MATCHERS[format];
    if (bytes.length < prefix.length || !prefix.every((byte, index) => bytes[index] === byte)) {
      return { skip: `its ${filters[0]} data is not a complete ${format.toUpperCase()} file` };
    }
    return { bytes, format };
  }
  if (filters.includes("DCTDecode") || filters.includes("JPXDecode")) {
    return { skip: `its ${filters.join(" + ")} data is wrapped in another filter, so it is not a file on its own` };
  }

  const bits = numberIn(stream.dict, "BitsPerComponent");
  const width = numberIn(stream.dict, "Width");
  const height = numberIn(stream.dict, "Height");
  if (bits !== 8 || width === null || height === null || width <= 0 || height <= 0) {
    return { skip: "it is not an 8-bit bitmap with a pixel size this build can write" };
  }
  const channels = colorChannelsOf(doc, stream.dict);
  if (!channels) return { skip: "its colour space would have to be converted to be written losslessly" };

  let samples: Uint8Array;
  try {
    samples = decodePDFRawStream(stream).decode();
  } catch {
    return { skip: "its pixel data could not be decoded" };
  }
  const expected = width * height * channels;
  if (samples.length !== expected) {
    return { skip: `its pixel data is ${samples.length} bytes where ${expected} were expected` };
  }
  return { bytes: pngOf(width, height, channels, samples), format: "png" };
};

type ImageSpot = { page: number; position: number; stream: PDFRawStream; ref: string };

// Images in the order a reader meets them: page by page, then in the order the page's
// XObject dictionary lists them. Form XObjects (a page that draws a form containing the
// pictures) are walked into, because the picture is still embedded in the page.
const imagesOnPage = (doc: PDFDocument, page: PDFPage): ImageSpot[] => {
  const spots: ImageSpot[] = [];
  const seen = new Set<string>();
  const walk = (resources: PDFDict | undefined, depth: number) => {
    if (!resources || depth > 4) return;
    const dictionary = resources.lookup(PDFName.of("XObject"), PDFDict);
    if (!(dictionary instanceof PDFDict)) return;
    for (const [name, entry] of dictionary.entries()) {
      const stream = entry instanceof PDFRawStream ? entry : doc.context.lookup(entry);
      if (!(stream instanceof PDFRawStream)) continue;
      const ref = entry instanceof PDFRef ? entry.toString() : `${name.asString()}#${spots.length}`;
      if (seen.has(ref)) continue;
      seen.add(ref);
      const subtype = stream.dict.lookup(PDFName.of("Subtype"));
      const kind = subtype instanceof PDFName ? subtype.asString() : "";
      if (kind === "/Image") {
        spots.push({ page: 0, position: spots.length + 1, stream, ref });
      } else if (kind === "/Form") {
        walk(stream.dict.lookup(PDFName.of("Resources"), PDFDict) as PDFDict | undefined, depth + 1);
      }
    }
  };
  walk(page.node.Resources(), 0);
  return spots;
};

const extractImages = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "extract-images");
  if ("ok" in file) return file;

  // The snapshot is the proof that runs at the end: the caller's bytes are compared with
  // it and every output is built from a copy, never from a view into the input.
  const before = file.bytes.slice();
  let doc: PDFDocument;
  try {
    doc = await loadPdf(before.slice(), { updateMetadata: false });
  } catch (cause) {
    // The class check covers pdf-lib's own error; the name/message checks cover a second
    // copy of the package (one imported by a test, another bundled by Vite).
    const encrypted =
      cause instanceof EncryptedPDFError ||
      (cause instanceof Error &&
        (cause.name === "EncryptedPDFError" || cause.message.includes("is encrypted")));
    if (encrypted) {
      return failed(
        "unreadable_pdf",
        "this PDF is password-protected, so its images cannot be read; unlock it first and extract from the unlocked copy",
      );
    }
    return unreadable(cause);
  }

  const total = doc.getPageCount();
  const selected = (order.params as { pages?: unknown } | undefined)?.pages;
  if (selected !== undefined && selectionOf(selected) === null) {
    return failed("invalid_pages", "extract-images needs a page list or a {from, to} range, and nothing else was given");
  }
  const indexes = selectionOf(selected) ? indexesOf(selectionOf(selected)!, total) : doc.getPageIndices();
  if (indexes.length === 0) {
    return failed("invalid_pages", `none of the chosen pages exist in a ${total}-page PDF; no images were extracted`);
  }

  const spots: ImageSpot[] = [];
  const pages = doc.getPages();
  for (const index of indexes) {
    const page = pages[index];
    for (const spot of imagesOnPage(doc, page)) spots.push({ ...spot, page: index + 1 });
  }
  // imagePayload reports a page and position, so a skipped picture can be named.
  const kept: { spot: ImageSpot; bytes: Uint8Array; format: string; softMask: boolean }[] = [];
  const skipped: string[] = [];
  for (const spot of spots) {
    const payload = imagePayload(doc, spot.stream);
    if ("skip" in payload) {
      skipped.push(`page ${spot.page}, image ${spot.position}: skipped because ${payload.skip}`);
      continue;
    }
    kept.push({ spot, bytes: payload.bytes, format: payload.format, softMask: spot.stream.dict.has(PDFName.of("SMask")) });
  }

  if (kept.length === 0) {
    if (skipped.length > 0) {
      return failed(
        "unsupported_image_encoding",
        `the chosen pages hold ${skipped.length} image${skipped.length === 1 ? "" : "s"}, but none of them can be written without changing it (${skipped.join("; ")}); no files were written`,
      );
    }
    return failed(
      "no_images",
      `no embedded images were found on the chosen page${indexes.length === 1 ? "" : "s"} of this PDF; there is nothing to extract and no file was written`,
    );
  }

  // Numbers are padded to the width of the largest one in this document, so the names
  // sort as text in reading order (page-02 before page-10, not after it).
  const pageWidth = String(Math.max(...kept.map((item) => item.spot.page))).length;
  const perPage = new Map<number, number>();
  for (const item of kept) perPage.set(item.spot.page, Math.max(perPage.get(item.spot.page) ?? 0, item.spot.position));
  const imageWidth = String(Math.max(...perPage.values())).length;
  const pad = (value: number, width: number) => String(value).padStart(width, "0");

  const outputs: { name: string; bytes: Uint8Array }[] = [];
  for (const item of kept) {
    const name = `page-${pad(item.spot.page, pageWidth)}-image-${pad(item.spot.position, imageWidth)}.${item.format}`;
    const prefix = IMAGE_MATCHERS[item.format];
    if (!prefix.every((byte, index) => item.bytes[index] === byte)) {
      return failed("image_unreadable", `${name} did not come out as a ${item.format.toUpperCase()} file; nothing was written`);
    }
    if (item.format === "png") {
      const read = pngSamplesOf(item.bytes);
      if (!read) return failed("image_unreadable", `${name} could not be read back as a PNG; nothing was written`);
    }
    outputs.push({ name, bytes: item.bytes });
  }

  if (!sameBytes(file.bytes, before)) {
    return failed("input_mutated", "the input PDF changed while its images were read, so nothing was written");
  }

  const warnings = [`${outputs.length} image${outputs.length === 1 ? "" : "s"} written as the bytes stored in the PDF, page by page`];
  for (const item of kept) {
    if (item.softMask) {
      warnings.push(`page ${item.spot.page}, image ${item.spot.position}: its soft mask is a separate image and is not applied`);
    }
  }
  warnings.push(...skipped);
  return { ok: true, verified: true, outputs, warnings };
};

const EXTRACT_TABLES_SCHEMA = "extract-tables-basic/1";
const TABLE_MIN_ROWS = 2;
const TABLE_MIN_COLUMNS = 2;
// Two pieces of text start the same column when their left edges are this close, in points.
const COLUMN_TOLERANCE = 2;
// Two pieces of text sit on the same row when their baselines are at most half the smaller
// text height apart, and never less than this many points.
const ROW_TOLERANCE_MIN = 2;

type TableCell = { text: string; x: number | null; y: number | null; width: number | null; height: number | null };
type TableRow = { y: number; cells: TableCell[] };
type TableBox = { x: number; y: number; width: number; height: number };
type TableOut = { page: number; box: TableBox; rows: TableRow[] };

// A cell a row does not fill says so with an empty string and no geometry: there is no glyph
// to measure, and a placeholder value would be an invention.
const emptyCell = (): TableCell => ({ text: "", x: null, y: null, width: null, height: null });

const sameTableRow = (a: JsonItem, b: JsonItem): boolean =>
  Math.abs(a.y - b.y) <= Math.max(ROW_TOLERANCE_MIN, Math.min(a.height, b.height) / 2);

// Rows, top of the page first, then left to right inside each row. Positions only: no
// line-break flag, no font, no meaning.
const tableRowsOf = (items: JsonItem[]): JsonItem[][] => {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Array<{ anchor: JsonItem; items: JsonItem[] }> = [];
  for (const item of sorted) {
    const row = rows.find((candidate) => sameTableRow(candidate.anchor, item));
    if (row) row.items.push(item);
    else rows.push({ anchor: item, items: [item] });
  }
  return rows.map((row) => [...row.items].sort((a, b) => a.x - b.x));
};

// A column is a left edge at least two rows start from. One row starting somewhere is not a
// column, so stray text (a title, a caption) cannot invent one.
const tableColumnsOf = (rows: JsonItem[][]): number[] => {
  const edges = rows.flatMap((row, rowIndex) => row.map((item) => ({ x: item.x, rowIndex })));
  edges.sort((a, b) => a.x - b.x || a.rowIndex - b.rowIndex);
  const columns: number[] = [];
  let anchor: number | null = null;
  let support = new Set<number>();
  const flush = (): void => {
    if (anchor !== null && support.size >= TABLE_MIN_ROWS) columns.push(roundThousandth(anchor));
    anchor = null;
    support = new Set<number>();
  };
  for (const edge of edges) {
    if (anchor !== null && edge.x - anchor <= COLUMN_TOLERANCE) {
      support.add(edge.rowIndex);
      continue;
    }
    flush();
    anchor = edge.x;
    support.add(edge.rowIndex);
  }
  flush();
  return columns.sort((a, b) => a - b);
};

// One cell per column and row. Two pieces of text that start the same column on the same row
// are one cell, joined with a single space in left-to-right order: pdf.js splits a run of
// text at kerning and font changes, and the row still says one thing.
const tableCellsOfRow = (row: JsonItem[], columns: number[]): Array<JsonItem | null> =>
  columns.map((x) => {
    const pieces = row
      .filter((item) => Math.abs(item.x - x) <= COLUMN_TOLERANCE)
      .sort((a, b) => a.x - b.x);
    if (pieces.length === 0) return null;
    const first = pieces[0];
    const last = pieces[pieces.length - 1];
    return {
      text: pieces.map((piece) => piece.text).join(" "),
      x: first.x,
      y: first.y,
      width: roundThousandth(last.x + last.width - first.x),
      height: roundThousandth(Math.max(...pieces.map((piece) => piece.height))),
    };
  });

const tableBoxOf = (rows: TableRow[]): TableBox => {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const row of rows) {
    for (const cell of row.cells) {
      if (cell.x === null || cell.y === null) continue;
      xs.push(cell.x, cell.x + (cell.width ?? 0));
      ys.push(cell.y, cell.y + (cell.height ?? 0));
    }
  }
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return {
    x: roundThousandth(minX),
    y: roundThousandth(minY),
    width: roundThousandth(Math.max(...xs) - minX),
    height: roundThousandth(Math.max(...ys) - minY),
  };
};

// The table rule, applied to one page and nothing else: a table is rows of text that start
// from at least two shared left edges, with at least two rows. A run of rows ends where a row
// does not reach two columns, or where two consecutive rows share no column at all. No
// header, no merged cell, no data type and no value is inferred anywhere in here.
const tablesOfPage = (items: JsonItem[], pageNumber: number): TableOut[] => {
  const rows = tableRowsOf(items);
  const columns = tableColumnsOf(rows);
  if (rows.length < TABLE_MIN_ROWS || columns.length < TABLE_MIN_COLUMNS) return [];

  const perRow = rows.map((row) => tableCellsOfRow(row, columns));
  const tabular = perRow.map((cells) => cells.filter((cell) => cell !== null).length >= TABLE_MIN_COLUMNS);
  const sharesColumn = (a: Array<JsonItem | null>, b: Array<JsonItem | null>): boolean =>
    a.some((cell, index) => cell !== null && b[index] !== null);

  const tables: TableOut[] = [];
  let start = -1;
  const flush = (end: number): void => {
    if (start < 0) return;
    const run = perRow.slice(start, end);
    const kept = columns.filter(
      (_, index) => run.filter((cells) => cells[index] !== null).length >= TABLE_MIN_ROWS,
    );
    const indexes = kept.map((x) => columns.indexOf(x));
    const keptRows: TableRow[] = run.map((cells, offset) => ({
      y: roundThousandth(Math.max(...rows[start + offset].map((item) => item.y))),
      cells: indexes.map((index) => cells[index] ?? emptyCell()),
    }));
    if (keptRows.length >= TABLE_MIN_ROWS && kept.length >= TABLE_MIN_COLUMNS) {
      tables.push({ page: pageNumber, box: tableBoxOf(keptRows), rows: keptRows });
    }
    start = -1;
  };

  for (const [index, cells] of perRow.entries()) {
    if (!tabular[index]) {
      flush(index);
      continue;
    }
    if (start >= 0 && !sharesColumn(perRow[index - 1], cells)) flush(index);
    if (start < 0) start = index;
  }
  flush(perRow.length);
  return tables;
};

const tableJsonProblem = (document: unknown, expected: number): string | null => {
  if (!document || typeof document !== "object") return "the JSON document came out empty, so nothing was written";
  const parsed = document as { schema?: unknown; tables?: unknown };
  if (parsed.schema !== EXTRACT_TABLES_SCHEMA) return "the JSON document lost its schema marker, so nothing was written";
  if (!Array.isArray(parsed.tables) || parsed.tables.length !== expected) {
    return "the JSON document did not keep every table it found, so nothing was written";
  }
  for (const [position, entry] of parsed.tables.entries()) {
    const table = entry as { box?: Record<string, unknown>; rows?: unknown };
    const box = table.box ?? {};
    if (![box.x, box.y, box.width, box.height].every((value) => typeof value === "number" && Number.isFinite(value))) {
      return `table ${position + 1} lost its box, so nothing was written`;
    }
    if (!Array.isArray(table.rows) || table.rows.length < TABLE_MIN_ROWS) {
      return `table ${position + 1} came out with fewer than ${TABLE_MIN_ROWS} rows, so nothing was written`;
    }
    for (const [index, row] of (table.rows as Array<{ cells?: unknown }>).entries()) {
      const cells = row.cells;
      if (!Array.isArray(cells) || cells.length < TABLE_MIN_COLUMNS) {
        return `table ${position + 1}, row ${index + 1} came out with fewer than ${TABLE_MIN_COLUMNS} cells, so nothing was written`;
      }
      for (const cell of cells as Array<{ text?: unknown; x?: unknown }>) {
        if (!cell || typeof cell.text !== "string") {
          return `table ${position + 1}, row ${index + 1} has a cell with no text string, so nothing was written`;
        }
        if (cell.x !== null && !(typeof cell.x === "number" && Number.isFinite(cell.x))) {
          return `table ${position + 1}, row ${index + 1} has a cell without a real position and without the empty marker, so nothing was written`;
        }
      }
    }
  }
  return null;
};

const extractTablesBasic = async (order: Order): Promise<EngineResult> => {
  const file = singleInput(order, "extract-tables-basic");
  if ("ok" in file) return file;

  // The snapshot is the promise kept at the end: the input is only ever read, never written.
  const before = file.bytes.slice();
  let doc: PDFDocument;
  try {
    doc = await loadPdf(before.slice(), { updateMetadata: false });
  } catch (cause) {
    const encrypted =
      cause instanceof EncryptedPDFError ||
      (cause instanceof Error && (cause.name === "EncryptedPDFError" || /encrypt/i.test(cause.message)));
    if (encrypted) {
      return failed(
        "unreadable_pdf",
        "this PDF is password-protected, so its text layer cannot be read; unlock it first and extract tables from the unlocked copy",
      );
    }
    return unreadable(cause);
  }

  const total = doc.getPageCount();
  const selection = selectionOf(order.params?.pages);
  if (order.params?.pages !== undefined && selection === null) {
    return failed("invalid_pages", "pages must be a list of page numbers or a {from, to} range; no tables were extracted");
  }
  const indexes = selection ? indexesOf(selection, total) : Array.from({ length: total }, (_, index) => index);
  if (indexes.length === 0) {
    return failed("invalid_pages", `none of the chosen pages exist in a ${total}-page PDF, so no tables were extracted`);
  }

  const tables: TableOut[] = [];
  const emptyPages: number[] = [];
  let itemsRead = 0;
  let textDoc: PdfjsTextDocument | null = null;
  try {
    const pdfjs = await loadTextPdfjs();
    textDoc = await pdfjs.getDocument(pdfjsTextOptions(before.slice())).promise;
    for (const index of indexes) {
      const detail = await textDoc.getPage(index + 1);
      const content = await detail.getTextContent();
      const items: JsonItem[] = [];
      for (const item of content.items) {
        const text = (item.str ?? "").trim();
        if (text.length === 0) continue;
        const transform = item.transform ?? [];
        const x = transform[4] ?? 0;
        const y = transform[5] ?? 0;
        const width = item.width ?? 0;
        const height = item.height ?? 0;
        if (![x, y, width, height].every((value) => Number.isFinite(value))) continue;
        items.push({
          text,
          x: roundThousandth(x),
          y: roundThousandth(y),
          width: roundThousandth(width),
          height: roundThousandth(height),
        });
      }
      itemsRead += items.length;
      const pageTables = tablesOfPage(items, index + 1);
      if (pageTables.length === 0) emptyPages.push(index + 1);
      tables.push(...pageTables);
    }
  } catch (cause) {
    if (cause instanceof Error && cause.name === "PasswordException") {
      return failed(
        "unreadable_pdf",
        "this PDF is password-protected, so its text layer cannot be read; unlock it first and extract tables from the unlocked copy",
      );
    }
    return unreadable(cause);
  } finally {
    // Same rule as edit-text and pdf-to-json: a document left open keeps a worker and its
    // font cache alive, and the next read inherits whatever state the failed one left.
    await textDoc?.destroy().catch(() => undefined);
  }

  if (tables.length === 0) {
    const pages = indexes.map((index) => index + 1).join(", ");
    if (itemsRead === 0) {
      return failed(
        "no_tables",
        `the chosen pages (${pages}) carry no readable text layer, so there are no positions to group into rows and columns; a scanned page needs OCR first, and nothing was written`,
      );
    }
    return failed(
      "no_tables",
      `the text on the chosen pages (${pages}) does not line up into at least ${TABLE_MIN_ROWS} rows beginning from at least ${TABLE_MIN_COLUMNS} shared left edges, so there is no table to write`,
    );
  }

  if (!sameBytes(before, file.bytes)) {
    return failed("input_mutated", "the input PDF changed while its text was read, so nothing was written");
  }

  const stem = cleanNameStem(originalStem(file.name)).stem;
  const name = `${isNameStem(stem) ? stem : "document"}-tables.json`;
  const document = {
    schema: EXTRACT_TABLES_SCHEMA,
    source: { name: file.name ?? null, bytes: before.length, pages: total },
    pagesRead: indexes.map((index) => index + 1),
    tables,
  };
  const bytes = new TextEncoder().encode(`${JSON.stringify(document, null, 2)}\n`);

  let readBack: unknown;
  try {
    readBack = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return failed("json_invalid", `${name} could not be parsed back, so nothing was written`);
  }
  const problem = tableJsonProblem(readBack, tables.length);
  if (problem) return failed("json_invalid", problem);

  const warnings = [
    `${tables.length} table${tables.length === 1 ? "" : "s"} on page ${[...new Set(tables.map((table) => table.page))].join(", ")}, grouped by position only`,
    "no header, merged cell or data type is inferred, and a cell a row does not fill stays empty",
  ];
  if (emptyPages.length > 0) {
    warnings.push(`no table structure on page ${emptyPages.join(", ")}`);
  }
  return { ok: true, verified: true, outputs: [{ name, bytes }], warnings };
};

// ---- batch-stamp ----------------------------------------------------------
// One run, one to ten documents, the same text on every page of each of them. The stamp is
// a new text object drawn over the pages: the existing text is not edited and nothing is
// flattened, so the original stays selectable. Every input is read from a copy, and the
// caller's buffers are compared with a snapshot at the end, so a run that would change an
// input writes nothing at all. No model is called: the same input gives the same output.

const BATCH_LIMIT = 10;
const STAMP_MARGIN = 24;
const STAMP_TEXT_LIMIT = 120;
const STAMP_SIZE_MIN = 6;
const STAMP_SIZE_MAX = 144;
const STAMP_OPACITY_MIN = 0.05;
const STAMP_POSITIONS = [
  "top-left",
  "top-center",
  "top-right",
  "middle-left",
  "center",
  "middle-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
] as const;
const STAMP_ROTATIONS = [0, 90, 180, 270] as const;
const STAMP_COLOR = /^#[0-9a-fA-F]{6}$/;

type StampStyle = {
  text: string;
  position: (typeof STAMP_POSITIONS)[number];
  size: number;
  opacity: number;
  color: [number, number, number];
  hex: string;
  rotation: (typeof STAMP_ROTATIONS)[number];
};

// Every style value is read from the order and applied as given: nothing here chooses a
// size, a colour or a place for the caller, and an unusable value is refused, not corrected.
const stampStyleOf = (params: Record<string, unknown> | undefined): StampStyle | EngineResult => {
  const text = typeof params?.text === "string" ? params.text.trim() : "";
  if (text.length === 0) {
    return failed("invalid_text", "a stamp needs a text of 1 to 120 characters; spaces alone are not a stamp, so nothing was written");
  }
  if (text.length > STAMP_TEXT_LIMIT) {
    return failed("invalid_text", `the stamp text is ${text.length} characters and at most ${STAMP_TEXT_LIMIT} fit; nothing was written`);
  }
  const position = params?.position;
  if (!STAMP_POSITIONS.includes(position as StampStyle["position"])) {
    return failed("invalid_position", `the stamp position must be one of: ${STAMP_POSITIONS.join(", ")}; nothing was written`);
  }
  const size = params?.size;
  if (!Number.isInteger(size) || (size as number) < STAMP_SIZE_MIN || (size as number) > STAMP_SIZE_MAX) {
    return failed("invalid_size", `the stamp size must be a whole number of points from ${STAMP_SIZE_MIN} to ${STAMP_SIZE_MAX}; nothing was written`);
  }
  const opacity = params?.opacity;
  if (typeof opacity !== "number" || !Number.isFinite(opacity) || opacity < STAMP_OPACITY_MIN || opacity > 1) {
    return failed("invalid_opacity", `the stamp opacity must be a number from ${STAMP_OPACITY_MIN} to 1, where 1 is solid; nothing was written`);
  }
  const color = params?.color;
  if (typeof color !== "string" || !STAMP_COLOR.test(color)) {
    return failed("invalid_color", "the stamp colour must be #RRGGBB, for example #C0392B; nothing was written");
  }
  const rotation = params?.rotation;
  if (!STAMP_ROTATIONS.includes(rotation as StampStyle["rotation"])) {
    return failed("invalid_rotation", `the stamp rotation must be one of: ${STAMP_ROTATIONS.join(", ")} degrees; nothing was written`);
  }
  const picked = color.slice(1);
  return {
    text,
    position: position as StampStyle["position"],
    size: size as number,
    opacity,
    color: [
      parseInt(picked.slice(0, 2), 16) / 255,
      parseInt(picked.slice(2, 4), 16) / 255,
      parseInt(picked.slice(4, 6), 16) / 255,
    ],
    rotation: rotation as StampStyle["rotation"],
    hex: `#${picked.toUpperCase()}`,
  };
};

// "<stem>-stamped.pdf" for each input, in input order. Two inputs with the same stem are
// numbered -2, -3 in that order, so the batch never hands out two files with one name.
const stampedNames = (files: PdfInput[]): string[] | EngineResult => {
  const stems = files.map((file) => cleanNameStem(originalStem(file.name)).stem);
  if (stems.some((stem) => !isNameStem(stem))) {
    return failed("invalid_files", "every file in a batch needs a name with letters or digits in it, so its output can be named; nothing was written");
  }
  const seen = new Map<string, number>();
  return stems.map((stem) => {
    const count = (seen.get(stem) ?? 0) + 1;
    seen.set(stem, count);
    return `${stem}${count > 1 ? `-${count}` : ""}-stamped.pdf`;
  });
};

// The text box is placed inside the page margins with the baseline shifted so the turned
// box keeps the place it was asked for. It refuses rather than shrink or clip: a stamp the
// page cannot hold is the caller's decision, not something to guess.
const stampPage = (page: PDFPage, font: PDFFont, style: StampStyle): boolean => {
  const width = font.widthOfTextAtSize(style.text, style.size);
  const height = style.size;
  const turned = style.rotation === 90 || style.rotation === 270;
  const boxWidth = turned ? height : width;
  const boxHeight = turned ? width : height;
  const pageWidth = page.getWidth();
  const pageHeight = page.getHeight();
  if (boxWidth > pageWidth - 2 * STAMP_MARGIN || boxHeight > pageHeight - 2 * STAMP_MARGIN) return false;
  const column = style.position.endsWith("left") ? 0 : style.position.endsWith("right") ? 2 : 1;
  const row = style.position.startsWith("top") ? 2 : style.position.startsWith("bottom") ? 0 : 1;
  const left =
    column === 0 ? STAMP_MARGIN : column === 2 ? pageWidth - STAMP_MARGIN - boxWidth : (pageWidth - boxWidth) / 2;
  const bottom =
    row === 0 ? STAMP_MARGIN : row === 2 ? pageHeight - STAMP_MARGIN - boxHeight : (pageHeight - boxHeight) / 2;
  const x = style.rotation === 90 ? left + height : style.rotation === 180 ? left + width : left;
  const y = style.rotation === 180 ? bottom + height : style.rotation === 270 ? bottom + width : bottom;
  page.drawText(style.text, {
    x,
    y,
    size: style.size,
    font,
    color: rgb(...style.color),
    opacity: style.opacity,
    rotate: degrees(style.rotation),
  });
  return true;
};

const batchStamp = async (order: Order): Promise<EngineResult> => {
  const files = inputsOf(order);
  if (files.length === 0) {
    return failed("invalid_files", "batch-stamp needs one to ten PDFs and none were given; nothing was written");
  }
  if (files.length > BATCH_LIMIT) {
    return failed("invalid_files", `${files.length} files were given and at most ${BATCH_LIMIT} fit in one run; nothing was written`);
  }
  const style = stampStyleOf(order.params as Record<string, unknown> | undefined);
  if ("ok" in style) return style;
  const names = stampedNames(files);
  if ("ok" in names) return names;

  // The snapshot is the promise kept at the end: no caller buffer is ever opened for writing.
  const before = files.map((file) => file.bytes.slice());
  const outputs: { name: string; bytes: Uint8Array }[] = [];
  const warnings: string[] = [];

  for (let index = 0; index < files.length; index += 1) {
    const source = before[index].slice();
    let doc: PDFDocument;
    try {
      doc = await loadPdf(source, { updateMetadata: false });
    } catch (cause) {
      const encrypted =
        cause instanceof EncryptedPDFError ||
        (cause instanceof Error && (cause.name === "EncryptedPDFError" || /encrypt/i.test(cause.message)));
      if (encrypted) {
        return failed(
          "unreadable_pdf",
          `${names[index]} comes from a password-protected PDF, so it cannot be stamped; unlock it first and stamp the unlocked copy, nothing was written`,
        );
      }
      return unreadable(cause);
    }

    const total = doc.getPageCount();
    if (total === 0) {
      return failed("empty_document", `${names[index]} comes from a PDF with no pages, so there is nothing to stamp; nothing was written`);
    }

    let font: PDFFont;
    let token: string;
    try {
      font = await doc.embedFont(StandardFonts.Helvetica);
      // The encoded form is what the page will carry; it is looked for again after saving.
      token = font.encodeText(style.text).toString();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "the stamp text could not be drawn";
      return failed("unencodable_text", `the stamp text cannot be drawn with the built-in font, so nothing was written: ${message}`);
    }

    for (const [pageNumber, page] of doc.getPages().entries()) {
      if (!stampPage(page, font, style)) {
        return failed(
          "stamp_too_wide",
          `page ${pageNumber + 1} of ${names[index]} cannot hold a ${style.size}-point stamp with ${STAMP_MARGIN}-point margins at this position and rotation, and the stamp is not shrunk or clipped; nothing was written`,
        );
      }
    }

    let bytes: Uint8Array;
    try {
      bytes = await doc.save();
    } catch (cause) {
      return unreadable(cause);
    }

    // Read back as a file, not trusted as bytes: the page count must be unchanged and every
    // page's content stream must carry the stamp's encoded text.
    let check: PDFDocument;
    try {
      check = await loadPdf(bytes);
    } catch (cause) {
      return failed("stamp_unreadable", `${names[index]} could not be read back after stamping, so nothing was written: ${cause instanceof Error ? cause.message : "unknown reason"}`);
    }
    if (check.getPageCount() !== total) {
      return failed("page_count_mismatch", `${names[index]} came back with ${check.getPageCount()} pages instead of ${total}, so nothing was written`);
    }
    for (const [pageNumber, page] of check.getPages().entries()) {
      const contents = decodedContents(check, page);
      if (contents === null || contents === "unsupported") {
        return failed("stamp_unverified", `the content stream of page ${pageNumber + 1} in ${names[index]} could not be read back, so the stamp is not confirmed; nothing was written`);
      }
      if (!new TextDecoder("latin1").decode(contents).includes(token)) {
        return failed("stamp_missing", `the stamp did not land on page ${pageNumber + 1} of ${names[index]}, so nothing was written`);
      }
    }
    outputs.push({ name: names[index], bytes });
  }

  if (files.some((file, index) => !sameBytes(file.bytes, before[index]))) {
    return failed("input_mutated", "an input PDF changed while the batch was stamped, so nothing was written");
  }

  warnings.unshift(
    `${outputs.length} document${outputs.length === 1 ? "" : "s"} stamped with the same text on every page`,
    `the stamp is a new text object at ${style.position}, ${style.size} points, ${Math.round(style.opacity * 100)}% opacity, ${style.hex} and ${style.rotation} degrees: no original text was edited and nothing was flattened`,
  );
  return { ok: true, verified: true, outputs, warnings };
};

// ---- redact-basic ---------------------------------------------------------
// The rectangles the caller chose, and nothing else. What falls inside a rectangle is taken
// out of the page: the glyphs are rebuilt as the runs that remain, so the bytes of the
// removed characters are no longer in the page's content stream, and an image whose place
// meets a rectangle stops being drawn. A black box is then drawn where they were, and the
// output is read back with a text reader to prove nothing of the removed text is left to
// extract. No text is searched for, no pattern is guessed and no model is called.
//
// Coordinates are PDF points with the origin at the bottom-left corner of the page, in the
// page's own unrotated space, the same space pdf-lib draws in. A rotated page is refused:
// the caller's rectangle would be measured against a page nobody sees that way.

const REDACT_RECT_LIMIT = 100;
const REDACT_ASPECT = 0.75;
const REDACT_DESCENT = -0.25;
const REDACT_FIT_TOLERANCE = 0.01;
// Any text a reader can still extract from inside a rectangle is a failure. pdf.js groups a
// line into items, so an item's box is the widest thing the check can see; the only slack
// allowed is a hundredth of a square point, which absorbs floating-point rounding and is
// smaller than any glyph at any size a page can hold.
const REDACT_LEAK_AREA = 0.01;

export type RedactRect = { page: number; x: number; y: number; width: number; height: number };

export type RedactSpan = { text: string; page: number };
type Matrix = [number, number, number, number, number, number];
type GlyphBox = { x0: number; y0: number; x1: number; y1: number };
type FontMetrics = { twoByte: boolean; widthOf: (code: number) => number };

const IDENTITY_MATRIX: Matrix = [1, 0, 0, 1, 0, 0];
const NUMERIC_WORD = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;

// p·(M·N) = (p·M)·N: the pair is applied left to right, the way PDF concatenates them.
const matrixOf = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
];

const translateMatrix = (tx: number, ty: number): Matrix => [1, 0, 0, 1, tx, ty];

const numberOf = (token: ContentToken | undefined): number | null => {
  if (!token || token.type !== "word" || !token.word || !NUMERIC_WORD.test(token.word)) return null;
  const value = Number(token.word);
  return Number.isFinite(value) ? value : null;
};

const numbersOf = (tokens: ContentToken[]): number[] =>
  tokens.map(numberOf).filter((value): value is number => value !== null);

// The em box of one glyph, mapped through the text matrix and the current transformation
// matrix and reduced to the axis-aligned box a rectangle can be compared with.
const glyphBoxOf = (matrix: Matrix, width: number, size: number, scale: number): GlyphBox => {
  const right = width * scale;
  const corners: Array<[number, number]> = [
    [0, REDACT_DESCENT * size],
    [right, REDACT_DESCENT * size],
    [0, REDACT_ASPECT * size],
    [right, REDACT_ASPECT * size],
  ];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of corners) {
    const px = matrix[0] * x + matrix[2] * y + matrix[4];
    const py = matrix[1] * x + matrix[3] * y + matrix[5];
    x0 = Math.min(x0, px);
    x1 = Math.max(x1, px);
    y0 = Math.min(y0, py);
    y1 = Math.max(y1, py);
  }
  return { x0, y0, x1, y1 };
};

const boxMeetsRect = (box: GlyphBox, rect: RedactRect): boolean =>
  box.x0 < rect.x + rect.width && box.x1 > rect.x && box.y0 < rect.y + rect.height && box.y1 > rect.y;

// Every rectangle the order carries is checked here again: a shape the contract would
// already have refused never reaches a page.
const redactRectsOf = (raw: unknown): RedactRect[] | string => {
  if (!Array.isArray(raw)) return "redact-basic needs rects: a list of 1 to 100 rectangles, each with page, x, y, width and height";
  if (raw.length < 1 || raw.length > REDACT_RECT_LIMIT) {
    return `rects must hold 1 to ${REDACT_RECT_LIMIT} rectangles and ${raw.length} were given; nothing was written`;
  }
  const known = new Set(["page", "x", "y", "width", "height"]);
  const rects: RedactRect[] = [];
  for (const [index, entry] of raw.entries()) {
    const where = `rectangle ${index + 1}`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return `${where} is not an object with page, x, y, width and height; nothing was written`;
    }
    const record = entry as Record<string, unknown>;
    const extra = Object.keys(record).filter((key) => !known.has(key));
    if (extra.length > 0) {
      return `${where} carries ${extra.join(", ")}, which redact-basic does not take; nothing was written`;
    }
    const page = record.page;
    if (!Number.isInteger(page) || (page as number) < 1) {
      return `${where} needs page as a whole number of 1 or more; nothing was written`;
    }
    for (const key of ["x", "y"] as const) {
      const value = record[key];
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        return `${where} needs ${key} as a number of 0 or more in PDF points; nothing was written`;
      }
    }
    for (const key of ["width", "height"] as const) {
      const value = record[key];
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        return `${where} needs ${key} as a number greater than 0 in PDF points; nothing was written`;
      }
    }
    rects.push({
      page: page as number,
      x: record.x as number,
      y: record.y as number,
      width: record.width as number,
      height: record.height as number,
    });
  }
  return rects;
};

// Width of every character code the font can show, in 1/1000 of an em. A font whose widths
// cannot be read is refused rather than measured with a guess: a wrong width is a wrong box,
// and a wrong box either removes text nobody asked to remove or leaves text behind.
const STANDARD_WIDTHS = new Map<string, Map<number, number>>();

const standardWidthsOf = (baseName: string): Map<number, number> | null => {
  const known = Object.values(FontNames) as string[];
  if (!known.includes(baseName)) return null;
  const cached = STANDARD_WIDTHS.get(baseName);
  if (cached) return cached;
  const metrics = StandardFontMetrics.load(baseName as Parameters<typeof StandardFontMetrics.load>[0]);
  const encoding =
    baseName === FontNames.ZapfDingbats
      ? Encodings.ZapfDingbats
      : baseName === FontNames.Symbol
        ? Encodings.Symbol
        : Encodings.WinAnsi;
  const widths = new Map<number, number>();
  for (const codePoint of encoding.supportedCodePoints) {
    const glyph = encoding.encodeUnicodeCodePoint(codePoint);
    widths.set(glyph.code, metrics.getWidthOfGlyph(glyph.name) || 250);
  }
  STANDARD_WIDTHS.set(baseName, widths);
  return widths;
};

const fontMetricsOf = (doc: PDFDocument, dict: PDFDict): FontMetrics | null => {
  const subtype = dict.lookup(PDFName.of("Subtype"));
  const kind = subtype instanceof PDFName ? subtype.asString() : "";
  if (kind === "/Type0") {
    const descendants = dict.lookup(PDFName.of("DescendantFonts"));
    const list = descendants instanceof PDFArray ? descendants.asArray() : [];
    const first = list[0];
    const descendant = first instanceof PDFRef ? doc.context.lookup(first) : first;
    if (!(descendant instanceof PDFDict)) return null;
    const fallback = descendant.lookup(PDFName.of("DW"));
    const dw = fallback instanceof PDFNumber ? fallback.asNumber() : 1000;
    const widths = new Map<number, number>();
    const table = descendant.lookup(PDFName.of("W"));
    const entries = table instanceof PDFArray ? table.asArray() : [];
    for (let index = 0; index < entries.length; ) {
      const startRaw = entries[index] instanceof PDFRef ? doc.context.lookup(entries[index]) : entries[index];
      const start = startRaw instanceof PDFNumber ? startRaw.asNumber() : null;
      if (start === null) return null;
      const next = entries[index + 1] instanceof PDFRef ? doc.context.lookup(entries[index + 1]) : entries[index + 1];
      if (next instanceof PDFArray) {
        for (const [offset, raw] of next.asArray().entries()) {
          const value = raw instanceof PDFRef ? doc.context.lookup(raw) : raw;
          if (!(value instanceof PDFNumber)) return null;
          widths.set(start + offset, value.asNumber());
        }
        index += 2;
        continue;
      }
      if (next instanceof PDFNumber) {
        const last = next.asNumber();
        const raw = entries[index + 2] instanceof PDFRef ? doc.context.lookup(entries[index + 2]) : entries[index + 2];
        if (!(raw instanceof PDFNumber)) return null;
        for (let code = start; code <= last && code - start < 65536; code += 1) widths.set(code, raw.asNumber());
        index += 3;
        continue;
      }
      return null;
    }
    return { twoByte: true, widthOf: (code) => widths.get(code) ?? dw };
  }

  const widthsRaw = dict.lookup(PDFName.of("Widths"));
  if (!(widthsRaw instanceof PDFArray)) {
    // The standard 14 fonts are usually left unembedded with no /Widths at all: their
    // metrics are the published Adobe ones, read from the same table pdf-lib embeds with.
    const baseRaw = dict.lookup(PDFName.of("BaseFont"));
    const base =
      baseRaw instanceof PDFName ? baseRaw.asString().replace(/^\//, "").replace(/^[A-Z]{6}\+/, "") : "";
    const standard = standardWidthsOf(base);
    if (!standard) return null;
    return { twoByte: false, widthOf: (code) => standard.get(code) ?? 0 };
  }
  const firstRaw = dict.lookup(PDFName.of("FirstChar"));
  const firstChar = firstRaw instanceof PDFNumber ? firstRaw.asNumber() : 0;
  const widths = widthsRaw.asArray().map((entry) => {
    const value = entry instanceof PDFRef ? doc.context.lookup(entry) : entry;
    return value instanceof PDFNumber ? value.asNumber() : 0;
  });
  const descriptor = dict.lookup(PDFName.of("FontDescriptor"), PDFDict);
  const missingRaw = descriptor instanceof PDFDict ? descriptor.lookup(PDFName.of("MissingWidth")) : undefined;
  const missing = missingRaw instanceof PDFNumber ? missingRaw.asNumber() : 0;
  return {
    twoByte: false,
    widthOf: (code) => {
      const offset = code - firstChar;
      return offset >= 0 && offset < widths.length ? widths[offset] : missing;
    },
  };
};

type TextRun = { bytes: Uint8Array } | { advance: number };
type TextState = {
  matrix: Matrix;
  ctm: Matrix;
  size: number;
  charSpacing: number;
  wordSpacing: number;
  scale: number;
};

// One glyph at a time: the box decides whether the character stays, and a run that was
// taken out is replaced by the shift it would have caused, so text that stays on the same
// line keeps the place it had.
const redactString = (
  bytes: Uint8Array,
  metrics: FontMetrics,
  state: TextState,
  rects: RedactRect[],
  perRect: number[],
): { runs: TextRun[]; removed: number } => {
  const step = metrics.twoByte ? 2 : 1;
  const runs: TextRun[] = [];
  let removed = 0;
  let kept: number[] = [];
  let shift = 0;
  const flushShift = (): void => {
    if (shift !== 0) runs.push({ advance: shift });
    shift = 0;
  };
  const flushKept = (): void => {
    if (kept.length > 0) runs.push({ bytes: Uint8Array.from(kept) });
    kept = [];
  };

  for (let index = 0; index < bytes.length; index += step) {
    const width = metrics.twoByte
      ? ((bytes[index] << 8) | (bytes[index + 1] ?? 0)) & 0xffff
      : bytes[index];
    const units = metrics.widthOf(width);
    const glyphWidth = (units / 1000) * state.size;
    const box = glyphBoxOf(state.matrix, glyphWidth, state.size, state.scale);
    const hit = rects.findIndex((rect) => boxMeetsRect(box, rect));
    const advance = (glyphWidth + state.charSpacing + (width === 32 && !metrics.twoByte ? state.wordSpacing : 0)) * state.scale;
    if (hit >= 0) {
      for (const [position, rect] of rects.entries()) if (boxMeetsRect(box, rect)) perRect[position] += 1;
      flushKept();
      shift += advance;
      removed += 1;
    } else {
      flushShift();
      for (let offset = 0; offset < step && index + offset < bytes.length; offset += 1) kept.push(bytes[index + offset]);
    }
    state.matrix = matrixOf(translateMatrix(advance, 0), state.matrix);
  }
  flushShift();
  flushKept();
  return { runs, removed };
};

const runsToBytes = (runs: TextRun[], size: number, scale: number): Uint8Array => {
  const parts: Uint8Array[] = [Uint8Array.from([0x5b])];
  for (const run of runs) {
    if ("bytes" in run) {
      parts.push(hexToken(run.bytes));
      continue;
    }
    // A TJ number n moves the pen back by n/1000 of the font size, horizontally scaled.
    const factor = (size * scale) / 1000;
    if (factor === 0) continue;
    parts.push(new TextEncoder().encode(` ${Math.round((-run.advance / factor) * 1000) / 1000}`));
  }
  parts.push(Uint8Array.from([0x5d, 0x20, 0x54, 0x4a]));
  return concatBytes(parts);
};

type RedactPass = { bytes: Uint8Array; removed: number; dropped: PDFName[] } | { refuse: "font" | "form" };

// Rewrites one page's content stream in place of the characters and images a rectangle
// meets. Everything the interpreter does not understand is copied through untouched.
const redactStream = (
  doc: PDFDocument,
  page: PDFPage,
  stream: Uint8Array,
  rects: RedactRect[],
  perRect: number[],
): RedactPass => {
  const resources = page.node.Resources();
  const fontDict = resources?.lookupMaybe(PDFName.of("Font"), PDFDict);
  const xobjectDict = resources?.lookupMaybe(PDFName.of("XObject"), PDFDict);
  const metricsCache = new Map<string, FontMetrics | null>();

  const metricsFor = (name: string): FontMetrics | null => {
    if (metricsCache.has(name)) return metricsCache.get(name) ?? null;
    const entry = fontDict?.get(PDFName.of(name.replace(/^\//, "")));
    const dict = entry instanceof PDFRef ? doc.context.lookup(entry) : entry;
    const metrics = dict instanceof PDFDict ? fontMetricsOf(doc, dict) : null;
    metricsCache.set(name, metrics);
    return metrics;
  };

  let ctm: Matrix = IDENTITY_MATRIX;
  const stack: Matrix[] = [];
  let matrix: Matrix = IDENTITY_MATRIX;
  let lineMatrix: Matrix = IDENTITY_MATRIX;
  let size = 0;
  let leading = 0;
  let charSpacing = 0;
  let wordSpacing = 0;
  let horizontal = 100;
  let metrics: FontMetrics | null = null;

  const parts: Uint8Array[] = [];
  let cursor = 0;
  let removed = 0;
  let operands: ContentToken[] = [];
  const used = new Map<string, { kept: number; dropped: number; ref: PDFRef | null }>();

  const text: TextState = { matrix, ctm, size, charSpacing, wordSpacing, scale: 1 };
  const loadText = (): void => {
    text.matrix = matrix;
    text.ctm = ctm;
    text.size = size;
    text.charSpacing = charSpacing;
    text.wordSpacing = wordSpacing;
    text.scale = horizontal / 100;
  };

  // Nothing to take out of this operator: null leaves the bytes exactly as they were.
  const emitText = (operator: string): Uint8Array | "font" | null => {
    if (!metrics) return "font";
    if (operator === "\"") {
      const numbers = numbersOf(operands);
      if (numbers.length >= 2) {
        wordSpacing = numbers[0];
        charSpacing = numbers[1];
      }
    }
    loadText();
    const runs: TextRun[] = [];
    let textRemoved = 0;
    for (const operand of operands) {
      if (operand.type === "string" && operand.bytes) {
        const result = redactString(operand.bytes, metrics, text, rects, perRect);
        textRemoved += result.removed;
        runs.push(...result.runs);
        continue;
      }
      if (operator === "TJ") {
        // A number inside the array moves the pen; it keeps its place between the runs.
        const value = numberOf(operand);
        if (value !== null && value !== 0) runs.push({ advance: (-value / 1000) * text.size * text.scale });
      }
    }
    matrix = text.matrix;
    if (textRemoved === 0) return null;
    removed += textRemoved;
    const body = runsToBytes(runs, text.size, text.scale);
    const prefix: Uint8Array[] = [];
    const encoder = new TextEncoder();
    if (operator === "'") prefix.push(encoder.encode("T* "));
    if (operator === "\"") {
      const numbers = numbersOf(operands);
      prefix.push(encoder.encode(`${numbers[0] ?? 0} Tw ${numbers[1] ?? 0} Tc T* `));
    }
    return concatBytes([...prefix, body]);
  };

  const tokens = tokenizeContent(stream);
  for (const token of tokens) {
    if (token.type !== "word") {
      operands.push(token);
      continue;
    }
    const word = token.word ?? "";
    // A name is written /Name: the tokenizer keeps the slash as its own delimiter, so the
    // word glued to it is a name operand and never an operator.
    const previous = operands[operands.length - 1];
    const isName =
      previous?.type === "other" && previous.end === token.start && stream[previous.start] === 0x2f;
    if (NUMERIC_WORD.test(word) || isName) {
      operands.push(token);
      continue;
    }
    const first = operands.length > 0 ? operands[0].start : token.start;
    const isText = TEXT_OPERATORS.has(word);

    if (isText) {
      parts.push(stream.subarray(cursor, first));
      const emitted = emitText(word);
      if (emitted === "font") return { refuse: "font" };
      parts.push(emitted ?? stream.subarray(first, token.end));
      cursor = token.end;
    } else if (word === "Do") {
      const name = operands.find((operand) => operand.type === "word" && operand.word && !NUMERIC_WORD.test(operand.word));
      const key = name?.word ?? "";
      const entry = xobjectDict?.get(PDFName.of(key.replace(/^\//, "")));
      const object = entry instanceof PDFRef ? doc.context.lookup(entry) : entry;
      const dict = object instanceof PDFRawStream ? object.dict : object instanceof PDFDict ? object : null;
      const subtype = dict?.lookup(PDFName.of("Subtype"));
      const kind = subtype instanceof PDFName ? subtype.asString() : "";
      const box = glyphBoxOf(ctm, 1, 1, 1);
      const meets = rects.some((rect) => boxMeetsRect(box, rect));
      if (kind === "/Form" && meets) return { refuse: "form" };
      if (kind === "/Image" && meets) {
        parts.push(stream.subarray(cursor, first));
        cursor = token.end;
        const record = used.get(key) ?? { kept: 0, dropped: 0, ref: entry instanceof PDFRef ? entry : null };
        record.dropped += 1;
        used.set(key, record);
        for (const [position, rect] of rects.entries()) if (boxMeetsRect(box, rect)) perRect[position] += 1;
        removed += 1;
      } else if (kind === "/Image") {
        const record = used.get(key) ?? { kept: 0, dropped: 0, ref: entry instanceof PDFRef ? entry : null };
        record.kept += 1;
        used.set(key, record);
      }
    } else {
      switch (word) {
        case "q":
          stack.push(ctm);
          break;
        case "Q":
          ctm = stack.pop() ?? IDENTITY_MATRIX;
          break;
        case "cm": {
          const values = numbersOf(operands).slice(-6);
          if (values.length === 6) {
            ctm = matrixOf(values as unknown as Matrix, ctm);
          }
          break;
        }
        case "BT":
          matrix = IDENTITY_MATRIX;
          lineMatrix = IDENTITY_MATRIX;
          break;
        case "Tm": {
          const values = numbersOf(operands).slice(-6);
          if (values.length === 6) {
            matrix = values as unknown as Matrix;
            lineMatrix = matrix;
          }
          break;
        }
        case "Td":
        case "TD": {
          const [tx, ty] = numbersOf(operands).slice(-2);
          if (typeof tx === "number" && typeof ty === "number") {
            if (word === "TD") leading = -ty;
            lineMatrix = matrixOf(translateMatrix(tx, ty), lineMatrix);
            matrix = lineMatrix;
          }
          break;
        }
        case "T*":
          lineMatrix = matrixOf(translateMatrix(0, -leading), lineMatrix);
          matrix = lineMatrix;
          break;
        case "TL": {
          const [value] = numbersOf(operands).slice(-1);
          if (typeof value === "number") leading = value;
          break;
        }
        case "Tc": {
          const [value] = numbersOf(operands).slice(-1);
          if (typeof value === "number") charSpacing = value;
          break;
        }
        case "Tw": {
          const [value] = numbersOf(operands).slice(-1);
          if (typeof value === "number") wordSpacing = value;
          break;
        }
        case "Tz": {
          const [value] = numbersOf(operands).slice(-1);
          if (typeof value === "number") horizontal = value;
          break;
        }
        case "Tf": {
          const name = operands.find((operand) => operand.type === "word" && operand.word && !NUMERIC_WORD.test(operand.word));
          const [value] = numbersOf(operands).slice(-1);
          metrics = name?.word ? metricsFor(name.word) : null;
          if (typeof value === "number") size = value;
          if (!metrics) return { refuse: "font" };
          break;
        }
        default:
          break;
      }
    }
    operands = [];
  }
  parts.push(stream.subarray(cursor));

  const dropped: PDFName[] = [];
  if (xobjectDict) {
    for (const [name, record] of used) {
      if (record.dropped === 0 || record.kept > 0) continue;
      const key = PDFName.of(name.replace(/^\//, ""));
      xobjectDict.delete(key);
      dropped.push(key);
      // The pixels themselves go too: once nothing points at the image, its stream is
      // replaced by an empty one, so the picture cannot be lifted out of the file. The
      // object is emptied rather than removed, because removing it would leave a hole in
      // the file's numbering that a strict reader stumbles on.
      if (record.ref && referencesTo(doc, record.ref) === 0) {
        doc.context.assign(record.ref, doc.context.flateStream(new Uint8Array(0)));
      }
    }
  }
  return { bytes: concatBytes(parts), removed, dropped };
};

// How many objects point at this one. Used only after a dropped image has left its page's
// resources: an image nothing points at any more is deleted from the file, not just hidden.
const referencesTo = (doc: PDFDocument, target: PDFRef): number => {
  const wanted = target.toString();
  let count = 0;
  const visit = (object: unknown, depth: number): void => {
    if (depth > 8) return;
    if (object instanceof PDFRef) {
      if (object.toString() === wanted) count += 1;
      return;
    }
    if (object instanceof PDFDict) {
      for (const [, value] of object.entries()) visit(value, depth + 1);
      return;
    }
    if (object instanceof PDFArray) {
      for (const value of object.asArray()) visit(value, depth + 1);
      return;
    }
    if (object instanceof PDFRawStream) visit(object.dict, depth + 1);
  };
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (ref.toString() === wanted) continue;
    visit(object, 0);
  }
  return count;
};

// Read back with a text reader, not trusted from the writer: if any text still meets a
// redacted rectangle, the run reports a failure and writes nothing. The black box alone is
// not the proof.
// The reader returns text runs — usually a word or a fragment of a line — with one box each,
// not one box per glyph. So the check is a lower bound on what was removed: every surviving
// run is laid out with the same baseline box model the remover used for glyphs
// (REDACT_DESCENT..REDACT_ASPECT of the font size), and a run that meets a rectangle at all
// means a glyph of it is still there. A per-character proof is made in the tests, where a
// single glyph is cut out of the middle of a word and the surviving letters are extracted.
const redactedTextLeft = async (bytes: Uint8Array, rects: RedactRect[]): Promise<string | null> => {
  let doc: PdfjsTextDocument | null = null;
  try {
    const pdfjs = await loadTextPdfjs();
    doc = await pdfjs.getDocument(pdfjsTextOptions(bytes)).promise;
    const pages = [...new Set(rects.map((rect) => rect.page))];
    for (const pageNumber of pages) {
      const detail = await doc.getPage(pageNumber);
      const content = await detail.getTextContent();
      for (const item of content.items) {
        const text = item.str ?? "";
        if (text.trim().length === 0) continue;
        const transform = item.transform ?? [];
        const size = Math.hypot(transform[2] ?? 0, transform[3] ?? 0);
        const width = item.width ?? 0;
        if (size <= 0 || width <= 0) continue;
        const x0 = transform[4] ?? 0;
        const x1 = x0 + width;
        const baseline = transform[5] ?? 0;
        const y0 = baseline + REDACT_DESCENT * size;
        const y1 = baseline + REDACT_ASPECT * size;
        for (const rect of rects) {
          if (rect.page !== pageNumber) continue;
          const overlapX = Math.min(x1, rect.x + rect.width) - Math.max(x0, rect.x);
          const overlapY = Math.min(y1, rect.y + rect.height) - Math.max(y0, rect.y);
          if (overlapX <= 0 || overlapY <= 0) continue;
          if (overlapX * overlapY > REDACT_LEAK_AREA) {
            return `page ${pageNumber} still shows "${text.slice(0, 40)}" inside a redacted rectangle`;
          }
        }
      }
    }
    return null;
  } catch (cause) {
    if (cause instanceof Error && cause.name === "PasswordException") {
      return "the redacted PDF came back password-protected";
    }
    return "the redacted PDF could not be read back to check the removal";
  } finally {
    await doc?.destroy().catch(() => undefined);
  }
};

// Both redaction entry points share this body: one is handed rectangles, the other is handed
// phrases that are first bound to rectangles. From the rectangle list on, the proof is the
// same — the glyphs are cut out of the stream, the boxes are drawn, and a reader checks that
// nothing survived inside them.
const redactRectangles = async (
  file: PdfInput,
  rects: RedactRect[],
  wording: { removed: string },
): Promise<EngineResult> => {
  // The input is read from a copy and compared with a snapshot at the end: the original file
  // is never written, and a run that would change it writes nothing.
  const before = file.bytes.slice();
  let doc: PDFDocument;
  try {
    doc = await loadPdf(before.slice(), { updateMetadata: false });
  } catch (cause) {
    const encrypted =
      cause instanceof EncryptedPDFError ||
      (cause instanceof Error && (cause.name === "EncryptedPDFError" || /encrypt/i.test(cause.message)));
    if (encrypted) {
      return failed(
        "unreadable_pdf",
        "this PDF is password-protected, so its pages cannot be rewritten; unlock it first and redact the unlocked copy",
      );
    }
    return unreadable(cause);
  }

  const total = doc.getPageCount();
  const pages = doc.getPages();
  for (const [index, rect] of rects.entries()) {
    if (rect.page > total) {
      return failed("invalid_pages", `rectangle ${index + 1} names page ${rect.page} in a ${total}-page PDF; nothing was written`);
    }
    const page = pages[rect.page - 1];
    const rotation = page.getRotation().angle % 360;
    if (rotation !== 0) {
      return failed(
        "page_rotated",
        `rectangle ${index + 1} names page ${rect.page}, which is rotated ${rotation} degrees; a rectangle is measured in the page's unrotated space, so this build refuses it rather than guessing where it lands; nothing was written`,
      );
    }
    const { width, height } = page.getSize();
    if (
      rect.x + rect.width > width + REDACT_FIT_TOLERANCE ||
      rect.y + rect.height > height + REDACT_FIT_TOLERANCE
    ) {
      return failed(
        "invalid_rect",
        `rectangle ${index + 1} reaches past the ${Math.round(width)}x${Math.round(height)} point page ${rect.page}; it is refused rather than clipped; nothing was written`,
      );
    }
  }

  const perRect = rects.map(() => 0);
  const warnings: string[] = [];
  const redactedPages: number[] = [];

  for (const pageNumber of [...new Set(rects.map((rect) => rect.page))].sort((a, b) => a - b)) {
    const page = pages[pageNumber - 1];
    const pageIndexes = rects.map((rect, index) => (rect.page === pageNumber ? index : -1)).filter((index) => index >= 0);
    const pageRects = pageIndexes.map((index) => rects[index]);
    const decoded = decodedContents(doc, page);
    if (decoded === "unsupported") {
      return failed(
        "unsupported_content",
        `page ${pageNumber} has a content stream this build cannot rewrite, so nothing was written`,
      );
    }
    if (decoded === null) continue;
    const pageCounts = pageIndexes.map(() => 0);
    const pass = redactStream(doc, page, decoded, pageRects, pageCounts);
    if ("refuse" in pass) {
      if (pass.refuse === "form") {
        return failed(
          "unsupported_content",
          `page ${pageNumber} draws a form XObject that meets a redacted rectangle; this build cannot prove the text inside a form was removed, so nothing was written`,
        );
      }
      return failed(
        "unsupported_font",
        `page ${pageNumber} uses a font whose character widths cannot be read; without them the glyph boxes would be a guess, so nothing was written`,
      );
    }
    for (const [position, count] of pageCounts.entries()) perRect[pageIndexes[position]] += count;
    if (pass.removed === 0) continue;
    page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.flateStream(pass.bytes)));
    for (const index of pageIndexes) {
      const rect = rects[index];
      page.drawRectangle({ x: rect.x, y: rect.y, width: rect.width, height: rect.height, color: rgb(0, 0, 0) });
    }
    redactedPages.push(pageNumber);
  }

  const empty = perRect.map((count, index) => ({ count, index })).filter((entry) => entry.count === 0);
  if (empty.length > 0) {
    const which = empty.map((entry) => entry.index + 1).join(", ");
    return failed(
      "nothing_to_redact",
      `rectangle${empty.length === 1 ? "" : "s"} ${which} covered no text or image this build can remove, so nothing was written and no partly redacted file was handed back`,
    );
  }
  if (redactedPages.length === 0) {
    return failed("nothing_to_redact", "the chosen rectangles covered nothing removable, so nothing was written");
  }

  // Written without object streams: pdf-lib renumbers the compressed objects of the file it
  // read and leaves cross-reference entries pointing at an object stream that is no longer
  // there, which strict readers report as an invalid object. A plain cross-reference table
  // has no such entries.
  const bytes = await doc.save({ useObjectStreams: false });
  const check = await loadPdf(bytes).catch(() => null);
  if (!check) return failed("redaction_failed", "the redacted PDF could not be reopened, so nothing was written");
  if (check.getPageCount() !== total) {
    return failed("redaction_failed", "the redacted PDF lost a page, so nothing was written");
  }
  const left = await redactedTextLeft(bytes, rects);
  if (left) return failed("redaction_failed", `${left}; nothing was written`);
  if (!sameBytes(file.bytes, before)) {
    return failed("input_mutated", "the input PDF changed while it was redacted, so nothing was written");
  }

  const stem = cleanNameStem(originalStem(file.name)).stem;
  const name = `${isNameStem(stem) ? stem : "document"}-redacted.pdf`;
  warnings.unshift(
    `${perRect.reduce((sum, count) => sum + count, 0)} piece${perRect.reduce((sum, count) => sum + count, 0) === 1 ? "" : "s"} of text or image removed by ${rects.length} rectangle${rects.length === 1 ? "" : "s"} on page ${redactedPages.join(", ")}, then covered with black`,
    wording.removed,
  );
  return { ok: true, verified: true, outputs: [{ name, bytes }], warnings };
};

const redactBasic = async (order: Order): Promise<EngineResult> => {
  const files = inputsOf(order);
  if (files.length !== 1) {
    return failed("invalid_files", "redact-basic takes exactly one PDF and nothing was written");
  }
  const rects = redactRectsOf(order.params?.rects);
  if (typeof rects === "string") return failed("invalid_rect", rects);
  return redactRectangles(files[0], rects, {
    removed:
      "only the rectangles named in the order were touched: no text was searched for, no page was re-flowed and nothing else on the page was changed",
  });
};

// Binding a phrase to a rectangle is done on the reader's own runs, not on a guess: a phrase
// is accepted only when it covers whole printed runs, so the rectangle it produces holds the
// phrase and nothing else. A phrase that shares a run with other text cannot be cut out
// without cutting that text too, so it is refused instead of being widened.
type SpanRun = { index: number; start: number; end: number; x0: number; x1: number; baseline: number; size: number };

const runsOfPage = async (
  doc: PdfjsTextDocument,
  pageNumber: number,
): Promise<{ text: string; runs: SpanRun[] }> => {
  const page = await doc.getPage(pageNumber);
  const content = await page.getTextContent();
  const runs: SpanRun[] = [];
  let text = "";
  for (const [index, item] of content.items.entries()) {
    const str = (item.str ?? "").replace(/\s+/g, " ").trim();
    if (str.length === 0) continue;
    const transform = item.transform ?? [];
    const size = Math.hypot(transform[2] ?? 0, transform[3] ?? 0);
    const width = item.width ?? 0;
    if (size <= 0 || width <= 0) continue;
    const x0 = transform[4] ?? 0;
    if (text.length > 0) text += " ";
    runs.push({ index, start: text.length, end: text.length + str.length, x0, x1: x0 + width, baseline: transform[5] ?? 0, size });
    text += str;
  }
  return { text, runs };
};

const bindRedactSpans = async (
  bytes: Uint8Array,
  spans: RedactSpan[],
): Promise<{ ok: true; rects: RedactRect[] } | { ok: false; code: string; message: string }> => {
  let doc: PdfjsTextDocument | null = null;
  try {
    const pdfjs = await loadTextPdfjs();
    doc = await pdfjs.getDocument(pdfjsTextOptions(bytes)).promise;
    const total = doc.numPages;
    for (const span of spans) {
      if (span.page > total) {
        return {
          ok: false,
          code: "invalid_pages",
          message: `"${span.text.slice(0, 40)}" names page ${span.page} in a ${total}-page PDF; nothing was written`,
        };
      }
    }
    const rects: RedactRect[] = [];
    for (const pageNumber of [...new Set(spans.map((span) => span.page))].sort((left, right) => left - right)) {
      const { text, runs } = await runsOfPage(doc, pageNumber);
      for (const span of spans.filter((entry) => entry.page === pageNumber)) {
        const needle = span.text.replace(/\s+/g, " ").trim();
        let from = text.indexOf(needle);
        if (from < 0) {
          return {
            ok: false,
            code: "nothing_to_redact",
            message: `"${needle.slice(0, 40)}" is not printed on page ${pageNumber}, so nothing was written; no phrase is searched for across pages`,
          };
        }
        while (from >= 0) {
          const to = from + needle.length;
          const touched = runs.filter((run) => run.end > from && run.start < to);
          if (touched.length === 0) {
            return { ok: false, code: "nothing_to_redact", message: `"${needle.slice(0, 40)}" could not be tied to printed text on page ${pageNumber}; nothing was written` };
          }
          for (const run of touched) {
            const before = run.start < from ? text.slice(run.start, from) : "";
            const after = run.end > to ? text.slice(to, run.end) : "";
            if (`${before}${after}`.trim().length > 0) {
              return {
                ok: false,
                code: "invalid_param",
                message: `"${needle.slice(0, 40)}" shares one printed run with "${`${before}${after}`.trim().slice(0, 40)}" on page ${pageNumber}; removing it would remove that text too, so nothing was written`,
              };
            }
          }
          const baselines = touched.map((run) => run.baseline);
          if (Math.max(...baselines) - Math.min(...baselines) > 0.5) {
            return {
              ok: false,
              code: "invalid_param",
              message: `"${needle.slice(0, 40)}" runs across more than one line on page ${pageNumber}, so one rectangle cannot cover it; nothing was written`,
            };
          }
          const size = Math.max(...touched.map((run) => run.size));
          const x = Math.min(...touched.map((run) => run.x0));
          const width = Math.max(...touched.map((run) => run.x1)) - x;
          const baseline = Math.max(...baselines);
          rects.push({
            page: pageNumber,
            x,
            y: baseline + REDACT_DESCENT * size,
            width,
            height: (REDACT_ASPECT - REDACT_DESCENT) * size,
          });
          from = text.indexOf(needle, to);
        }
      }
    }
    return { ok: true, rects };
  } catch {
    return { ok: false, code: "unreadable_pdf", message: "this PDF's text cannot be read back to place the rectangles, so nothing was written" };
  } finally {
    await doc?.destroy().catch(() => undefined);
  }
};

// The AI engine names phrases and pages; this turns them into rectangles on the reader's runs
// and runs the same cut-out, black-box and read-back proof the rectangle order uses. Every
// occurrence of a phrase on its page is bound, so a repeated name is redacted everywhere it
// is named.
export const redactPhrasesInPdf = async (request: {
  bytes: Uint8Array;
  name?: string;
  spans: RedactSpan[];
}): Promise<EngineResult> => {
  if (request.spans.length === 0) {
    return failed("invalid_param", "no phrase was named to redact, so nothing was written");
  }
  if (request.spans.length > REDACT_RECT_LIMIT) {
    return failed(
      "invalid_param",
      `${request.spans.length} phrases were named and one run redacts at most ${REDACT_RECT_LIMIT}; nothing was written`,
    );
  }
  const bound = await bindRedactSpans(request.bytes, request.spans);
  if (!bound.ok) return failed(bound.code, bound.message);
  return redactRectangles(
    { name: request.name, bytes: request.bytes },
    bound.rects,
    {
      removed: `the ${request.spans.length} phrase${request.spans.length === 1 ? "" : "s"} the model named were bound to their printed runs, removed from the text layer and covered with black; nothing was searched for beyond those phrases and no page was re-flowed`,
    },
  );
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
  compress,
  protect,
  unlock,
  editText,
  pdfToJson,
  autoRename,
  extractImages,
  extractTablesBasic,
  batchStamp,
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
