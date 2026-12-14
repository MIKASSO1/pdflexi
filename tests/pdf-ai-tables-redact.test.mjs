import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import {
  buildMenu,
  validateOrder,
} from "../src/core/capabilities/contract.mjs";
import { listEngines, registerEngine } from "../src/core/engines/registry.ts";
import { readPdfText } from "../src/core/engines/pdfEngine.ts";
import {
  MAX_REDACTIONS,
  MAX_TABLE_COLUMNS,
  MAX_TABLE_ROWS,
  aiEngine,
  redactDocument,
  resolvePageChoice,
  tablesDocument,
  verifyRedactionPlan,
  verifyTableReport,
} from "../src/core/engines/aiEngine.ts";

const { menu } = buildMenu(registryJson);
if (!listEngines().includes(aiEngine.id)) registerEngine(aiEngine);

// One drawText call is one printed run, so a test can put a phrase on the page as the only
// text in its run — the shape a phrase has to have before it can be cut out.
const makePdf = async (pages) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const rows of pages) {
    const page = doc.addPage();
    let y = 760;
    for (const cells of rows) {
      for (const cell of cells) {
        page.drawText(cell.text, { x: cell.x, y, size: 11, font });
      }
      y -= 16;
    }
  }
  return new Uint8Array(await doc.save());
};

const line = (text, x = 40) => [{ text, x }];
const answers = (text, spy) => async (request) => {
  spy?.push(request);
  return text;
};

const ANSWER = async (bytes) => {
  const read = await readPdfText(bytes);
  assert.equal(read.ok, true);
  return read.pages.map((page) => page.text);
};

// --- the two capability entries ------------------------------------------------------

test("both capabilities declare one required file and keep their own shape", () => {
  for (const [id, output] of [
    ["extract-tables-ai", "json"],
    ["redact-ai", "pdf"],
  ]) {
    const capability = menu.get(id);
    assert.equal(capability.engine, "ai", `${id} runs on the ai engine`);
    assert.equal(capability.output, output, `${id} output kind`);
    assert.equal(capability.requiresAi, true, `${id} needs a model`);
    assert.deepEqual(
      capability.params.files,
      { type: "files", min: 1, max: 1, required: true },
      `${id} takes exactly one file, declared in params`,
    );
    assert.equal(
      aiEngine.supports(capability),
      true,
      `${id} is routed by the engine`,
    );
  }
  assert.equal(menu.get("redact-ai").params.instructions.required, true);
  assert.equal(menu.get("extract-tables-ai").params.pages.type, "pages");
});

test("the contract refuses an order that carries no file", () => {
  for (const id of ["extract-tables-ai", "redact-ai"]) {
    const params =
      id === "redact-ai" ? { instructions: "hide the phone number" } : {};
    const issues = validateOrder(
      { capabilityId: id, params, provenance: `${id} without a file` },
      menu,
    );
    assert.ok(issues.length > 0, `${id} without a file`);
    assert.ok(
      issues.some((issue) => issue.param === "files"),
      JSON.stringify(issues),
    );
  }
});

// --- extract-tables-ai ---------------------------------------------------------------

const STOCK_PAGES = [
  [
    line("Warehouse stock report"),
    [
      { text: "Item", x: 40 },
      { text: "Qty", x: 200 },
      { text: "Price", x: 280 },
    ],
    [
      { text: "Bolt", x: 40 },
      { text: "10", x: 200 },
      { text: "2.50", x: 280 },
    ],
    [
      { text: "Nut", x: 40 },
      { text: "5", x: 200 },
      { text: "1.20", x: 280 },
    ],
    [
      { text: "Total", x: 40 },
      { text: "3.70", x: 280 },
    ],
  ],
];

const stock = () => ({
  tables: [
    {
      page: 1,
      title: "Warehouse stock report",
      columns: ["Item", "Qty", "Price"],
      rows: [
        ["Bolt", 10, 2.5],
        ["Nut", 5, 1.2],
      ],
      totals: [null, null, 3.7],
    },
  ],
});

test("a table whose every cell is printed on its page is handed on unchanged", async () => {
  const bytes = await makePdf(STOCK_PAGES);
  const answer = JSON.stringify(stock());
  const result = await tablesDocument({ bytes, generator: answers(answer) });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.text, answer);
  assert.equal(result.pages, 1);
  // The cells are proved against this page text, which is what the run read.
  const [text] = await ANSWER(bytes);
  for (const cell of ["Bolt", "10", "2.50", "Nut", "1.20", "3.70"]) {
    assert.ok(text.includes(cell), `page text carries ${cell}`);
  }
});

