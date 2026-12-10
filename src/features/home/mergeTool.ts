import { runCapability } from "../../core/engines/setup";

// Tools are identified by capability id, never by a display name or a list position.
export const isMergeTool = (tool: { capabilityId?: string } | null | undefined): boolean =>
  tool?.capabilityId === "merge";

// The tools whose engine runs locally today: merge and rotate hand back one PDF,
// split hands back one PDF per page.
export const RUNNABLE_PDF_TOOLS = ["merge", "split", "rotate"] as const;
export type RunnablePdfTool = (typeof RUNNABLE_PDF_TOOLS)[number];
export type PageToolId = Exclude<RunnablePdfTool, "merge">;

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
  const label = tool === "split" ? "Split" : "Rotate";
  const files = await pickPdfFiles(false);
  if (files.length === 0) return;

  const file = files[0];
  const input = { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };

  let pageCount: number;
  try {
    // PERF: pdf-lib stays out of the initial bundle, as in engines/setup.
    const { PDFDocument } = await import("pdf-lib");
    pageCount = (await PDFDocument.load(input.bytes)).getPageCount();
  } catch {
    alert(`${label} failed: this file could not be read as a PDF`);
    return;
  }
  if (pageCount === 0) {
    alert(`${label} failed: this PDF has no pages`);
    return;
  }

  // The click carries no page or angle input yet: split gives one PDF per page and
  // rotate turns every page a quarter turn clockwise.
  const params =
    tool === "split"
      ? { files: [input], mode: "each" }
      : { files: [input], pages: { from: 1, to: pageCount }, angle: 90 };

  const outcome = await runCapability(tool, params, `${label} PDF from the tools list`);
  if (!outcome.ok || outcome.outputs.length === 0) {
    alert(`${label} failed: ${outcome.message ?? outcome.status}`);
    return;
  }

  const base = file.name.replace(/\.pdf$/i, "") || "document";
  outcome.outputs.forEach((bytes, index) => {
    downloadPdf(bytes, tool === "split" ? `${base}-page-${index + 1}.pdf` : `${base}-rotated.pdf`);
  });
}
