import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import {
  CONTRACT_VERSION,
  buildMenu,
  runTicket,
  validateOrder,
} from "../src/core/capabilities/contract.mjs";
import {
  listEngines,
  registerEngine,
  resolveEngine,
} from "../src/core/engines/registry.ts";
import { pdfEngine } from "../src/core/engines/pdfEngine.ts";

const { menu } = buildMenu(registryJson);

if (!listEngines().includes(pdfEngine.id)) registerEngine(pdfEngine);

const makePdf = async (sizes) => {
  const doc = await PDFDocument.create();
  for (const [width, height] of sizes) doc.addPage([width, height]);
  return new Uint8Array(await doc.save());
};

const threePages = () =>
  makePdf([
    [100, 100],
    [200, 200],
    [300, 300],
  ]);

const ticket = (
  capabilityId,
  params,
  goal = `${capabilityId} from the tools list`,
) => ({
  schemaVersion: CONTRACT_VERSION,
  goal,
  steps: [{ id: "s1", capabilityId, params, provenance: goal }],
});

const sizesOf = async (bytes) => {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => page.getWidth());
};

const rotationOf = async (bytes) => {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => page.getRotation().angle);
};

test("split, rotate and compress resolve to the pdf engine", () => {
  for (const id of ["split", "rotate", "compress"]) {
    const capability = menu.get(id);
    assert.equal(resolveEngine(capability)?.id, "pdf", `${id} resolves`);
    assert.equal(pdfEngine.supports(capability), true, `${id} is supported`);
  }
  assert.equal(
    pdfEngine.supports(menu.get("protect")),
    false,
    "protect still needs an encryption library, so it stays unsupported",
  );
});

test("split mode each writes one verified PDF per page", async () => {
  const run = await runTicket(
    ticket("split", {
      files: [{ name: "a.pdf", bytes: await threePages() }],
      mode: "each",
    }),
    {
      menu,
      resolveEngine,
    },
  );

  assert.equal(run.status, "ok");
  assert.equal(run.ok, true);
  const result = run.results[0].result;
  assert.equal(result.verified, true);
  assert.equal(result.outputs.length, 3);
  for (const output of result.outputs) assert.ok(output instanceof Uint8Array);

  const widths = [];
  for (const output of result.outputs) widths.push(...(await sizesOf(output)));
  assert.deepEqual(
    widths,
    [100, 200, 300],
    "every page lands in its own file, in order",
  );
});

test("split mode ranges keeps the chosen pages in reading order in one file", async () => {
  const run = await runTicket(
    ticket("split", {
      files: [{ name: "a.pdf", bytes: await threePages() }],
      mode: "ranges",
      pages: [3, 1],
    }),
    { menu, resolveEngine },
  );

  assert.equal(run.status, "ok");
  const outputs = run.results[0].result.outputs;
  assert.equal(outputs.length, 1);
  assert.deepEqual(
    await sizesOf(outputs[0]),
    [100, 300],
    "pages 1 and 3, sorted back into reading order",
  );
});

test("split mode ranges accepts a single {from,to} range", async () => {
  const run = await runTicket(
    ticket("split", {
      files: [{ name: "a.pdf", bytes: await threePages() }],
      mode: "ranges",
      pages: { from: 2, to: 3 },
    }),
    { menu, resolveEngine },
  );

  assert.equal(run.status, "ok");
  assert.deepEqual(await sizesOf(run.results[0].result.outputs[0]), [200, 300]);
});

test("rotate turns only the pages it is given and keeps the page count", async () => {
  const run = await runTicket(
    ticket("rotate", {
      files: [{ name: "a.pdf", bytes: await threePages() }],
      pages: [2],
      angle: 90,
    }),
    { menu, resolveEngine },
  );

  assert.equal(run.status, "ok");
  assert.equal(run.ok, true);
  const result = run.results[0].result;
  assert.equal(result.verified, true);
  assert.equal(result.outputs.length, 1);
  assert.deepEqual(
    await rotationOf(result.outputs[0]),
    [0, 90, 0],
    "only page 2 moved",
  );
});

