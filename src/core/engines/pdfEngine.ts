import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import type { Engine, EngineResult, Order } from "../capabilities/contract.mjs";
import { renderPdfPagesToJpeg } from "./pdfPageRenderer.ts";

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

const RUN = {
  merge,
  split,
  rotate,
  watermark,
  pageNumbers,
  repair,
  imagesToPdf,
  pdfToImages,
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
