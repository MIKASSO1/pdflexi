import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import {
  buildMenu,
  validateOrder,
} from "../src/core/capabilities/contract.mjs";
import { listEngines, registerEngine } from "../src/core/engines/registry.ts";
import { pdfEngine } from "../src/core/engines/pdfEngine.ts";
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

// A canvas that records what the renderer asks of it: the size it was given, the 2D
// calls in order, and the JPEG bytes it "encodes". pdf.js draws through the same context,
// so anything it asks for that the fake does not model answers with a no-op.
const installFakeCanvas = (encoded = FAKE_JPEG) => {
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
        callback(new Blob([encoded], { type: "image/jpeg" })),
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
    // Each page has its own size, so the canvases in creation order say which page went first.
    assert.deepEqual(
      env.canvases.map((canvas) => [canvas.width, canvas.height]),
      [
        [417, 625],
        [625, 417],
        [521, 521],
      ],
      "pages 1, 2, 3 at 150 dpi",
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
      env.canvases.map((canvas) => [canvas.width, canvas.height]),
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

test(`more than ${MAX_PAGES_PER_RUN} pages is refused before anything renders`, async () => {
  const env = installFakeCanvas();
  try {
    const bytes = await makePdf(
      Array.from({ length: MAX_PAGES_PER_RUN + 1 }, () => [200, 200]),
    );
    const result = await run({ files: [{ name: "long.pdf", bytes }] });

    assert.equal(result.ok, false);
    assert.equal(result.error.code, "page_limit_exceeded");
    assert.equal(env.canvases.length, 0, "no page was rendered");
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

test("without a canvas and without a document, rendering reports canvas_unavailable", async () => {
  const bytes = await makePdf([[100, 100]]);
  assert.equal(typeof globalThis.document, "undefined", "no DOM in this test");
  const result = await renderPdfPagesToJpeg({ bytes });
  assert.equal(result.ok, false);
  assert.equal(result.code, "canvas_unavailable");
});