test("rotate accepts a range and applies the angle to each page", async () => {
  const run = await runTicket(
    ticket("rotate", {
      files: [{ name: "a.pdf", bytes: await threePages() }],
      pages: { from: 1, to: 2 },
      angle: 270,
    }),
    { menu, resolveEngine },
  );

  assert.equal(run.status, "ok");
  assert.deepEqual(
    await rotationOf(run.results[0].result.outputs[0]),
    [270, 270, 0],
  );
});

test("rotate adds to a rotation the page already had", async () => {
  const source = await PDFDocument.create();
  source.addPage([100, 100]);
  source.getPage(0).setRotation(degrees(90));
  const bytes = new Uint8Array(await source.save());

  const run = await runTicket(
    ticket("rotate", {
      files: [{ name: "a.pdf", bytes }],
      pages: [1],
      angle: 90,
    }),
    {
      menu,
      resolveEngine,
    },
  );

  assert.equal(run.status, "ok");
  assert.deepEqual(await rotationOf(run.results[0].result.outputs[0]), [180]);
});

test("both page tools take exactly one file in the contract", () => {
  for (const id of ["split", "rotate"]) {
    const rule = menu.get(id).params.files;
    assert.equal(rule.type, "files", `${id} declares files`);
    assert.equal(rule.min, 1);
    assert.equal(rule.max, 1);
    assert.equal(rule.required, true);
    assert.ok(
      validateOrder(
        {
          capabilityId: id,
          params: { mode: "each", pages: [1], angle: 90 },
          provenance: "no file",
        },
        menu,
      ).some((issue) => issue.code === "missing_param"),
      `${id} without files is missing a parameter`,
    );
  }

  assert.deepEqual(
    validateOrder(
      {
        capabilityId: "split",
        params: { files: ["a.pdf"], mode: "each" },
        provenance: "split",
      },
      menu,
    ),
    [],
  );
  assert.deepEqual(
    validateOrder(
      {
        capabilityId: "rotate",
        params: { files: ["a.pdf"], pages: [1], angle: 90 },
        provenance: "rotate",
      },
      menu,
    ),
    [],
  );
});

test("a page tool without a file fails instead of producing an empty document", async () => {
  const run = await runTicket(ticket("split", { mode: "each" }), {
    menu,
    resolveEngine,
  });
  assert.equal(run.ok, false);
  assert.equal(run.status, "invalid");

  const direct = await pdfEngine.execute({
    capability: menu.get("split"),
    order: {
      capabilityId: "split",
      params: { mode: "each" },
      provenance: "direct",
    },
  });
  assert.equal(direct.ok, false);
  assert.equal(direct.error.code, "invalid_files");
});

test("an unreadable file fails without writing an output", async () => {
  for (const [id, params] of [
    ["split", { mode: "each" }],
    ["rotate", { pages: [1], angle: 90 }],
  ]) {
    const run = await runTicket(
      ticket(id, {
        files: [{ name: "bad.pdf", bytes: new Uint8Array([1, 2, 3, 4]) }],
        ...params,
      }),
      {
        menu,
        resolveEngine,
      },
    );
    assert.equal(run.status, "failed", `${id} reports the failure`);
    assert.equal(run.results.at(-1).result.error.code, "unreadable_pdf");
    assert.deepEqual(
      run.results.at(-1).result.outputs,
      [],
      `${id} writes nothing`,
    );
  }
});

test("page numbers the document does not have are rejected", async () => {
  const run = await runTicket(
    ticket("rotate", {
      files: [{ name: "a.pdf", bytes: await threePages() }],
      pages: [9],
      angle: 90,
    }),
    { menu, resolveEngine },
  );

  assert.equal(run.ok, false);
  assert.equal(run.results.at(-1).result.error.code, "invalid_pages");
});

test("an angle the engine does not accept is rejected", async () => {
  assert.ok(
    validateOrder(
      {
        capabilityId: "rotate",
        params: { files: ["a.pdf"], pages: [1], angle: 45 },
        provenance: "rotate",
      },
      menu,
    ).some((issue) => issue.code === "invalid_param"),
  );

  const direct = await pdfEngine.execute({
    capability: menu.get("rotate"),
    order: {
      capabilityId: "rotate",
      params: {
        files: [{ name: "a.pdf", bytes: await threePages() }],
        pages: [1],
        angle: 45,
      },
      provenance: "direct",
    },
  });
  assert.equal(direct.ok, false);
  assert.equal(direct.error.code, "invalid_angle");
});

