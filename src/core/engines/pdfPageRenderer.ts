// PDF pages to JPEG, with pdf.js drawing onto a 2D canvas and the canvas encoding the
// JPEG. This module returns bytes only: the engine checks them (signature, count), so a
// canvas that lies about its output cannot pass as an image.
//
// pdf.js is loaded on demand: nothing else in the app needs it outside the Workspace.

export const DEFAULT_DPI = 150;
export const DEFAULT_QUALITY = 90;
// One run renders at most this many pages: 50 pages at 300 dpi is already hundreds of
// megabytes of canvas, and every page becomes a separate download.
export const MAX_PAGES_PER_RENDER = 50;

export type RenderCanvas = {
  width: number;
  height: number;
  getContext(contextId: "2d"): CanvasRenderingContext2D | null;
  toBlob?(
    callback: (blob: Blob | null) => void,
    type?: string,
    quality?: number,
  ): void;
  toDataURL?(type?: string, quality?: number): string;
};

export type RenderBox = {
  // 1-based page, and the box in PDF points with the origin at the page bottom-left.
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

export type RenderRequest = {
  bytes: Uint8Array;
  // 1-based page numbers in the order they should come back; undefined means every page.
  pages?: number[];
  dpi?: number;
  quality?: number;
  signal?: AbortSignal;
  // Filled black after the page is drawn: how redaction is actually baked in.
  overlays?: RenderBox[];
  // Tests and non-DOM hosts pass their own canvas; the browser uses document.createElement.
  createCanvas?: () => RenderCanvas;
};

export type RenderFailureCode =
  | "aborted"
  | "canvas_unavailable"
  | "jpeg_encode_failed"
  | "page_limit_exceeded"
  | "page_out_of_range"
  | "password_protected"
  | "unreadable_pdf";

export type RenderResult =
  | { ok: true; images: Uint8Array[]; pages: number[] }
  | {
      ok: false;
      code: RenderFailureCode;
      message: string;
      requestedPages?: number;
    };

type PdfjsModule = typeof import("pdfjs-dist");

export type TextItem = {
  text: string;
  // Top-left origin, in points (pdf.js viewport space): y grows downward.
  x: number;
  y: number;
  width: number;
  height: number;
};

export type TextPage = {
  page: number;
  width: number;
  height: number;
  items: TextItem[];
};

export type TextResult =
  | { ok: true; pages: TextPage[]; truncated: boolean }
  | { ok: false; code: RenderFailureCode; message: string };

// A text layer bigger than this is cut: the readers of it (tables, JSON, a rename)
// would choke on more, and the caller is told the run was truncated.
export const MAX_TEXT_ITEMS = 20000;

let pdfjsPromise: Promise<PdfjsModule> | null = null;

const loadPdfjs = (): Promise<PdfjsModule> => {
  pdfjsPromise ??= (async () => {
    // The test canvas and other non-DOM hosts inject a canvas but are not browsers, so the
    // legacy build is chosen by the environment, never by whether a document exists.
    if (typeof window === "undefined") {
      const legacySpecifier = ["pdfjs-dist", "legacy", "build", "pdf.mjs"].join(
        "/",
      );
      return (await import(/* @vite-ignore */ legacySpecifier)) as PdfjsModule;
    }
    const pdfjs = await import("pdfjs-dist");
    if (!pdfjs.GlobalWorkerOptions.workerSrc) {
      // Same worker the Workspace configures; nothing has configured it on a first visit,
      // so the URL comes from the build. Without a bundler pdf.js starts its own worker.
      try {
        const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      } catch {
        // No worker URL available: pdf.js falls back to its own.
      }
    }
    return pdfjs;
  })();
  return pdfjsPromise;
};

const browserCanvas = (): (() => RenderCanvas) | null => {
  if (typeof document === "undefined") return null;
  return () => document.createElement("canvas");
};

const messageOf = (cause: unknown): string => {
  if (cause instanceof Error) return cause.message;
  return typeof cause === "string" ? cause : "the page could not be rendered";
};

const isPasswordError = (cause: unknown): boolean =>
  typeof cause === "object" &&
  cause !== null &&
  (cause as { name?: unknown }).name === "PasswordException";

const bytesOfBlob = async (blob: Blob): Promise<Uint8Array> =>
  new Uint8Array(await blob.arrayBuffer());

const bytesOfDataUrl = (url: string): Uint8Array => {
  const comma = url.indexOf(",");
  if (comma < 0) return new Uint8Array();
  const binary = atob(url.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index);
  return bytes;
};

const encodeJpeg = async (
  canvas: RenderCanvas,
  quality: number,
): Promise<Uint8Array | null> => {
  const ratio = Math.min(1, Math.max(0, quality / 100));
  if (typeof canvas.toBlob === "function") {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob!(resolve, "image/jpeg", ratio),
    );
    return blob ? bytesOfBlob(blob) : null;
  }
  if (typeof canvas.toDataURL === "function") {
    const bytes = bytesOfDataUrl(canvas.toDataURL("image/jpeg", ratio));
    return bytes.length > 0 ? bytes : null;
  }
  return null;
};

