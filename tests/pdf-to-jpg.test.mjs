import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import {
  buildMenu,
  validateOrder,
} from "../src/core/capabilities/contract.mjs";
import { listEngines, registerEngine } from "../src/core/engines/registry.ts";
import { imageFailure, pdfEngine } from "../src/core/engines/pdfEngine.ts";
import {
  MAX_PAGES_PER_RENDER,
  renderPdfPagesToJpeg,
} from "../src/core/engines/pdfPageRenderer.ts";

const { menu } = buildMenu(registryJson);
if (!listEngines().includes(pdfEngine.id)) registerEngine(pdfEngine);

const makePdf = async (sizes) => {
  const doc = await PDFDocument.create();
  for (const size of sizes) doc.addPage(size);
  return new Uint8Array(await doc.save());
};

// Three pages of three different sizes, so a rendered image says which page it came from.
const threePages = () =>
  makePdf([
    [200, 300],
    [300, 200],
    [250, 250],
  ]);

const NOT_A_JPEG = new Uint8Array([0x00, 0x01, 0x02, 0x03]);

// A JPEG whose bytes carry the canvas size, so a test can tell outputs apart without
// trusting the order of the array it sits in.
const jpegWithSize = (width, height) =>
  new Uint8Array([
    0xff,
    0xd8,
    0xff,
    width >> 8,
    width & 0xff,
    height >> 8,
    height & 0xff,
  ]);

const sizeOfJpeg = (bytes) => ({
  width: (bytes[3] << 8) | bytes[4],
  height: (bytes[5] << 8) | bytes[6],
});

// The injectable canvas the brief asks for: width/height, a 2D context whose calls are
// no-ops (pdf.js draws through it), and a JPEG producer returning bytes that start with
// the JPEG signature. pdf.js asks for a few methods that matter, so those are modelled.
const installFakeCanvas = ({ encoded, onEncode } = {}) => {
  const canvases = [];
  const contexts = [];
  const createContext = (canvas) => {
    const ops = [];
    contexts.push(ops);
    return new Proxy(
      {},
      {
        get(target, key) {
          if (key === "getTransform")
            return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
          if (key === "canvas") return canvas;
          return (...args) => {
            ops.push([String(key), args]);
          };
        },
        set(target, key, value) {
          ops.push([`set:${String(key)}`, [value]]);
          return true;
        },
      },
    );
  };
  const createCanvas = () => {
    const canvas = {
      width: 0,
      height: 0,
      renderedAt: null,
      getContext: () => createContext(canvas),
      toBlob: (callback) => {
        canvas.renderedAt = [canvas.width, canvas.height];
        callback(
          new Blob([encoded ?? jpegWithSize(canvas.width, canvas.height)], {
            type: "image/jpeg",
          }),
        );
        onEncode?.(canvas);
      },
    };
    canvases.push(canvas);
    return canvas;
  };
  globalThis.document = {
    createElement: (tag) => (tag === "canvas" ? createCanvas() : {}),
  };
  return {
    canvases,
    contexts,
    restore: () => {
      delete globalThis.document;
    },
  };
};

const order = (params) => ({
  capabilityId: "pdf-to-jpg",
  params,
  provenance: "PDF to JPG from the tools list",
});

const run = async (params, signal) => {
  const capability = menu.get("pdf-to-jpg");
  assert.ok(capability, "pdf-to-jpg is in the menu");
  return pdfEngine.execute({ capability, order: order(params), signal });
};

const withFakeCanvas = async (options, body) => {
  const env = installFakeCanvas(options);
  try {
    return await body(env);
  } finally {
    env.restore();
  }
};

test("the menu gives pdf-to-jpg one file, a page selection and dpi/quality bounds", () => {
  const capability = menu.get("pdf-to-jpg");
  assert.ok(capability);
  assert.equal(capability.engine, "pdf");
  assert.equal(capability.op, "pdfToImages");
  assert.equal(capability.output, "files");
  assert.deepEqual(capability.params.files, {
    type: "files",
    min: 1,
    max: 1,
    required: true,
  });
  assert.deepEqual(capability.params.pages, { type: "pages" });
  assert.deepEqual(capability.params.dpi, {
    type: "integer",
    min: 72,
    max: 300,
  });
  assert.deepEqual(capability.params.quality, {
    type: "integer",
    min: 40,
    max: 100,
  });
});

