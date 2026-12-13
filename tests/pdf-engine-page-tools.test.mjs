import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, degrees } from "pdf-lib";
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

test("split and rotate resolve to the pdf engine", () => {
  for (const id of [
    "split",
    "rotate",
    "compress",
    "delete-pages",
    "reorder",
    "sign",
    "protect",
    "unlock",
  ]) {
    const capability = menu.get(id);
    assert.equal(resolveEngine(capability)?.id, "pdf", `${id} resolves`);
    assert.equal(pdfEngine.supports(capability), true, `${id} is supported`);
  }
  assert.equal(
    pdfEngine.supports(menu.get("redact-basic")),
    false,
    "redact-basic is still unimplemented",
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

test("an op the pdf engine does not implement returns unsupported_op", async () => {
  const result = await pdfEngine.execute({
    capability: { id: "redact-basic", engine: "pdf", op: "redactBasic" },
    order: {
      capabilityId: "redact-basic",
      params: { files: [] },
      provenance: "direct",
    },
  });

  assert.equal(result.ok, false);
  assert.equal(result.verified, false);
  assert.equal(result.error.code, "unsupported_op");
});
