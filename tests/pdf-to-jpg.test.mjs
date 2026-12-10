import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import {
  buildMenu,
  validateOrder,
} from "../src/core/capabilities/contract.mjs";
import { listEngines, registerEngine } from "../src/core/engines/registry.ts";
import { pdfEngine, imageFailure } from "../src/core/engines/pdfEngine.ts";
import {
  MAX_PAGES_PER_RUN,
  renderPdfPagesToJpeg,
} from "../src/core/engines/pdfPageRenderer.ts";

const { menu } = buildMenu(registryJson);
if (!listEngines().includes(pdfEngine.id)) registerEngine(pdfEngine);

const A4_AT_72_DPI = { width: 595, height: 842 };

const makePdf = async (sizes) => {
  const doc = await PDFDocument.create();
  for (const size of sizes) doc.addPage(size);
  return new Uint8Array(await doc.save());
};

const threePages = () =>
  makePdf([
    [200, 300],
    [300, 200],
    [250, 250],
  ]);

const order = (params) => ({
  capabilityId: "pdf-to-jpg",
  params,
  provenance: "PDF to JPG from the tools list",
});

const run = async (params) => {
  const capability = menu.get("pdf-to-jpg");
  assert.ok(capability, "pdf-to-jpg is in the menu");
  assert.deepEqual(validateOrder(order(params), menu), [], "params validate");
  return pdfEngine.execute({ capability, order: order(params) });
};

const FAKE_JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
]);
const NOT_A_JPEG = new Uint8Array([0x00, 0x01, 0x02, 0x03]);

// A JPEG whose bytes carry the canvas size, so a test can say which page an output came
// from instead of trusting the order of the array it sits in.
const jpegWithSize = (width, height) =>
  new Uint8Array([0xff, 0xd8, 0xff, width >> 8, width & 0xff, height >> 8, height & 0xff]);

const sizeOfJpeg = (bytes) => ({
  width: (bytes[3] << 8) | bytes[4],
  height: (bytes[5] << 8) | bytes[6],
});

