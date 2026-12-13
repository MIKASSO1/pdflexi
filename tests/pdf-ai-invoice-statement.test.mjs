import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import { buildMenu, runTicket } from "../src/core/capabilities/contract.mjs";
import { listEngines, registerEngine } from "../src/core/engines/registry.ts";
import {
  MAX_PAGES,
  MAX_ROWS,
  aiEngine,
  bankStatementRowsDocument,
  contractRisksDocument,
  invoiceRowsDocument,
  verifyBankStatementRows,
  verifyInvoiceRows,
} from "../src/core/engines/aiEngine.ts";

const { menu } = buildMenu(registryJson);
if (!listEngines().includes(aiEngine.id)) registerEngine(aiEngine);

const INVOICE = [
  "Northwind Trading LLC",
  "Invoice No. INV-2026-0042",
  "Date: 04/01/2026",
  "Consulting services 1200.00",
  "Travel expenses 300.00",
  "Subtotal 1500.00",
  "VAT 5% 75.00",
  "Total USD 1575.00",
];

const STATEMENT_PAGES = [
  [
    "Jordan Commercial Bank",
    "Account 0123-456789",
    "Opening balance 1000.00",
    "01/02/2026 Salary deposit 2000.00 3000.00",
    "03/02/2026 Rent payment -500.00 2500.00",
  ],
  ["05/02/2026 Grocery store -125.50 2374.50", "Closing balance 2374.50"],
];

const makePdf = async (pages) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = doc.addPage();
    let y = 760;
    for (const line of lines) {
      page.drawText(line, { x: 40, y, size: 11, font });
      y -= 16;
    }
  }
  return new Uint8Array(await doc.save());
};

const invoicePdf = () => makePdf([INVOICE]);
const statementPdf = () => makePdf(STATEMENT_PAGES);
const invoiceTexts = () => [INVOICE.join(" ")];
const statementTexts = () => STATEMENT_PAGES.map((lines) => lines.join(" "));

const answers = (text, spy) => async (request) => {
  spy?.push(request);
  return text;
};

const invoice = (overrides = {}) => ({
  vendor: "Northwind Trading LLC",
  number: "INV-2026-0042",
  date: "2026-01-04",
  currency: "USD",
  subtotal: 1500,
  tax: 75,
  total: 1575,
  page: 1,
  items: [
    { description: "Consulting services", amount: 1200 },
    { description: "Travel expenses", amount: 300 },
  ],
  ...overrides,
});

const INVOICE_OK = JSON.stringify({ invoices: [invoice()] });

const statement = (overrides = {}) => ({
  account: "0123-456789",
  currency: "USD",
  openingBalance: 1000,
  closingBalance: 2374.5,
  transactions: [
    {
      date: "2026-02-01",
      description: "Salary deposit",
      amount: 2000,
      page: 1,
    },
    { date: "2026-02-03", description: "Rent payment", amount: -500, page: 1 },
    {
      date: "2026-02-05",
      description: "Grocery store",
      amount: -125.5,
      page: 2,
    },
  ],
  ...overrides,
});

const STATEMENT_OK = JSON.stringify(statement());

const invoiceCheck = (answer, texts, pages = 1) =>
  verifyInvoiceRows(answer, "", pages, texts);

// --- the invoice schema, measured against a page -------------------------

test("an invoice whose fields are on its page and whose amounts add up is accepted", () => {
  const result = invoiceCheck(INVOICE_OK, invoiceTexts());
  assert.equal(result.ok, true, JSON.stringify(result));
});

test("item amounts that do not add up to the stated subtotal are refused", () => {
  const answer = JSON.stringify({
    invoices: [
      invoice({
        subtotal: 1600,
        total: 1675,
        items: [{ description: "Consulting services", amount: 1200 }],
      }),
    ],
  });
  const result = invoiceCheck(answer, invoiceTexts());
  assert.equal(result.ok, false);
  assert.ok(
    result.reasons.some((reason) => reason.includes("add up to 1200.00")),
    JSON.stringify(result.reasons),
  );
});