test("validateOrder takes a full order and refuses dpi 50 and quality 10", () => {
  const files = [{ name: "a.pdf", bytes: new Uint8Array([1, 2, 3]) }];
  assert.deepEqual(
    validateOrder(order({ files, pages: [2], dpi: 300, quality: 90 }), menu),
    [],
    "a complete order validates",
  );
  for (const params of [
    { files, dpi: 50 },
    { files, quality: 10 },
  ]) {
    const issues = validateOrder(order(params), menu);
    assert.equal(issues.length, 1, JSON.stringify(params));
    assert.equal(issues[0].code, "invalid_param");
  }
});

test("a 3-page PDF without pages becomes three JPEGs, in page order", async () => {
  const result = await withFakeCanvas({}, async (env) => {
    const bytes = await threePages();
    const outcome = await run({ files: [{ name: "three.pdf", bytes }] });
    return { outcome, env };
  });

  assert.equal(result.outcome.ok, true, result.outcome.error?.message);
  assert.equal(result.outcome.verified, true);
  assert.equal(result.outcome.outputs.length, 3);
  for (const image of result.outcome.outputs) {
    assert.deepEqual(
      [...image.subarray(0, 3)],
      [0xff, 0xd8, 0xff],
      "every output is a JPEG",
    );
  }
  // Pages 1, 2, 3 at the 150 dpi default:
  assert.deepEqual(
    result.outcome.outputs
      .map(sizeOfJpeg)
      .map(({ width, height }) => [width, height]),
    [
      [417, 625],
      [625, 417],
      [521, 521],
    ],
    "one image per page, in page order",
  );
});

test("pages = 2 renders that one page", async () => {
  const { outcome } = await withFakeCanvas({}, async () => {
    const bytes = await threePages();
    return {
      outcome: await run({ files: [{ name: "three.pdf", bytes }], pages: [2] }),
    };
  });

  assert.equal(outcome.ok, true, outcome.error?.message);
  assert.equal(outcome.outputs.length, 1);
  assert.deepEqual(
    sizeOfJpeg(outcome.outputs[0]),
    { width: 625, height: 417 },
    "page 2",
  );
});

test("the range 2-3 renders two pages", async () => {
  const { outcome } = await withFakeCanvas({}, async () => {
    const bytes = await threePages();
    return {
      outcome: await run({
        files: [{ name: "three.pdf", bytes }],
        pages: { from: 2, to: 3 },
      }),
    };
  });

  assert.equal(outcome.ok, true, outcome.error?.message);
  assert.deepEqual(
    outcome.outputs.map(sizeOfJpeg).map(({ width, height }) => [width, height]),
    [
      [625, 417],
      [521, 521],
    ],
    "pages 2 then 3",
  );
});

test("page 9 on a 3-page file fails with page_out_of_range and no outputs", async () => {
  const { outcome } = await withFakeCanvas({}, async () => {
    const bytes = await threePages();
    return {
      outcome: await run({ files: [{ name: "three.pdf", bytes }], pages: [9] }),
    };
  });

  assert.equal(outcome.ok, false);
  assert.equal(outcome.verified, false);
  assert.equal(outcome.error.code, "page_out_of_range");
  assert.deepEqual(outcome.outputs, []);
});

test("51 selected pages fail with page_limit_exceeded and nothing renders", async () => {
  // The number comes from the brief, not from the constant, so raising the constant fails here.
  const PAGE_CAP = 50;
  assert.equal(MAX_PAGES_PER_RENDER, PAGE_CAP, "the cap the brief asks for");
  const { outcome, env } = await withFakeCanvas({}, async (fake) => {
    const bytes = await makePdf(
      Array.from({ length: PAGE_CAP + 1 }, () => [200, 200]),
    );
    return {
      outcome: await run({ files: [{ name: "long.pdf", bytes }] }),
      env: fake,
    };
  });

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, "page_limit_exceeded");
  assert.equal(env.canvases.length, 0, "the renderer was never called");
});

test("exactly 50 pages still renders", async () => {
  const { outcome } = await withFakeCanvas({}, async () => {
    const bytes = await makePdf(Array.from({ length: 50 }, () => [100, 100]));
    return { outcome: await run({ files: [{ name: "edge.pdf", bytes }] }) };
  });

  assert.equal(outcome.ok, true, outcome.error?.message);
  assert.equal(outcome.outputs.length, 50);
});

test("dpi 300 gives a bigger canvas than dpi 72", async () => {
  const { renders } = await withFakeCanvas({}, async (env) => {
    const bytes = await makePdf([[595, 842]]);
    await run({ files: [{ name: "a4.pdf", bytes }], pages: [1], dpi: 72 });
    await run({ files: [{ name: "a4.pdf", bytes }], pages: [1], dpi: 300 });
    return { renders: env.canvases.map((canvas) => canvas.renderedAt) };
  });

  const [at72, at300] = renders;
  assert.ok(at300[0] > at72[0] && at300[1] > at72[1], `${at300} vs ${at72}`);
  // 300/72 of the page, within a pixel of rounding.
  assert.ok(
    Math.abs(at300[0] - at72[0] * (300 / 72)) <= 2,
    `width ${at300[0]}`,
  );
});