export async function renderPdfPagesToJpeg(
  request: RenderRequest,
): Promise<RenderResult> {
  const createCanvas = request.createCanvas ?? browserCanvas();
  if (!createCanvas) {
    return {
      ok: false,
      code: "canvas_unavailable",
      message:
        "this tool draws each page on a canvas, which this host does not have",
    };
  }

  const dpi = request.dpi ?? DEFAULT_DPI;
  const quality = request.quality ?? DEFAULT_QUALITY;

  let pdfjs: PdfjsModule;
  try {
    pdfjs = await loadPdfjs();
  } catch (cause) {
    return { ok: false, code: "unreadable_pdf", message: messageOf(cause) };
  }

  let pdfDocument;
  try {
    // pdf.js takes ownership of the buffer it is given, so it gets a copy.
    pdfDocument = await pdfjs.getDocument({ data: request.bytes.slice() })
      .promise;
  } catch (cause) {
    return isPasswordError(cause)
      ? {
          ok: false,
          code: "password_protected",
          message: "this PDF is protected by a password",
        }
      : { ok: false, code: "unreadable_pdf", message: messageOf(cause) };
  }

  try {
    const total = pdfDocument.numPages;
    const pages =
      request.pages ?? Array.from({ length: total }, (_, index) => index + 1);
    if (pages.length > MAX_PAGES_PER_RENDER) {
      return {
        ok: false,
        code: "page_limit_exceeded",
        message: `${pages.length} pages were selected; one run renders at most ${MAX_PAGES_PER_RENDER}`,
        requestedPages: pages.length,
      };
    }
    const outside = pages.find(
      (page) => !Number.isInteger(page) || page < 1 || page > total,
    );
    if (outside !== undefined) {
      return {
        ok: false,
        code: "page_out_of_range",
        message: `page ${outside} is not in this ${total}-page PDF`,
        requestedPages: pages.length,
      };
    }

    const images: Uint8Array[] = [];
    for (const pageNumber of pages) {
      if (request.signal?.aborted) {
        return {
          ok: false,
          code: "aborted",
          message: "the run was cancelled",
          requestedPages: pages.length,
        };
      }

      const page = await pdfDocument.getPage(pageNumber);
      try {
        const viewport = page.getViewport({ scale: dpi / 72 });
        const canvas = createCanvas();
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        const context = canvas.getContext("2d");
        if (!context) {
          return {
            ok: false,
            code: "canvas_unavailable",
            message: "the canvas did not give a 2D context",
            requestedPages: pages.length,
          };
        }
        // JPEG has no alpha and an untouched canvas is transparent, which encodes black.
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({
          canvas: canvas as unknown as HTMLCanvasElement,
          canvasContext: context,
          viewport,
        }).promise;

        // Redaction: boxes in PDF points, drawn after the page so nothing of the original
        // drawing can sit on top of them.
        const boxes = request.overlays?.filter(
          (box) => box.page === pageNumber,
        );
        if (boxes && boxes.length > 0) {
          const scale = dpi / 72;
          context.fillStyle = "#000000";
          for (const box of boxes) {
            context.fillRect(
              Math.floor(box.x * scale),
              Math.floor(
                (viewport.height - (box.y + box.height) * scale) as number,
              ),
              Math.ceil(box.width * scale),
              Math.ceil(box.height * scale),
            );
          }
        }

        const encoded = await encodeJpeg(canvas, quality);
        if (!encoded) {
          return {
            ok: false,
            code: "jpeg_encode_failed",
            message: `page ${pageNumber} could not be encoded as a JPEG`,
            requestedPages: pages.length,
          };
        }
        images.push(encoded);
        // The next page gets a new canvas; this one is released first so a long selection
        // never holds more than one page in memory.
        canvas.width = 0;
        canvas.height = 0;
      } catch (cause) {
        return {
          ok: false,
          code: "jpeg_encode_failed",
          message: `page ${pageNumber}: ${messageOf(cause)}`,
          requestedPages: pages.length,
        };
      } finally {
        page.cleanup();
      }
    }

    return { ok: true, images, pages };
  } finally {
    await pdfDocument.destroy();
  }
}