test("a subtotal plus tax that misses the total is refused", () => {
  const answer = JSON.stringify({
    invoices: [invoice({ subtotal: 1500, tax: 75, total: 1600 })],
  });
  const result = invoiceCheck(answer, invoiceTexts());
  assert.equal(result.ok, false);
  assert.ok(
    result.reasons.some((reason) => reason.includes("subtotal plus tax")),
    JSON.stringify(result.reasons),
  );
});

test("a vendor or item description not printed on the page is refused", () => {
  const answer = JSON.stringify({
    invoices: [
      invoice({
        vendor: "Northwind Trading Group",
        items: [
          { description: "Consulting work", amount: 1200 },
          { description: "Travel expenses", amount: 300 },
        ],
      }),
    ],
  });
  const result = invoiceCheck(answer, invoiceTexts());
  assert.equal(result.ok, false);
  assert.ok(
    result.reasons.some((reason) => reason.includes("vendor is not printed")),
    JSON.stringify(result.reasons),
  );
  assert.ok(
    result.reasons.some((reason) =>
      reason.includes("description is not printed"),
    ),
    JSON.stringify(result.reasons),
  );
});

test("a key the invoice schema does not define is refused", () => {
  const answer = JSON.stringify({
    invoices: [invoice({ buyer: "Someone Else" })],
  });
  const result = invoiceCheck(answer, invoiceTexts());
  assert.equal(result.ok, false);
  assert.ok(
    result.reasons.some((reason) => reason.includes("buyer")),
    JSON.stringify(result.reasons),
  );
});

test("a number whose separators cannot be told apart is refused, not guessed", () => {
  const texts = ["Invoice No. 7 Total 1.234 USD"];
  const answer = JSON.stringify({
    invoices: [
      invoice({
        number: "7",
        vendor: "Invoice No.",
        subtotal: undefined,
        tax: undefined,
        total: 1234,
        items: [{ description: "Total", amount: 1234 }],
      }),
    ],
  });
  const result = invoiceCheck(answer, texts);
  assert.equal(result.ok, false);
  assert.ok(
    result.reasons.some((reason) => reason.includes("separators")),
    JSON.stringify(result.reasons),
  );
});

// --- the statement schema, measured against a page ----------------------

test("a statement whose transactions match its balances is accepted across two pages", () => {
  const result = verifyBankStatementRows(STATEMENT_OK, "", 2, statementTexts());
  assert.equal(result.ok, true, JSON.stringify(result));
});

test("transactions that do not move the balance by the printed amount are refused", () => {
  const answer = JSON.stringify(statement({ closingBalance: 2400 }));
  const result = verifyBankStatementRows(answer, "", 2, statementTexts());
  assert.equal(result.ok, false);
  assert.ok(
    result.reasons.some((reason) =>
      reason.includes("the statement's balances move by"),
    ),
    JSON.stringify(result.reasons),
  );
});

test("a row that names a page its date is not printed on is refused", () => {
  const moved = statement();
  moved.transactions[2].page = 1;
  const result = verifyBankStatementRows(
    JSON.stringify(moved),
    "",
    2,
    statementTexts(),
  );
  assert.equal(result.ok, false);
  assert.ok(
    result.reasons.some((reason) => reason.includes("transaction 3 date")),
    JSON.stringify(result.reasons),
  );
});

test("a statement without both printed balances is refused, since the sum cannot be checked", () => {
  const without = statement();
  delete without.openingBalance;
  const result = verifyBankStatementRows(
    JSON.stringify(without),
    "",
    2,
    statementTexts(),
  );
  assert.equal(result.ok, false);
  assert.ok(
    result.reasons.some((reason) => reason.includes("missing openingBalance")),
    JSON.stringify(result.reasons),
  );
});

test("a paraphrased transaction description is refused", () => {
  const paraphrased = statement();
  paraphrased.transactions[1].description = "Monthly rent";
  const result = verifyBankStatementRows(
    JSON.stringify(paraphrased),
    "",
    2,
    statementTexts(),
  );
  assert.equal(result.ok, false);
  assert.ok(
    result.reasons.some((reason) =>
      reason.includes("description is not printed"),
    ),
    JSON.stringify(result.reasons),
  );
});

