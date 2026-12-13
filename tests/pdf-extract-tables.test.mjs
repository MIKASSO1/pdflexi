import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import { buildMenu } from "../src/core/capabilities/contract.mjs";
import {
  listEngines,
  registerEngine,
  resolveEngine,
} from "../src/core/engines/registry.ts";
import { pdfEngine } from "../src/core/engines/pdfEngine.ts";
import { protectPdf } from "../src/core/engines/pdfCrypto.ts";

const { menu } = buildMenu(registryJson);
if (!listEngines().includes(pdfEngine.id)) registerEngine(pdfEngine);

const runEngine = (capabilityId, params) =>
  pdfEngine.execute({
    capability: menu.get(capabilityId),
    order: { capabilityId, params, provenance: `direct ${capabilityId} test` },
  });

const extract = (file, params = {}) =>
  runEngine("extract-tables-basic", { files: [file], ...params });

const parseOutput = (result) =>
  JSON.parse(new TextDecoder().decode(result.outputs[0].bytes));

// A page is a list of draw calls: a table row is one drawText per cell, at the same y and at
// x values that repeat from row to row. That is all the engine is allowed to see.
const drawsOfTable = (
  rows,
  { x = 60, top = 760, rowGap = 22, columnGap = 120 } = {},
) =>
  rows.flatMap((cells, rowIndex) =>
    cells.flatMap((text, columnIndex) =>
      text === ""
        ? []
        : [
            {
              text,
              x: x + columnIndex * columnGap,
              y: top - rowIndex * rowGap,
            },
          ],
    ),
  );

const pdfOf = async (pages) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const draws of pages) {
    const page = doc.addPage([595, 842]);
    for (const draw of draws)
      page.drawText(draw.text, { x: draw.x, y: draw.y, size: 10, font });
  }
  return { name: "report.pdf", bytes: new Uint8Array(await doc.save()) };
};

const TABLE = [
  ["Name", "Qty", "Price"],
  ["Apples", "12", "2.50"],
  ["Pears", "7", "3.10"],
];

test("extract-tables-basic is in the menu, free and local, one file in", () => {
  const capability = menu.get("extract-tables-basic");

  assert.ok(capability, "extract-tables-basic is in the menu");
  assert.equal(resolveEngine(capability)?.id, "pdf");
  assert.equal(pdfEngine.supports(capability), true);
  assert.equal(capability.params.files.min, 1);
  assert.equal(capability.params.files.max, 1);
  assert.equal(capability.requiresAi, false);
});

test("a real table comes out as rows and cells in reading order", async () => {
  const file = await pdfOf([drawsOfTable(TABLE)]);
  const result = await extract(file);

  assert.equal(result.ok, true, result.error?.message);
  const document = parseOutput(result);
  assert.equal(document.schema, "extract-tables-basic/1");
  assert.equal(document.source.pages, 1);
  assert.equal(document.tables.length, 1);

  const [table] = document.tables;
  assert.equal(table.page, 1);
  assert.equal(table.rows.length, 3);
  assert.deepEqual(
    table.rows.map((row) => row.cells.map((cell) => cell.text)),
    TABLE,
  );
  for (const row of table.rows) {
    for (const cell of row.cells) {
      assert.equal(typeof cell.x, "number");
      assert.equal(typeof cell.y, "number");
      assert.ok(cell.width > 0);
    }
  }
  // The box wraps the cells: it starts at the first column and reaches the last one.
  assert.ok(table.box.x <= 60.5 && table.box.x >= 59.5);
  assert.ok(table.box.width >= 240);
  assert.ok(table.box.height > 0);
  assert.ok(table.box.y > 690 && table.box.y < 760);
});

test("tables on several pages come out page by page, in page order", async () => {
  const second = [
    ["Item", "Cost"],
    ["Pen", "1.20"],
  ];
  const file = await pdfOf([
    drawsOfTable(TABLE),
    drawsOfTable(second, { top: 700 }),
  ]);
  const result = await extract(file);

  assert.equal(result.ok, true, result.error?.message);
  const document = parseOutput(result);
  assert.deepEqual(
    document.tables.map((table) => table.page),
    [1, 2],
  );
  assert.deepEqual(
    document.tables[1].rows.map((row) => row.cells.map((cell) => cell.text)),
    second,
  );
});