// The text layer, read page by page with pdf.js. Coordinates are PDF user space (points,
// origin bottom-left), which is what pdf-lib draws in and what a text-layer consumer wants.
export async function extractPdfText(request: {
  bytes: Uint8Array;
  pages?: number[];
  signal?: AbortSignal;
}): Promise<TextResult> {
  let pdfjs: PdfjsModule;
  try {
    pdfjs = await loadPdfjs();
  } catch (cause) {
    return { ok: false, code: "unreadable_pdf", message: messageOf(cause) };
  }

  let pdfDocument;
  try {
    pdfDocument = await pdfjs.getDocument({ data: request.bytes.slice() })
      .promise;
  } catch (cause) {
    return isPasswordError(cause)
      ? {
          ok: false,
          code: "password_protected",
          message: "this PDF is protected by a password",
        }
      : { ok: false, code: "unreadable_pdf", message: messageOf(cause) };
  }

  try {
    const total = pdfDocument.numPages;
    const pages =
      request.pages ?? Array.from({ length: total }, (_, index) => index + 1);
    const outside = pages.find(
      (page) => !Number.isInteger(page) || page < 1 || page > total,
    );
    if (outside !== undefined) {
      return {
        ok: false,
        code: "page_out_of_range",
        message: `page ${outside} is not in this ${total}-page PDF`,
      };
    }

    const collected: TextPage[] = [];
    let count = 0;
    let truncated = false;
    for (const pageNumber of pages) {
      if (request.signal?.aborted) {
        return { ok: false, code: "aborted", message: "the run was cancelled" };
      }
      const page = await pdfDocument.getPage(pageNumber);
      try {
        const viewport = page.getViewport({ scale: 1 });
        const content = await page.getTextContent();
        const items: TextItem[] = [];
        for (const raw of content.items) {
          const item = raw as {
            str?: unknown;
            transform?: unknown;
            width?: unknown;
            height?: unknown;
          };
          if (typeof item.str !== "string" || !Array.isArray(item.transform))
            continue;
          if (item.str.length === 0) continue;
          if (count >= MAX_TEXT_ITEMS) {
            truncated = true;
            break;
          }
          const transform = item.transform as number[];
          const x = transform[4] ?? 0;
          const baseline = transform[5] ?? 0;
          const height = Math.abs(
            typeof item.height === "number" ? item.height : (transform[3] ?? 0),
          );
          items.push({
            text: item.str,
            x,
            y: viewport.height - baseline,
            width: typeof item.width === "number" ? item.width : 0,
            height,
          });
          count += 1;
        }
        collected.push({
          page: pageNumber,
          width: viewport.width,
          height: viewport.height,
          items,
        });
        if (truncated) break;
      } finally {
        page.cleanup();
      }
    }
    return { ok: true, pages: collected, truncated };
  } catch (cause) {
    return { ok: false, code: "unreadable_pdf", message: messageOf(cause) };
  } finally {
    await pdfDocument.destroy();
  }
}
