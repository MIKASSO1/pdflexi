import { runCapability } from "../../core/engines/setup";
import { parsePageRange, splitFileNames } from "./pageRange";

// Tools are identified by capability id, never by a display name or a list position.
export const isMergeTool = (tool: { capabilityId?: string } | null | undefined): boolean =>
  tool?.capabilityId === "merge";

// The tools whose engine runs locally today: merge and rotate hand back one PDF,
// split hands back one PDF per page, watermark, page numbers and repair rewrite the file.
export const RUNNABLE_PDF_TOOLS = ["merge", "split", "rotate", "watermark", "page-numbers", "repair"] as const;
export type RunnablePdfTool = (typeof RUNNABLE_PDF_TOOLS)[number];
export type PageToolId = Exclude<RunnablePdfTool, "merge">;

const TOOL_LABELS: Record<PageToolId, string> = {
  split: "Split",
  rotate: "Rotate",
  watermark: "Watermark",
  "page-numbers": "Page numbers",
  repair: "Repair",
};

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

const downloadPdf = (bytes: Uint8Array, filename: string) => {
  const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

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

export async function runPdfToolFromPicker(tool: PageToolId): Promise<void> {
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

  outcome.outputs.forEach((bytes, index) => {
    downloadPdf(bytes, fileNames[index] ?? fileNames[0]);
  });
}