const textPdf = async (lines) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([300, 400]);
  for (const line of lines) {
    page.drawText(line.text, {
      x: line.x ?? 40,
      y: line.y,
      size: 12,
      font,
    });
  }
  return new Uint8Array(await doc.save());
};

const decode = (bytes) => new TextDecoder().decode(bytes);

// Some pdf ops read files from params, but their contract binding does not declare `files`
// yet (see docs/TECH_DEBT.md); run those straight through the engine.
const runEngine = (capabilityId, params) =>
  pdfEngine.execute({
    capability: menu.get(capabilityId),
    order: { capabilityId, params, provenance: `direct ${capabilityId} test` },
  });

test("delete-pages removes only the selected pages and keeps the rest in order", async () => {
  const result = await runEngine("delete-pages", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    pages: [2],
  });

  assert.equal(result.ok, true);
  assert.equal(result.verified, true);
  assert.deepEqual(
    await sizesOf(result.outputs[0]),
    [100, 300],
    "the middle page is gone and the other two keep their order",
  );
});

test("delete-pages refuses a selection that would leave no page", async () => {
  const result = await runEngine("delete-pages", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    pages: [1, 2, 3],
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "empty_document");
});

test("reorder rewrites the pages in the requested order", async () => {
  const result = await runEngine("reorder", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    order: [3, 1, 2],
  });

  assert.equal(result.ok, true);
  assert.equal(result.verified, true);
  assert.deepEqual(await sizesOf(result.outputs[0]), [300, 100, 200]);
});

