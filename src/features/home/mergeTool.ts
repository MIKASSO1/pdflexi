import { runCapability } from "../../core/engines/setup";
import { MAX_PAGES_PER_RENDER } from "../../core/engines/pdfPageRenderer.ts";
import { parsePageRange, splitFileNames } from "./pageRange";

// Tools are identified by capability id, never by a display name or a list position.
export const isMergeTool = (tool: { capabilityId?: string } | null | undefined): boolean =>
  tool?.capabilityId === "merge";

// The tools whose engine runs locally today: merge and rotate hand back one PDF,
// split hands back one PDF per page, watermark, page numbers and repair rewrite the file.
export const RUNNABLE_PDF_TOOLS = [
  "merge",
  "split",
  "rotate",
  "watermark",
  "page-numbers",
  "repair",
  "jpg-to-pdf",
  "pdf-to-jpg",
] as const;
export type RunnablePdfTool = (typeof RUNNABLE_PDF_TOOLS)[number];
export type PageToolId = Exclude<RunnablePdfTool, "merge">;

const TOOL_LABELS: Record<PageToolId, string> = {
  split: "Split",
  rotate: "Rotate",
  watermark: "Watermark",
  "page-numbers": "Page numbers",
  repair: "Repair",
  "jpg-to-pdf": "JPG to PDF",
  "pdf-to-jpg": "PDF to JPG",
};

// JPEG for the tools list defaults: 150 dpi keeps an A4 page around 1240x1754, and 90
// is the quality where text stays sharp without doubling the file.
export const PDF_TO_JPG_DPI = 150;
export const PDF_TO_JPG_QUALITY = 90;

const IMAGE_ACCEPT = "image/jpeg,image/png,.jpg,.jpeg,.png";

export const WATERMARK_TEXT_LIMIT = 100;

const readPageCount = async (bytes: Uint8Array): Promise<number> => {
  // PERF: pdf-lib stays out of the initial bundle, as in engines/setup.
  const { PDFDocument } = await import("pdf-lib");
  return (await PDFDocument.load(bytes)).getPageCount();
};

export const isRunnablePdfTool = (
  tool: { capabilityId?: string } | null | undefined,
): tool is { capabilityId: RunnablePdfTool } =>
  RUNNABLE_PDF_TOOLS.includes(tool?.capabilityId as RunnablePdfTool);

const pickPdfFiles = (multiple = true): Promise<File[]> =>
  new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/pdf,.pdf";
    input.multiple = multiple;
    input.style.display = "none";
    let settled = false;
    const finish = (files: File[]) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener("change", () => finish([...(input.files ?? [])]));
    input.addEventListener("cancel", () => finish([]));
    document.body.appendChild(input);
    input.click();
    window.addEventListener("focus", () => setTimeout(() => finish([...(input.files ?? [])]), 500), { once: true });
  });

// JPG to PDF takes several images in one go: the picker is multiple, and only JPEG/PNG are
// offered because those are the two formats pdf-lib can embed.
const pickImageFiles = (): Promise<File[]> =>
  new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = IMAGE_ACCEPT;
    input.multiple = true;
    input.style.display = "none";
    let settled = false;
    const finish = (files: File[]) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener("change", () => finish([...(input.files ?? [])]));
    input.addEventListener("cancel", () => finish([]));
    document.body.appendChild(input);
    input.click();
    window.addEventListener("focus", () => setTimeout(() => finish([...(input.files ?? [])]), 500), { once: true });
  });

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

const downloadPdf = (bytes: Uint8Array, filename: string) =>
  downloadBlob(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }), filename);

const downloadJpeg = (bytes: Uint8Array, filename: string) =>
  downloadBlob(new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }), filename);

export async function runMergeFromPicker(): Promise<void> {
  const files = await pickPdfFiles();
  if (files.length === 0) return;
  if (files.length < 2) {
    alert("Merge needs at least two PDF files.");
    return;
  }

  const inputs = await Promise.all(
    files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })),
  );

  const outcome = await runCapability("merge", { files: inputs }, "Merge PDF from the tools list");
  if (!outcome.ok || outcome.outputs.length === 0) {
    alert(`Merge failed: ${outcome.message ?? outcome.status}`);
    return;
  }

  downloadPdf(outcome.outputs[0], "merged.pdf");
}

// JPG to PDF reads images, not a PDF, so it branches before the PDF picker.
const runImagesToPdf = async (): Promise<void> => {
  const files = await pickImageFiles();
  if (files.length === 0) return;

  const inputs = await Promise.all(
    files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) })),
  );

  const outcome = await runCapability("jpg-to-pdf", { files: inputs }, "JPG to PDF from the tools list");
  if (!outcome.ok || outcome.outputs.length === 0) {
    alert(`JPG to PDF failed: ${outcome.message ?? outcome.status}`);
    return;
  }

  downloadPdf(outcome.outputs[0], "images.pdf");
};