test("two tables stacked on one page with no shared column are two tables", async () => {
  const lower = [
    [
      { text: "Alpha", x: 340, y: 640 },
      { text: "1", x: 440, y: 640 },
    ],
    [
      { text: "Beta", x: 340, y: 620 },
      { text: "2", x: 440, y: 620 },
    ],
  ];
  const file = await pdfOf([[...drawsOfTable(TABLE), ...lower.flat()]]);
  const result = await extract(file);

  assert.equal(result.ok, true, result.error?.message);
  const document = parseOutput(result);
  assert.equal(document.tables.length, 2);
  assert.deepEqual(
    document.tables[0].rows.map((row) => row.cells.map((cell) => cell.text)),
    TABLE,
  );
  assert.deepEqual(
    document.tables[1].rows.map((row) => row.cells.map((cell) => cell.text)),
    [
      ["Alpha", "1"],
      ["Beta", "2"],
    ],
  );
});

test("a row that leaves a column empty keeps an empty string, not a made-up value", async () => {
  const rows = [
    ["Name", "Qty", "Price"],
    ["Apples", "", "2.50"],
    ["Pears", "7", "3.10"],
  ];
  const file = await pdfOf([drawsOfTable(rows)]);
  const result = await extract(file);

  assert.equal(result.ok, true, result.error?.message);
  const [table] = parseOutput(result).tables;
  const gap = table.rows[1].cells[1];

  assert.equal(gap.text, "");
  assert.equal(gap.x, null);
  assert.equal(gap.y, null);
  assert.equal(gap.width, null);
  assert.equal(gap.height, null);
  // The cell next to it kept its own text and place: nothing shifted into the gap.
  assert.equal(table.rows[1].cells[0].text, "Apples");
  assert.equal(table.rows[1].cells[2].text, "2.50");
});

test("the pages parameter reads only the pages asked for", async () => {
  const second = [
    ["Item", "Cost"],
    ["Pen", "1.20"],
  ];
  const file = await pdfOf([
    drawsOfTable(TABLE),
    drawsOfTable(second, { top: 700 }),
  ]);
  const result = await extract(file, { pages: [2] });

  assert.equal(result.ok, true, result.error?.message);
  const document = parseOutput(result);
  assert.deepEqual(document.pagesRead, [2]);
  assert.deepEqual(
    document.tables.map((table) => table.page),
    [2],
  );
});

test("the input PDF is unchanged, byte for byte", async () => {
  const file = await pdfOf([drawsOfTable(TABLE)]);
  const before = file.bytes.slice();
  const result = await extract(file);

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(file.bytes.length, before.length);
  assert.ok(
    file.bytes.every((value, index) => value === before[index]),
    "the caller's bytes are the bytes that went in",
  );
  assert.match(result.outputs[0].name, /^report-tables\.json$/);
});

test("the same PDF gives the same JSON file twice", async () => {
  const file = await pdfOf([drawsOfTable(TABLE)]);
  const first = await extract(file);
  const second = await extract(file);

  assert.equal(first.ok, true, first.error?.message);
  assert.equal(second.ok, true, second.error?.message);
  assert.equal(
    new TextDecoder().decode(first.outputs[0].bytes),
    new TextDecoder().decode(second.outputs[0].bytes),
  );
});

test("prose lines that only share one left edge are not a table", async () => {
  const lines = [
    "This is an ordinary paragraph of a report.",
    "It begins at the same margin on every line,",
    "so every left edge is the same left edge.",
  ].map((text, index) => ({ text, x: 60, y: 700 - index * 20 }));
  const file = await pdfOf([lines]);
  const result = await extract(file);

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "no_tables");
  assert.match(result.error.message, /does not line up/);
  assert.equal(result.outputs.length, 0);
});

test("a page with no text layer is refused, not answered with an empty file", async () => {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  const file = { name: "scan.pdf", bytes: new Uint8Array(await doc.save()) };
  const result = await extract(file);

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "no_tables");
  assert.match(result.error.message, /no readable text layer/);
  assert.equal(result.outputs.length, 0);
});

test("a corrupt file is refused as unreadable, with no output", async () => {
  const result = await extract({
    name: "broken.pdf",
    bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7]),
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "unreadable_pdf");
  assert.equal(result.outputs.length, 0);
});

test("a password-protected PDF is refused and the message says to unlock it first", async () => {
  const file = await pdfOf([drawsOfTable(TABLE)]);
  const sealed = await protectPdf(file.bytes, {
    password: "open-sesame",
    ownerPassword: "open-sesame",
  });
  const result = await extract({ name: "locked.pdf", bytes: sealed.bytes });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "unreadable_pdf");
  assert.match(result.error.message, /unlock it first/);
  assert.equal(result.outputs.length, 0);
});

test("pages that do not exist are refused before any text is read", async () => {
  const file = await pdfOf([drawsOfTable(TABLE)]);
  const result = await extract(file, { pages: [9] });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "invalid_pages");
  assert.equal(result.outputs.length, 0);
});