// A canvas that records what the renderer asks of it: the size it was given, the 2D
// calls in order, and the JPEG bytes it "encodes". pdf.js draws through the same context,
// so anything it asks for that the fake does not model answers with a no-op.
const installFakeCanvas = (encoded) => {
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
      getContext: () => createContext(canvas),
      toBlob: (callback) =>
        callback(
          new Blob([encoded ?? jpegWithSize(canvas.width, canvas.height)], { type: "image/jpeg" }),
        ),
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

test("dpi and quality outside their bounds are rejected by validateOrder", () => {
  const files = [{ name: "a.pdf", bytes: new Uint8Array([1]) }];
  for (const params of [
    { files, dpi: 71 },
    { files, dpi: 301 },
    { files, dpi: 150.5 },
    { files, quality: 39 },
    { files, quality: 101 },
  ]) {
    const issues = validateOrder(order(params), menu);
    assert.equal(issues.length, 1, JSON.stringify(params));
    assert.equal(issues[0].code, "invalid_param");
  }
});

test("a 3-page PDF without pages becomes three JPEGs, in page order", async () => {
  const env = installFakeCanvas();
  try {
    const bytes = await threePages();
    const result = await run({ files: [{ name: "three.pdf", bytes }] });

    assert.equal(result.ok, true, result.error?.message);
    assert.equal(result.verified, true);
    assert.equal(result.outputs.length, 3);
    for (const image of result.outputs) {
      assert.deepEqual(
        [...image.subarray(0, 3)],
        [0xff, 0xd8, 0xff],
        "every output is a JPEG",
      );
    }
    // Each page has its own size, and the fake JPEG carries it, so the outputs themselves
    // say which page came back in which position. Pages 1, 2, 3 at 150 dpi:
    const sizes = [
      [417, 625],
      [625, 417],
      [521, 521],
    ];
    assert.deepEqual(
      result.outputs.map(sizeOfJpeg).map(({ width, height }) => [width, height]),
      sizes,
      "one image per page, in page order",
    );
    assert.deepEqual(
      env.canvases.map((canvas) => [canvas.width, canvas.height]),
      sizes,
      "one canvas per page, in page order",
    );
  } finally {
    env.restore();
  }
});

test("an explicit page list keeps the order it was given", async () => {
  const env = installFakeCanvas();
  try {
    const bytes = await threePages();
    const result = await run({
      files: [{ name: "three.pdf", bytes }],
      pages: [3, 1],
    });

    assert.equal(result.ok, true, result.error?.message);
    assert.equal(result.outputs.length, 2);
    assert.deepEqual(
      result.outputs.map(sizeOfJpeg).map(({ width, height }) => [width, height]),
      [
        [521, 521],
        [417, 625],
      ],
      "page 3 first, then page 1",
    );
  } finally {
    env.restore();
  }
});

test("dpi sets the size of the rendered page", async () => {
  const env = installFakeCanvas();
  try {
    const bytes = await makePdf([[595, 842]]);
    const result = await run({ files: [{ name: "a4.pdf", bytes }], dpi: 72 });

    assert.equal(result.ok, true, result.error?.message);
    const [canvas] = env.canvases;
    assert.ok(
      Math.abs(canvas.width - A4_AT_72_DPI.width) <= 1,
      `width ${canvas.width}`,
    );
    assert.ok(
      Math.abs(canvas.height - A4_AT_72_DPI.height) <= 1,
      `height ${canvas.height}`,
    );
  } finally {
    env.restore();
  }
});

test("the canvas is filled white before the page is drawn", async () => {
  const env = installFakeCanvas();
  try {
    const bytes = await makePdf([[100, 100]]);
    const result = await run({
      files: [{ name: "blank.pdf", bytes }],
      pages: [1],
    });

    assert.equal(result.ok, true, result.error?.message);
    const canvas = env.canvases[0];
    const ops = env.contexts[0];
    const fill = ops.findIndex(([name]) => name === "fillRect");
    const draw = ops.findIndex(([name]) => name === "save");
    assert.ok(fill >= 0, "the page background is filled");
    assert.ok(draw < 0 || fill < draw, "the fill comes before pdf.js draws");
    assert.deepEqual(
      ops[fill][1],
      [0, 0, canvas.width, canvas.height],
      "the fill covers the whole canvas",
    );
    const fillStyle = ops.find(
      ([name, args]) => name === "set:fillStyle" && args[0] === "#ffffff",
    );
    assert.ok(fillStyle, "the background is white, not transparent JPEG black");
  } finally {
    env.restore();
  }
});

test("a page past the end fails with page_out_of_range and no outputs", async () => {
  const env = installFakeCanvas();
  try {
    const bytes = await threePages();
    const result = await run({
      files: [{ name: "three.pdf", bytes }],
      pages: [9],
    });

    assert.equal(result.ok, false);
    assert.equal(result.verified, false);
    assert.equal(result.error.code, "page_out_of_range");
    assert.deepEqual(result.outputs, []);
  } finally {
    env.restore();
  }
});

// The brief caps one run at 50 pages; the document here is built from that number, not
// from the constant, so raising the constant breaks this test.
const PAGE_CAP = 50;

test("more than 50 pages is refused before anything renders", async () => {
  assert.equal(MAX_PAGES_PER_RUN, PAGE_CAP, "the cap the brief asks for");
  const env = installFakeCanvas();
  try {
    const bytes = await makePdf(Array.from({ length: PAGE_CAP + 1 }, () => [200, 200]));
    const result = await run({ files: [{ name: "long.pdf", bytes }] });

    assert.equal(result.ok, false);
    assert.equal(result.error.code, "page_limit_exceeded");
    assert.equal(env.canvases.length, 0, "no page was rendered");
  } finally {
    env.restore();
  }
});

test("exactly 50 pages still renders", async () => {
  const env = installFakeCanvas();
  try {
    const bytes = await makePdf(Array.from({ length: PAGE_CAP }, () => [100, 100]));
    const result = await run({ files: [{ name: "edge.pdf", bytes }] });

    assert.equal(result.ok, true, result.error?.message);
    assert.equal(result.outputs.length, PAGE_CAP);
  } finally {
    env.restore();
  }
});

test("a file that is not a PDF fails with unreadable_pdf", async () => {
  const env = installFakeCanvas();
  try {
    const result = await run({
      files: [{ name: "broken.pdf", bytes: new Uint8Array([1, 2, 3, 4]) }],
    });

    assert.equal(result.ok, false);
    assert.equal(result.verified, false);
    assert.equal(result.error.code, "unreadable_pdf");
  } finally {
    env.restore();
  }
});

test("bytes that are not a JPEG are refused, however many the renderer returns", async () => {
  const env = installFakeCanvas(NOT_A_JPEG);
  try {
    const bytes = await makePdf([[100, 100]]);
    const result = await run({
      files: [{ name: "one.pdf", bytes }],
      pages: [1],
    });

    assert.equal(result.ok, false);
    assert.equal(result.verified, false);
    assert.equal(result.error.code, "jpeg_encode_failed");
    assert.deepEqual(result.outputs, []);
  } finally {
    env.restore();
  }
});

test("imageFailure refuses a count that does not match the pages asked for", () => {
  const one = jpegWithSize(10, 10);
  assert.equal(imageFailure([one], 3), "page_count_mismatch");
  assert.equal(imageFailure([one, one, one], 3), null);
  assert.equal(imageFailure([one, one, NOT_A_JPEG], 3), "jpeg_encode_failed");
  assert.equal(imageFailure([], 0), null);
});

test("without a canvas and without a document, rendering reports canvas_unavailable", async () => {
  const bytes = await makePdf([[100, 100]]);
  assert.equal(typeof globalThis.document, "undefined", "no DOM in this test");
  const result = await renderPdfPagesToJpeg({ bytes });
  assert.equal(result.ok, false);
  assert.equal(result.code, "canvas_unavailable");
});