test("reorder refuses a list that repeats or drops a page", async () => {
  const result = await pdfEngine.execute({
    capability: menu.get("reorder"),
    order: {
      capabilityId: "reorder",
      params: {
        files: [{ name: "a.pdf", bytes: await threePages() }],
        order: [1, 1, 2],
      },
      provenance: "direct",
    },
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "invalid_order");
});

test("sign draws the signature and returns a larger, unchanged-length-free file", async () => {
  const bytes = await threePages();
  const result = await runEngine("sign", {
    files: [{ name: "a.pdf", bytes }],
    signature: "Kamal H.",
    page: 1,
  });

  assert.equal(result.ok, true);
  assert.equal(result.verified, true);
  assert.ok(
    result.outputs[0].length > bytes.length,
    "the signature added bytes",
  );
  assert.deepEqual(await sizesOf(result.outputs[0]), [100, 200, 300]);
});

test("sign refuses an empty signature", async () => {
  const result = await pdfEngine.execute({
    capability: menu.get("sign"),
    order: {
      capabilityId: "sign",
      params: {
        files: [{ name: "a.pdf", bytes: await threePages() }],
        signature: "   ",
      },
      provenance: "direct",
    },
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "invalid_text");
});

test("batch-stamp returns one stamped file per input", async () => {
  const run = await runTicket(
    ticket("batch-stamp", {
      files: [
        { name: "a.pdf", bytes: await threePages() },
        { name: "b.pdf", bytes: await makePdf([[50, 50]]) },
      ],
      text: "Approved 2026",
    }),
    { menu, resolveEngine },
  );

  assert.equal(run.status, "ok");
  const result = run.results[0].result;
  assert.equal(result.verified, true);
  assert.equal(result.outputs.length, 2);
  assert.equal((await sizesOf(result.outputs[0])).length, 3);
  assert.deepEqual(await sizesOf(result.outputs[1]), [50]);
});

test("pdf-to-json returns the text layer with page geometry", async () => {
  const result = await runEngine("pdf-to-json", {
    files: [
      {
        name: "a.pdf",
        bytes: await textPdf([
          { text: "Invoice 2026", y: 340 },
          { text: "Total 120.00", y: 320 },
        ]),
      },
    ],
  });

  assert.equal(result.ok, true);
  const payload = result.outputs[0];
  assert.equal(payload.pages.length, 1);
  assert.equal(payload.pages[0].width, 300);
  assert.equal(payload.pages[0].height, 400);
  assert.match(payload.pages[0].text, /Invoice 2026/);
  assert.match(payload.pages[0].text, /Total 120\.00/);
  assert.ok(payload.pages[0].items.length >= 2);
  for (const item of payload.pages[0].items) {
    assert.ok(Number.isFinite(item.x) && Number.isFinite(item.y));
  }
});

test("auto-rename names the file after the first readable line", async () => {
  const result = await runEngine("auto-rename", {
    files: [
      {
        name: "scan.pdf",
        bytes: await textPdf([
          { text: "Invoice 2026", y: 340 },
          { text: "Total 120.00", y: 320 },
        ]),
      },
    ],
  });

  assert.equal(result.ok, true);
  assert.equal(result.outputs[0], "invoice-2026.pdf");
});

test("auto-rename refuses a PDF with no text and no title", async () => {
  const result = await runEngine("auto-rename", {
    files: [{ name: "blank.pdf", bytes: await threePages() }],
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "no_text");
});

test("extract-tables-basic turns column gaps into CSV rows in reading order", async () => {
  const result = await runEngine("extract-tables-basic", {
    files: [
      {
        name: "table.pdf",
        bytes: await textPdf([
          { text: "Item", x: 40, y: 340 },
          { text: "Price", x: 220, y: 340 },
          { text: "Ink", x: 40, y: 320 },
          { text: "12.00", x: 220, y: 320 },
        ]),
      },
    ],
  });

  assert.equal(result.ok, true);
  const csv = decode(result.outputs[0]);
  assert.equal(csv, "Item,Price\nInk,12.00\n");
});

test("extract-images pulls an embedded JPEG out byte for byte", async () => {
  const jpeg = Uint8Array.from(
    Buffer.from(
      "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==",
      "base64",
    ),
  );
  const doc = await PDFDocument.create();
  const image = await doc.embedJpg(jpeg);
  const page = doc.addPage([100, 100]);
  page.drawImage(image, { x: 10, y: 10, width: 40, height: 40 });
  const bytes = new Uint8Array(await doc.save());

  const result = await runEngine("extract-images", {
    files: [{ name: "photo.pdf", bytes }],
  });

  assert.equal(result.ok, true);
  const outputs = result.outputs;
  assert.equal(outputs.length, 1);
  assert.deepEqual([...outputs[0].slice(0, 3)], [0xff, 0xd8, 0xff]);
  assert.equal(outputs[0].length, jpeg.length);
});

test("extract-images says so when a page has no embedded JPEG", async () => {
  const result = await runEngine("extract-images", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "no_images");
});

test("redact-basic needs a real canvas to bake the black boxes in", async () => {
  const bytes = await textPdf([{ text: "mail kamal@example.com", y: 340 }]);
  const result = await runEngine("redact-basic", {
    files: [{ name: "a.pdf", bytes }],
    patterns: { email: true },
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "canvas_unavailable");
});

test("redact-basic refuses a pattern record it cannot read", async () => {
  const bytes = await textPdf([{ text: "mail kamal@example.com", y: 340 }]);
  const result = await pdfEngine.execute({
    capability: menu.get("redact-basic"),
    order: {
      capabilityId: "redact-basic",
      params: {
        files: [{ name: "a.pdf", bytes }],
        patterns: { unknown: true },
      },
      provenance: "direct",
    },
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "invalid_patterns");
});

test("every implemented pdf op resolves to the pdf engine", () => {
  const ids = [
    "merge",
    "split",
    "rotate",
    "watermark",
    "page-numbers",
    "repair",
    "jpg-to-pdf",
    "pdf-to-jpg",
    "delete-pages",
    "reorder",
    "sign",
    "batch-stamp",
    "compress",
    "auto-rename",
    "pdf-to-json",
    "extract-tables-basic",
    "extract-images",
    "redact-basic",
  ];
  for (const id of ids) {
    const capability = menu.get(id);
    assert.ok(capability, `${id} is in the menu`);
    assert.equal(resolveEngine(capability)?.id, "pdf", `${id} resolves to pdf`);
    assert.equal(pdfEngine.supports(capability), true, `${id} is supported`);
  }
});

test("an op the pdf engine does not implement returns unsupported_op", async () => {
  const result = await pdfEngine.execute({
    capability: { id: "protect", engine: "pdf", op: "protect" },
    order: {
      capabilityId: "protect",
      params: { files: [] },
      provenance: "direct",
    },
  });

  assert.equal(result.ok, false);
  assert.equal(result.verified, false);
  assert.equal(result.error.code, "unsupported_op");
});