test("a signal aborted before the start returns aborted and renders nothing", async () => {
  const controller = new AbortController();
  controller.abort();
  const { outcome, env } = await withFakeCanvas({}, async (fake) => {
    const bytes = await threePages();
    return {
      outcome: await run(
        { files: [{ name: "three.pdf", bytes }] },
        controller.signal,
      ),
      env: fake,
    };
  });

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, "aborted");
  assert.equal(env.canvases.length, 0, "no page was drawn");
});

test("a signal aborted after the first page stops before the second", async () => {
  const controller = new AbortController();
  const { outcome, env } = await withFakeCanvas(
    { onEncode: () => controller.abort() },
    async (fake) => {
      const bytes = await threePages();
      return {
        outcome: await run(
          { files: [{ name: "three.pdf", bytes }] },
          controller.signal,
        ),
        env: fake,
      };
    },
  );

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, "aborted");
  assert.equal(env.canvases.length, 1, "only the first page was drawn");
});

test("the canvas is filled white before the page is drawn", async () => {
  const { ops, size } = await withFakeCanvas({}, async (env) => {
    const bytes = await makePdf([[100, 100]]);
    await run({ files: [{ name: "blank.pdf", bytes }], pages: [1] });
    return { ops: env.contexts[0], size: env.canvases[0].renderedAt };
  });

  const fill = ops.findIndex(([name]) => name === "fillRect");
  const draw = ops.findIndex(([name]) => name === "save");
  assert.ok(fill >= 0, "the page background is filled");
  assert.ok(draw < 0 || fill < draw, "the fill comes before pdf.js draws");
  assert.deepEqual(
    ops[fill][1],
    [0, 0, size[0], size[1]],
    "the fill covers the whole canvas",
  );
  assert.ok(
    ops.some(
      ([name, args]) => name === "set:fillStyle" && args[0] === "#ffffff",
    ),
    "the background is white, not transparent JPEG black",
  );
});

test("a file that is not a PDF fails with unreadable_pdf", async () => {
  const { outcome } = await withFakeCanvas({}, async () => ({
    outcome: await run({
      files: [{ name: "broken.pdf", bytes: new Uint8Array([1, 2, 3, 4]) }],
    }),
  }));

  assert.equal(outcome.ok, false);
  assert.equal(outcome.verified, false);
  assert.equal(outcome.error.code, "unreadable_pdf");
});

test("bytes that are not a JPEG are refused", async () => {
  const { outcome } = await withFakeCanvas(
    { encoded: NOT_A_JPEG },
    async () => {
      const bytes = await makePdf([[100, 100]]);
      return {
        outcome: await run({ files: [{ name: "one.pdf", bytes }], pages: [1] }),
      };
    },
  );

  assert.equal(outcome.ok, false);
  assert.equal(outcome.verified, false);
  assert.equal(outcome.error.code, "jpeg_encode_failed");
  assert.deepEqual(outcome.outputs, []);
});

test("imageFailure refuses a count that does not match the pages asked for", () => {
  const one = jpegWithSize(10, 10);
  assert.equal(imageFailure([one], 3), "page_count_mismatch");
  assert.equal(imageFailure([one, one, one], 3), null);
  assert.equal(imageFailure([one, one, NOT_A_JPEG], 3), "jpeg_encode_failed");
});

test("compress rewrites the file and keeps every page", async () => {
  const capability = menu.get("compress");
  assert.ok(capability, "compress is in the menu");
  const bytes = await threePages();
  const outcome = await pdfEngine.execute({
    capability,
    order: {
      capabilityId: "compress",
      params: { level: "medium", files: [{ name: "a.pdf", bytes }] },
      provenance: "compress check",
    },
  });
  assert.equal(outcome.ok, true, JSON.stringify(outcome.error ?? {}));
  assert.equal(outcome.verified, true);
  assert.equal((await PDFDocument.load(outcome.outputs[0])).getPageCount(), 3);
  assert.ok(outcome.warnings.length >= 1, "the run says what compression did");
});

test("without a canvas and without a document, rendering reports canvas_unavailable", async () => {
  const bytes = await makePdf([[100, 100]]);
  assert.equal(typeof globalThis.document, "undefined", "no DOM in this test");
  const result = await renderPdfPagesToJpeg({ bytes });
  assert.equal(result.ok, false);
  assert.equal(result.code, "canvas_unavailable");
});