test("a balance that no page prints is refused", () => {
  const answer = JSON.stringify(statement({ openingBalance: 999 }));
  const result = verifyBankStatementRows(answer, "", 2, statementTexts());
  assert.equal(result.ok, false);
  assert.ok(
    result.reasons.some((reason) =>
      reason.includes("openingBalance 999.00 is not printed"),
    ),
    JSON.stringify(result.reasons),
  );
});

test("an invoice with no subtotal and no tax is accepted when the items add up to the total", () => {
  const answer = JSON.stringify({
    invoices: [invoice({ subtotal: undefined, tax: undefined, total: 1500 })],
  });
  const result = invoiceCheck(answer, invoiceTexts());
  assert.equal(result.ok, true, JSON.stringify(result));
});

test("an invoice with no subtotal and no tax is refused when the items miss the total", () => {
  const answer = JSON.stringify({
    invoices: [invoice({ subtotal: undefined, tax: undefined, total: 1575 })],
  });
  const result = invoiceCheck(answer, invoiceTexts());
  assert.equal(result.ok, false);
  assert.ok(
    result.reasons.some(
      (reason) =>
        reason.includes("add up to 1500.00") && reason.includes("1575.00"),
    ),
    JSON.stringify(result.reasons),
  );
});

test("an invoice with a subtotal and no tax is accepted when subtotal, items and total agree", () => {
  const answer = JSON.stringify({
    invoices: [invoice({ subtotal: 1500, tax: undefined, total: 1500 })],
  });
  const result = invoiceCheck(answer, invoiceTexts());
  assert.equal(result.ok, true, JSON.stringify(result));
});

test("an invoice with a subtotal and no tax is refused when the subtotal is not the total", () => {
  const answer = JSON.stringify({
    invoices: [invoice({ subtotal: 1500, tax: undefined, total: 1575 })],
  });
  const result = invoiceCheck(answer, invoiceTexts());
  assert.equal(result.ok, false);
  assert.ok(
    result.reasons.some((reason) =>
      reason.includes("subtotal plus tax is 1500.00"),
    ),
    JSON.stringify(result.reasons),
  );
});

test("a tax with no subtotal is refused, never added to a missing subtotal of zero", () => {
  const answer = JSON.stringify({
    invoices: [invoice({ subtotal: undefined, tax: 75, total: 1575 })],
  });
  const result = invoiceCheck(answer, invoiceTexts());
  assert.equal(result.ok, false);
  assert.ok(
    result.reasons.some((reason) =>
      reason.includes("states a tax but no subtotal"),
    ),
    JSON.stringify(result.reasons),
  );
});

// --- the row cap, on both capabilities ----------------------------------

