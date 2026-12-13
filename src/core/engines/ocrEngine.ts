// PDF pages to text: pdf.js draws the page onto a canvas the caller provides, and
// tesseract.js reads the pixels. Nothing here imports a canvas implementation, so the
// browser passes the DOM canvas and a Node test passes @napi-rs/canvas. Language data
// comes from local files only (public/tessdata); no request leaves the machine.

import type { Engine, EngineResult, Order } from "../capabilities/contract.mjs";

export type OcrCanvas = {
  width: number;
  height: number;
  getContext(contextId: "2d"): CanvasRenderingContext2D | null;
  toBuffer?(type?: string): Uint8Array;
  toDataURL?(type?: string, quality?: number): string;
};

export type OcrRequest = {
  bytes: Uint8Array;
  // 1-based page numbers; undefined means every page.
  pages?: number[];
  language?: string;
  signal?: AbortSignal;
  // A directory of .traineddata files: a path in Node, a URL in the browser.
  langPath?: string;
  // pdf.js standard-font directory, so glyphs draw without its UnknownErrorException.
  standardFontDataUrl?: string;
  // Tests and non-DOM hosts pass their own canvas; the browser uses document.createElement.
  createCanvas?: () => OcrCanvas | null;
};

export type OcrLanguage = "en" | "ar" | "fr";

export const DEFAULT_OCR_LANGUAGE: OcrLanguage = "en";
export const MAX_OCR_PAGES = 50;

const TESSDATA: Record<OcrLanguage, string> = {
  en: "eng",
  ar: "ara",
  fr: "fra",
};
const DEFAULT_LANG_PATH = "./tessdata";
const DEFAULT_FONT_PATH = "./pdfjs/standard_fonts/";

// The browser reads these as URLs beside the page; a Node host (tests, a desktop shell)
// has no origin, so the same folders are resolved from the working directory.
const localPath = (relative: string, fallback: string): string => {
  if (typeof window !== "undefined") return fallback;
  const cwd = (globalThis as { process?: { cwd?: () => string } }).process?.cwd;
  return typeof cwd === "function"
    ? `${cwd()}/${relative}${fallback.endsWith("/") ? "/" : ""}`
    : fallback;
};
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];

export type OcrFailureCode =
  | "aborted"
  | "canvas_unavailable"
  | "input_mutated"
  | "invalid_files"
  | "nothing_to_ocr"
  | "too_many_pages"
  | "unreadable_pdf"
  | "unsupported_language";

export type OcrResult =
  | {
      ok: true;
      text: string;
      language: OcrLanguage;
      traineddata: string;
      pages: number[];
      confidence: number;
    }
  | {
      ok: false;
      code: OcrFailureCode;
      message: string;
      language?: OcrLanguage;
    };

const fail = (
  code: OcrFailureCode,
  message: string,
  language?: OcrLanguage,
): OcrResult => ({
  ok: false,
  code,
  message,
  ...(language ? { language } : {}),
});

const languageOf = (
  raw: unknown,
): { language: OcrLanguage; traineddata: string } | OcrResult => {
  if (raw === undefined)
    return {
      language: DEFAULT_OCR_LANGUAGE,
      traineddata: TESSDATA[DEFAULT_OCR_LANGUAGE],
    };
  if (raw === "en" || raw === "ar" || raw === "fr")
    return { language: raw, traineddata: TESSDATA[raw] };
  return fail(
    "unsupported_language",
    `OCR has language data for en, ar and fr; ${JSON.stringify(raw)} has none`,
  );
};

type PdfjsModule = typeof import("pdfjs-dist");

let pdfjsPromise: Promise<PdfjsModule> | null = null;

const loadPdfjs = (): Promise<PdfjsModule> => {
  pdfjsPromise ??= (async () => {
    if (typeof window === "undefined") {
      const legacySpecifier = ["pdfjs-dist", "legacy", "build", "pdf.mjs"].join(
        "/",
      );
      return (await import(/* @vite-ignore */ legacySpecifier)) as PdfjsModule;
    }
    return await import("pdfjs-dist");
  })();
  return pdfjsPromise;
};

const pngOf = (canvas: OcrCanvas): Uint8Array | null => {
  if (typeof canvas.toBuffer === "function")
    return canvas.toBuffer("image/png");
  if (typeof canvas.toDataURL === "function") {
    const data = canvas.toDataURL("image/png").split(",")[1];
    if (!data) return null;
    return new Uint8Array(Buffer.from(data, "base64"));
  }
  return null;
};

const browserCanvas = (): OcrCanvas | null => {
  if (typeof document === "undefined") return null;
  return document.createElement("canvas") as unknown as OcrCanvas;
};

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
};

const indexesOf = (pages: number[] | undefined, total: number): number[] => {
  const wanted =
    pages ?? Array.from({ length: total }, (_, index) => index + 1);
  return [...new Set(wanted)]
    .filter((page) => page >= 1 && page <= total)
    .sort((a, b) => a - b);
};

