import { PDFDocument, degrees } from "pdf-lib";
import type { Engine, EngineResult, Order } from "../capabilities/contract.mjs";

type PdfInput = { name?: string; bytes: Uint8Array };
type PageSelection = number[] | { from: number; to: number };

const OPS = ["merge", "split", "rotate"] as const;
const ANGLES = [90, 180, 270] as const;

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

const RUN = { merge, split, rotate } as const;

export const pdfEngine: Engine = {
  id: "pdf",
  supports: (capability) => capability.engine === "pdf" && OPS.includes(capability.op as (typeof OPS)[number]),
  execute: async ({ capability, order }) => {
    const run = RUN[capability.op as keyof typeof RUN];
    if (!run) {
      return failed("unsupported_op", `the pdf engine does not implement ${capability.op ?? "this op"} yet`);
    }
    return run(order);
  },
};