export async function runPdfToolFromPicker(tool: PageToolId): Promise<void> {
  if (tool === "jpg-to-pdf") {
    await runImagesToPdf();
    return;
  }

  const label = TOOL_LABELS[tool];
  const files = await pickPdfFiles(false);
  if (files.length === 0) return;

  const file = files[0];
  const input = { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
  const base = file.name.replace(/\.pdf$/i, "") || "document";
  const params: Record<string, unknown> = { files: [input] };
  let fileNames: string[] = [];

  if (tool === "watermark") {
    const text = (window.prompt("Watermark text:") ?? "").trim();
    if (text.length === 0 || text.length > WATERMARK_TEXT_LIMIT) return;
    params.text = text;
    fileNames = ["watermarked.pdf"];
  } else if (tool === "page-numbers") {
    fileNames = ["numbered.pdf"];
  } else if (tool === "repair") {
    fileNames = ["repaired.pdf"];
  } else {
    let pageCount: number;
    try {
      pageCount = await readPageCount(input.bytes);
    } catch {
      alert(`${label} failed: this file could not be read as a PDF`);
      return;
    }
    if (pageCount === 0) {
      alert(`${label} failed: this PDF has no pages`);
      return;
    }

    if (tool === "rotate") {
      params.pages = { from: 1, to: pageCount };
      params.angle = 90;
      fileNames = [`${base}-rotated.pdf`];
    } else if (tool === "pdf-to-jpg") {
      const answer = window.prompt(
        "Pages to convert (e.g. 3 or 2-5). Leave empty for all pages:",
        "",
      );
      if (answer === null) return;
      // An empty answer converts the whole document; a page past the end cancels quietly.
      const selection = parsePageRange(answer, pageCount);
      if (!selection) return;
      const selected =
        selection.mode === "each"
          ? pageCount
          : Array.isArray(selection.pages)
            ? selection.pages.length
            : selection.pages.to - selection.pages.from + 1;
      if (selected > MAX_PAGES_PER_RENDER) {
        alert(
          `That is ${selected} pages. Choose at most ${MAX_PAGES_PER_RENDER} pages, e.g. 1-10.`,
        );
        return;
      }
      if (selection.mode === "ranges") params.pages = selection.pages;
      params.dpi = PDF_TO_JPG_DPI;
      params.quality = PDF_TO_JPG_QUALITY;
    } else {
      const answer = window.prompt(
        "Pages to extract, e.g. 3 or 2-5. Leave empty to split every page:",
        "",
      );
      if (answer === null) return;
      // Bad input (letters, an empty span, a page past the end) cancels without a file.
      const selection = parsePageRange(answer, pageCount);
      if (!selection) return;
      params.mode = selection.mode;
      if (selection.mode === "ranges") params.pages = selection.pages;
      fileNames = splitFileNames(selection, pageCount, base);
    }
  }

  const outcome = await runCapability(tool, params, `${label} PDF from the tools list`);
  if (!outcome.ok || outcome.outputs.length === 0) {
    alert(`${label} failed: ${outcome.message ?? outcome.status}`);
    return;
  }

  if (tool === "pdf-to-jpg") {
    // One image per page, numbered in page order; several pages arrive as one archive.
    const imageName = (index: number) => `${base}-page-${String(index + 1).padStart(3, "0")}.jpg`;
    if (outcome.outputs.length === 1) {
      downloadJpeg(outcome.outputs[0], imageName(0));
      return;
    }
    const { zipOutputs } = await import("../../core/engines/zipOutputs");
    const archive = await zipOutputs(
      outcome.outputs.map((bytes, index) => ({ name: imageName(index), bytes })),
    );
    downloadBlob(archive, `${base}-jpg.zip`);
    return;
  }

  // Several files come back only from a whole-document split: one archive, one download,
  // named page-1.pdf, page-2.pdf and so on inside it.
  if (outcome.outputs.length > 1) {
    const { zipOutputs } = await import("../../core/engines/zipOutputs");
    const archive = await zipOutputs(
      outcome.outputs.map((bytes, index) => ({ name: `page-${index + 1}.pdf`, bytes })),
    );
    downloadBlob(archive, `${base}-pages.zip`);
    return;
  }

  outcome.outputs.forEach((bytes, index) => {
    downloadPdf(bytes, fileNames[index] ?? fileNames[0]);
  });
}