test("a cell that is not printed on the page is refused, not smoothed over", async () => {
  const bytes = await makePdf(STOCK_PAGES);
  const bad = stock();
  bad.tables[0].rows[0][0] = "Bolts";
  const result = await tablesDocument({
    bytes,
    generator: answers(JSON.stringify(bad)),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "unverified_output");
  assert.ok(result.message.includes("cell 1 of row 1"), result.message);
  assert.ok(result.message.includes("not printed"), result.message);
});

test("a printed total that the cells do not add up to is refused with the sum", async () => {
  const bytes = await makePdf([
    [
      line("Warehouse stock report"),
      [
        { text: "Item", x: 40 },
        { text: "Qty", x: 200 },
        { text: "Price", x: 280 },
      ],
      [
        { text: "Bolt", x: 40 },
        { text: "10", x: 200 },
        { text: "2.50", x: 280 },
      ],
      [
        { text: "Nut", x: 40 },
        { text: "5", x: 200 },
        { text: "1.20", x: 280 },
      ],
      [
        { text: "Total", x: 40 },
        { text: "9.99", x: 280 },
      ],
    ],
  ]);
  const bad = stock();
  bad.tables[0].totals = [null, null, 9.99];
  const result = await tablesDocument({
    bytes,
    generator: answers(JSON.stringify(bad)),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "unverified_output");
  assert.ok(result.message.includes("adds up to 3.70"), result.message);
});

test("a table of more than 25 rows is refused with row_limit_exceeded", async () => {
  const rows = Array.from({ length: MAX_TABLE_ROWS + 1 }, (_, index) => [
    { text: `Item ${index}`, x: 40 },
    { text: "1", x: 200 },
  ]);
  const bytes = await makePdf([[line("Stock"), ...rows]]);
  const answer = {
    tables: [
      {
        page: 1,
        columns: ["Item", "Qty"],
        rows: rows.map((_, index) => [`Item ${index}`, 1]),
      },
    ],
  };
  const result = await tablesDocument({
    bytes,
    generator: answers(JSON.stringify(answer)),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "row_limit_exceeded");
  assert.ok(result.message.includes("at most 25"), result.message);
});

test("a table of more than 8 columns is refused with column_limit_exceeded", async () => {
  const width = MAX_TABLE_COLUMNS + 1;
  const headings = Array.from({ length: width }, (_, index) => ({
    text: `C${index}`,
    x: 40 + index * 50,
  }));
  const values = Array.from({ length: width }, (_, index) => ({
    text: `${index}`,
    x: 40 + index * 50,
  }));
  const bytes = await makePdf([[headings, values]]);
  const answer = {
    tables: [
      {
        page: 1,
        columns: headings.map((cell) => cell.text),
        rows: [values.map((cell) => cell.text)],
      },
    ],
  };
  const result = await tablesDocument({
    bytes,
    generator: answers(JSON.stringify(answer)),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "column_limit_exceeded");
  assert.ok(result.message.includes("at most 8"), result.message);
});

test("a chosen page set reads only those pages, and a page outside it is refused", async () => {
  const bytes = await makePdf([
    STOCK_PAGES[0],
    [
      line("Second sheet"),
      [
        { text: "Item", x: 40 },
        { text: "Qty", x: 200 },
      ],
      [
        { text: "Screw", x: 40 },
        { text: "3", x: 200 },
      ],
    ],
  ]);
  const spy = [];
  const onPageTwo = {
    tables: [
      {
        page: 2,
        columns: ["Item", "Qty"],
        rows: [["Screw", 3]],
      },
    ],
  };
  const result = await tablesDocument({
    bytes,
    pages: { from: 2, to: 2 },
    generator: answers(JSON.stringify(onPageTwo), spy),
  });
  assert.equal(result.ok, true, result.message);
  assert.ok(spy[0].user.includes("Second sheet"), "page 2 was read");
  assert.ok(
    !spy[0].user.includes("Warehouse stock report"),
    "page 1 was not read",
  );

  const namesPageOne = {
    tables: [
      {
        page: 1,
        columns: ["Item", "Qty"],
        rows: [["Bolt", 10]],
      },
    ],
  };
  const wrong = await tablesDocument({
    bytes,
    pages: [2],
    generator: answers(JSON.stringify(namesPageOne)),
  });
  assert.equal(wrong.ok, false);
  assert.ok(wrong.message.includes("was not read in this run"), wrong.message);

  const beyond = {
    tables: [{ page: 3, columns: ["Item"], rows: [["Screw"]] }],
  };
  const outside = await tablesDocument({
    bytes,
    pages: [2],
    generator: answers(JSON.stringify(beyond)),
  });
  assert.equal(outside.ok, false);
  assert.ok(outside.message.includes("1 to 2"), outside.message);
});

test("an open page range is refused rather than guessed at", () => {
  assert.deepEqual(resolvePageChoice({ from: 2, to: 4 }).pages, [2, 3, 4]);
  assert.deepEqual(resolvePageChoice([3, 1, 3]).pages, [3, 1, 3]);
  const open = resolvePageChoice({ from: 2 });
  assert.equal(open.ok, false);
  assert.ok(open.message.includes("last page"), open.message);
});

test("no request leaves the machine while a table is read", async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    calls.push(args);
    throw new Error("the network is not used");
  };
  try {
    const bytes = await makePdf(STOCK_PAGES);
    const result = await tablesDocument({
      bytes,
      generator: answers(JSON.stringify(stock())),
    });
    assert.equal(result.ok, true, result.message);
    assert.equal(calls.length, 0, "nothing was sent anywhere");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// --- redact-ai -----------------------------------------------------------------------

const RECORD_PAGES = [
  [
    line("Employee record"),
    line("Jordan Haddad"),
    line("Salary 4200.00"),
    line("Jordan Haddad"),
    line("Notes: none"),
  ],
];

const plan = (...entries) => ({
  redactions: entries.map(([text, page = 1]) => ({ text, page })),
});

test("a named phrase is removed from the text layer and covered, and the rest stays", async () => {
  const bytes = await makePdf(RECORD_PAGES);
  const result = await redactDocument({
    bytes,
    instructions: "hide the employee's name",
    generator: answers(JSON.stringify(plan(["Jordan Haddad"]))),
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.verified, true);
  assert.equal(result.outputs.length, 1);
  const [text] = await ANSWER(result.outputs[0].bytes);
  assert.equal(text.includes("Jordan Haddad"), false, "the phrase is gone");
  assert.ok(text.includes("Employee record"), "the heading stays");
  assert.ok(text.includes("Salary 4200.00"), "the printed salary stays");
  assert.ok(text.includes("Notes: none"), "the last line stays");
});

test("a phrase printed twice on its page is removed everywhere it is named", async () => {
  const bytes = await makePdf(RECORD_PAGES);
  const result = await redactDocument({
    bytes,
    instructions: "hide the employee's name",
    generator: answers(JSON.stringify(plan(["Jordan Haddad"]))),
  });
  assert.equal(result.ok, true, result.message);
  const [text] = await ANSWER(result.outputs[0].bytes);
  assert.equal(
    text.split("Jordan Haddad").length - 1,
    0,
    "both prints are gone",
  );
});

test("a phrase printed only as part of a longer run is refused, not widened", async () => {
  const bytes = await makePdf([[line("Employee: Jordan Haddad")]]);
  const result = await redactDocument({
    bytes,
    instructions: "hide the employee's name",
    generator: answers(JSON.stringify(plan(["Jordan Haddad"]))),
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "invalid_param");
  assert.ok(
    result.error.message.includes("shares one printed run"),
    result.error.message,
  );
  assert.equal(result.outputs.length, 0, "nothing was written");
});

test("a phrase that is not printed on its page never reaches the pdf engine", async () => {
  const bytes = await makePdf(RECORD_PAGES);
  const result = await redactDocument({
    bytes,
    instructions: "hide the employee's name",
    generator: answers(JSON.stringify(plan(["Ahmad Salem"]))),
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "unverified_output");
  assert.ok(result.error.message.includes("Ahmad Salem"), result.error.message);
});

test("more phrases than one run accepts are refused with redact_limit_exceeded", async () => {
  const bytes = await makePdf(RECORD_PAGES);
  const many = plan(
    ...Array.from({ length: MAX_REDACTIONS + 1 }, (_, index) => [
      `Phrase ${index}`,
      1,
    ]),
  );
  const result = await redactDocument({
    bytes,
    instructions: "hide everything named",
    generator: answers(JSON.stringify(many)),
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "redact_limit_exceeded");
  assert.ok(result.error.message.includes("at most 100"), result.error.message);
});

test("a phrase shorter than three characters is refused", async () => {
  const bytes = await makePdf(RECORD_PAGES);
  const result = await redactDocument({
    bytes,
    instructions: "hide the initials",
    generator: answers(JSON.stringify(plan(["JH"]))),
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "unverified_output");
  assert.ok(
    result.error.message.includes("3 characters"),
    result.error.message,
  );
});

test("an answer that names no phrase writes nothing", async () => {
  const bytes = await makePdf(RECORD_PAGES);
  for (const answer of [JSON.stringify({ redactions: [] }), "{}"]) {
    const result = await redactDocument({
      bytes,
      instructions: "hide the employee's name",
      generator: answers(answer),
    });
    assert.equal(result.ok, false);
    assert.equal(result.error.code, "unverified_output");
  }
});

test("the verifier reads pages page-aligned and refuses a page that was not read", () => {
  const texts = new Array(3).fill(undefined);
  texts[1] = "Second page only";
  const check = verifyRedactionPlan(
    JSON.stringify(plan(["Second page only", 2], ["Second page only", 1])),
    2,
    3,
    texts,
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("not read in this run")),
    check.reasons.join("; "),
  );
});

test("a table answer that repeats a cell in another column is still checked cell by cell", () => {
  const check = verifyTableReport(
    JSON.stringify({
      tables: [
        {
          page: 1,
          columns: ["Item", "Item"],
          rows: [["Bolt", "Nut"]],
        },
      ],
    }),
    "Item Item Bolt Nut",
    1,
    ["Item Item Bolt Nut"],
  );
  assert.equal(check.ok, true, check.reasons?.join("; "));
});