test(`${MAX_ROWS + 1} item rows are refused with row_limit_exceeded, not trimmed`, async () => {
  const items = Array.from({ length: MAX_ROWS + 1 }, () => ({
    description: "Consulting services",
    amount: 1,
  }));
  const answer = JSON.stringify({
    invoices: [invoice({ subtotal: 41, tax: 0, total: 41, items })],
  });
  const result = await invoiceRowsDocument({
    bytes: await invoicePdf(),
    generator: answers(answer),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "row_limit_exceeded");
  assert.ok(result.message.includes(`at most ${MAX_ROWS}`), result.message);
});

test(`${MAX_ROWS + 1} transactions are refused with row_limit_exceeded, not trimmed`, async () => {
  const transactions = Array.from({ length: MAX_ROWS + 1 }, () => ({
    date: "2026-02-01",
    description: "Salary deposit",
    amount: 0,
    page: 1,
  }));
  const answer = JSON.stringify(
    statement({ transactions, openingBalance: 1000, closingBalance: 1000 }),
  );
  const result = await bankStatementRowsDocument({
    bytes: await statementPdf(),
    generator: answers(answer),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "row_limit_exceeded");
  assert.ok(result.message.includes(`at most ${MAX_ROWS}`), result.message);
});

// --- end to end through the engine --------------------------------------

test("invoice-excel returns the verified JSON rows and leaves the file untouched", async () => {
  const spy = [];
  const bytes = await invoicePdf();
  const before = Uint8Array.from(bytes);
  const result = await invoiceRowsDocument({
    bytes,
    generator: answers(INVOICE_OK, spy),
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(JSON.parse(result.text).invoices[0].number, "INV-2026-0042");
  assert.ok(spy[0].system.includes('"invoices"'), spy[0].system);
  assert.equal(spy[0].maxTokens, 3000, "the row task has its own budget");
  assert.deepEqual(Uint8Array.from(bytes), before, "the input is not mutated");
});

test("bank-statement-excel returns the verified JSON rows and leaves the file untouched", async () => {
  const spy = [];
  const bytes = await statementPdf();
  const before = Uint8Array.from(bytes);
  const result = await bankStatementRowsDocument({
    bytes,
    generator: answers(STATEMENT_OK, spy),
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(JSON.parse(result.text).transactions.length, 3);
  assert.ok(spy[0].system.includes('"transactions"'), spy[0].system);
  assert.ok(
    spy[0].user.includes("Closing balance 2374.50"),
    "the second page is read",
  );
  assert.deepEqual(Uint8Array.from(bytes), before, "the input is not mutated");
});

test("a row answer that fails verification is refused, not shipped", async () => {
  const answer = JSON.stringify({
    invoices: [
      invoice({
        total: 1575,
        items: [{ description: "Consulting services", amount: 1200 }],
      }),
    ],
  });
  const result = await invoiceRowsDocument({
    bytes: await invoicePdf(),
    generator: answers(answer),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "unverified_output");
  assert.ok(result.message.includes("add up to"), result.message);
});

test("both capabilities are routed by runTicket and fail honestly without a model", async () => {
  for (const [capabilityId, bytes] of [
    ["invoice-excel", await invoicePdf()],
    ["bank-statement-excel", await statementPdf()],
  ]) {
    const run = await runTicket(
      {
        schemaVersion: 1,
        goal: capabilityId,
        steps: [
          {
            id: "s1",
            capabilityId,
            params: { files: [{ name: "document.pdf", bytes }] },
            provenance: `${capabilityId} on one file`,
          },
        ],
      },
      {
        menu,
        resolveEngine: (capability) =>
          aiEngine.supports(capability) ? aiEngine : undefined,
      },
    );
    assert.equal(run.status, "failed", `${capabilityId} needs a model`);
    assert.equal(run.results[0].result.error.code, "model_not_available");
  }
});

test("a document of more than 20 pages is refused, not cut, with the right wording", async () => {
  const pages = Array.from({ length: MAX_PAGES + 1 }, () => INVOICE);
  const document = await makePdf(pages);
  const result = await invoiceRowsDocument({
    bytes: document,
    generator: answers(INVOICE_OK),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "too_many_pages");
  assert.ok(
    result.message.includes("reading invoices into rows"),
    result.message,
  );
});

test("no request leaves the machine and the input is not mutated while a table is read", async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    calls.push(args);
    throw new Error("the network is not used");
  };
  try {
    const bytes = await statementPdf();
    const result = await bankStatementRowsDocument({
      bytes,
      generator: async () => {
        bytes[0] = 0;
        return STATEMENT_OK;
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, "input_mutated");
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(calls.length, 0, "nothing was fetched");
});

test("the two row tasks get the larger budget while the five report tasks keep the short one", async () => {
  const CONTRACT = [
    "Either party may end this contract with thirty days written notice.",
  ];
  const contractAnswer = JSON.stringify({
    risks: [
      {
        quote: CONTRACT[0],
        page: 1,
        why: "Thirty days is short for a written notice.",
      },
    ],
  });
  const reportSpy = [];
  const report = await contractRisksDocument({
    bytes: await makePdf([CONTRACT]),
    generator: answers(contractAnswer, reportSpy),
  });
  assert.equal(report.ok, true, JSON.stringify(report));
  assert.equal(reportSpy[0].maxTokens, 300, "a report keeps the short budget");

  const rowSpy = [];
  await invoiceRowsDocument({
    bytes: await invoicePdf(),
    generator: answers(INVOICE_OK, rowSpy),
  });
  assert.equal(rowSpy[0].maxTokens, 3000, "a table gets the larger budget");
});