export async function ocrDocument(request: OcrRequest): Promise<OcrResult> {
  const resolved = languageOf(request.language);
  if ("ok" in resolved) return resolved;
  const { language, traineddata } = resolved;

  if (request.signal?.aborted)
    return fail("aborted", "the run was aborted", language);
  if (!(request.bytes instanceof Uint8Array) || request.bytes.length === 0) {
    return fail(
      "invalid_files",
      "OCR needs one PDF, and none was given",
      language,
    );
  }

  // The caller's bytes are read twice: a snapshot to detect a change, and a working copy
  // the OCR pipeline actually consumes. The original is never written to.
  const snapshot = new Uint8Array(request.bytes);
  const working = new Uint8Array(request.bytes);

  const makeCanvas = request.createCanvas ?? browserCanvas;
  const pdfjs = await loadPdfjs();
  let pdf: Awaited<ReturnType<PdfjsModule["getDocument"]>["promise"]>;
  try {
    pdf = await pdfjs.getDocument({
      data: working.slice(),
      isEvalSupported: false,
      useSystemFonts: false,
      disableFontFace: true,
      standardFontDataUrl:
        request.standardFontDataUrl ??
        localPath("public/pdfjs/standard_fonts", DEFAULT_FONT_PATH),
    }).promise;
  } catch (cause) {
    const name = cause instanceof Error ? cause.name : "";
    if (name === "PasswordException") {
      return fail(
        "unreadable_pdf",
        "the file is password-protected; unlock it first",
        language,
      );
    }
    return fail(
      "unreadable_pdf",
      cause instanceof Error ? cause.message : "the file is not a readable PDF",
      language,
    );
  }

  try {
    const total = pdf.numPages;
    const pages = indexesOf(request.pages, total);
    if (pages.length > MAX_OCR_PAGES) {
      return fail(
        "too_many_pages",
        `OCR reads at most ${MAX_OCR_PAGES} pages per run; ${pages.length} were asked for`,
        language,
      );
    }

    let tesseract: typeof import("tesseract.js");
    try {
      tesseract = await import("tesseract.js");
    } catch (cause) {
      return fail(
        "unreadable_pdf",
        `the OCR reader is unavailable: ${cause instanceof Error ? cause.message : "load failed"}`,
        language,
      );
    }

    let worker: Awaited<ReturnType<typeof tesseract.createWorker>>;
    try {
      worker = await tesseract.createWorker(traineddata, 1, {
        langPath:
          request.langPath ?? localPath("public/tessdata", DEFAULT_LANG_PATH),
        gzip: false,
        cacheMethod: "none",
        logger: () => {},
      });
    } catch (cause) {
      return fail(
        "unreadable_pdf",
        `the OCR reader could not start: ${cause instanceof Error ? cause.message : "unknown cause"}`,
        language,
      );
    }

    const texts: string[] = [];
    const confidences: number[] = [];
    try {
      for (const pageNumber of pages) {
        if (request.signal?.aborted)
          return fail("aborted", "the run was aborted", language);
        const page = await pdf.getPage(pageNumber);
        const viewport = page.getViewport({ scale: 2 });
        const canvas = makeCanvas();
        if (!canvas)
          return fail(
            "canvas_unavailable",
            "OCR needs a canvas and the host supplied none",
            language,
          );
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext("2d");
        if (!context)
          return fail(
            "canvas_unavailable",
            "the canvas has no 2D context",
            language,
          );
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({
          canvasContext: context,
          canvas: canvas as unknown as HTMLCanvasElement,
          viewport,
        }).promise;
        const png = pngOf(canvas);
        if (
          !png ||
          !PNG_SIGNATURE.every((byte, index) => png[index] === byte)
        ) {
          return fail(
            "canvas_unavailable",
            "the canvas did not produce a PNG",
            language,
          );
        }
        const { data } = await worker.recognize(
          png as unknown as Parameters<typeof worker.recognize>[0],
        );
        texts.push(data.text);
        confidences.push(data.confidence);
      }
    } finally {
      await worker.terminate();
    }

    if (!sameBytes(snapshot, request.bytes)) {
      return fail(
        "input_mutated",
        "the source file changed during OCR; nothing was written",
        language,
      );
    }

    const text = texts.join("\n").trim();
    if (text.length === 0) {
      return fail(
        "nothing_to_ocr",
        "no text was read from the selected pages; nothing was written",
        language,
      );
    }

    return {
      ok: true,
      text,
      language,
      traineddata,
      pages,
      confidence: Math.round(
        confidences.reduce((sum, value) => sum + value, 0) / confidences.length,
      ),
    };
  } finally {
    await pdf.destroy();
  }
}

// A host without a DOM (a Node test, a desktop shell) hands its canvas factory in here;
// the browser path leaves it unset and execute uses document.createElement.
let callerCanvas: (() => OcrCanvas | null) | null = null;

export const setOcrCanvasFactory = (
  factory: (() => OcrCanvas | null) | null,
): void => {
  callerCanvas = factory;
};

const singleInput = (
  order: Order,
): { name: string; bytes: Uint8Array } | EngineResult => {
  const raw = order.params?.files;
  const files = Array.isArray(raw) ? raw : [];
  const [file] = files as { name?: string; bytes?: Uint8Array }[];
  if (!file || !(file.bytes instanceof Uint8Array)) {
    return {
      ok: false,
      verified: false,
      outputs: [],
      error: { code: "invalid_files", message: "OCR needs one PDF" },
    };
  }
  return { name: file.name ?? "document.pdf", bytes: file.bytes };
};

export const ocrEngine: Engine = {
  id: "ocr",
  supports: (capability) =>
    capability.engine === "ocr" && capability.op === "extractText",
  execute: async ({ order, signal }): Promise<EngineResult> => {
    const input = singleInput(order);
    if ("ok" in input) return input;

    const result = await ocrDocument({
      bytes: input.bytes,
      pages: order.params?.pages as number[] | undefined,
      language: order.params?.language as string | undefined,
      signal,
      ...(callerCanvas ? { createCanvas: callerCanvas } : {}),
    });

    if (!result.ok) {
      return {
        ok: false,
        verified: false,
        outputs: [],
        error: { code: result.code, message: result.message },
      };
    }

    // outputs is one string by contract; the file name <stem>-ocr.txt is the caller's
    // convention, not something the engine can attach to a string.
    return { ok: true, verified: true, outputs: [result.text], warnings: [] };
  },
};

export default ocrEngine;
