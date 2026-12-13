import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import { buildMenu, runTicket } from "../src/core/capabilities/contract.mjs";
import { listEngines, registerEngine } from "../src/core/engines/registry.ts";
import {
  FORGERY_DISCLAIMER,
  MAX_PAGES,
  aiEngine,
  contractRisksDocument,
  forgerySignalsDocument,
  verifyContractRisks,
  verifyForgerySignals,
} from "../src/core/engines/aiEngine.ts";

const { menu } = buildMenu(registryJson);
if (!listEngines().includes(aiEngine.id)) registerEngine(aiEngine);

const CONTRACT = [
  "The contractor delivers the reports by 1 April 2027.",
  "The client pays 40,000 in three instalments of 15,000, 15,000 and 10,000.",
  "The contractor is Ashraf Trading Company, registered in Amman.",
  "Either party may end this contract with thirty days written notice.",
];

// A two-page contract: the same text on both pages, so page numbers are measurable.
const makePdf = async (pages, { size = 11, step = 16 } = {}) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pages; i += 1) {
    const page = doc.addPage();
    let y = 780;
    for (const line of CONTRACT) {
      page.drawText(line, { x: 40, y, size, font });
      y -= step;
    }
  }
  return new Uint8Array(await doc.save());
};

const contractPdf = () => makePdf(1);
const at = (bytes, name = "contract.pdf") => ({ name, bytes });
const answers = (text, spy) => async (request) => {
  spy?.push(request);
  return text;
};
const source = () => CONTRACT.join(" ");

const RISKS_OK = JSON.stringify({
  risks: [
    {
      quote:
        "Either party may end this contract with thirty days written notice.",
      page: 1,
      why: "Thirty days is short for ending this contract.",
    },
  ],
});

const SIGNALS_OK = JSON.stringify({
  signals: [
    {
      kind: "amount",
      quote: "pays 40,000 in three instalments of 15,000, 15,000 and 10,000",
      page: 1,
      note: "The instalments add up to 40,000, so the amounts agree.",
    },
  ],
  disclaimer: FORGERY_DISCLAIMER,
});

// --- the measurable checks, run against the real verifiers ----------------

test("a risk report with a verbatim quote on a real page is accepted", () => {
  const check = verifyContractRisks(RISKS_OK, source(), 1);
  assert.equal(check.ok, true, JSON.stringify(check));
});

test("a risk whose quote is not verbatim, is under three words, or names a missing page is refused", () => {
  const doc = source();

  const paraphrased = verifyContractRisks(
    JSON.stringify({
      risks: [
        {
          quote:
            "the contract can be ended by either side on thirty days notice",
          page: 1,
          why: "Short notice.",
        },
      ],
    }),
    doc,
    1,
  );
  assert.equal(paraphrased.ok, false);
  assert.ok(
    paraphrased.reasons.some((reason) =>
      reason.includes("not a verbatim quote"),
    ),
    paraphrased.reasons.join("; "),
  );

  const shortQuote = verifyContractRisks(
    JSON.stringify({
      risks: [{ quote: "thirty days", page: 1, why: "Short notice." }],
    }),
    doc,
    1,
  );
  assert.equal(shortQuote.ok, false);

  const badPage = verifyContractRisks(
    JSON.stringify({
      risks: [
        {
          quote: "Either party may end this contract",
          page: 7,
          why: "Wrong page.",
        },
      ],
    }),
    doc,
    1,
  );
  assert.equal(badPage.ok, false);
  assert.ok(badPage.reasons.some((reason) => reason.includes("page 7")));

  const zeroPage = verifyContractRisks(
    JSON.stringify({
      risks: [
        {
          quote: "Either party may end this contract",
          page: 0,
          why: "Zero page.",
        },
      ],
    }),
    doc,
    1,
  );
  assert.equal(zeroPage.ok, false);

  const noWhy = verifyContractRisks(
    JSON.stringify({
      risks: [{ quote: "Either party may end this contract", page: 1 }],
    }),
    doc,
    1,
  );
  assert.equal(noWhy.ok, false);
  assert.ok(noWhy.reasons.some((reason) => reason.includes("no why")));
});

test("a risk why that invents a number or a month is refused", () => {
  const doc = source();

  const inventedNumber = verifyContractRisks(
    JSON.stringify({
      risks: [
        {
          quote:
            "Either party may end this contract with thirty days written notice.",
          page: 1,
          why: "Notice of 90 days is too short here.",
        },
      ],
    }),
    doc,
    1,
  );
  assert.equal(inventedNumber.ok, false);
  assert.ok(
    inventedNumber.reasons.some((reason) => reason.includes("states 90")),
    inventedNumber.reasons.join("; "),
  );

  const inventedMonth = verifyContractRisks(
    JSON.stringify({
      risks: [
        {
          quote:
            "Either party may end this contract with thirty days written notice.",
          page: 1,
          why: "The deadline in June is risky.",
        },
      ],
    }),
    doc,
    1,
  );
  assert.equal(inventedMonth.ok, false);
  assert.ok(
    inventedMonth.reasons.some((reason) => reason.includes("names june")),
  );
});

test("a risk answer that is not a JSON object with a risks array is refused", () => {
  const doc = source();
  for (const answer of ["not json", JSON.stringify({ findings: [] }), "42"]) {
    const check = verifyContractRisks(answer, doc, 1);
    assert.equal(check.ok, false, answer);
  }
  const notArray = verifyContractRisks(
    JSON.stringify({ risks: { quote: "x", page: 1, why: "y" } }),
    doc,
    1,
  );
  assert.equal(notArray.ok, false);
});

test("an inconsistency report is accepted only with the exact disclaimer and a real kind", () => {
  const doc = source();
  const ok = verifyForgerySignals(SIGNALS_OK, doc, 1);
  assert.equal(ok.ok, true, JSON.stringify(ok));

  const wrongDisclaimer = verifyForgerySignals(
    JSON.stringify({
      ...JSON.parse(SIGNALS_OK),
      disclaimer: "looks fake to me",
    }),
    doc,
    1,
  );
  assert.equal(wrongDisclaimer.ok, false);
  assert.ok(
    wrongDisclaimer.reasons.some((reason) => reason.includes("disclaimer")),
    wrongDisclaimer.reasons.join("; "),
  );

  const badKind = verifyForgerySignals(
    JSON.stringify({
      ...JSON.parse(SIGNALS_OK),
      signals: [{ ...JSON.parse(SIGNALS_OK).signals[0], kind: "vibe" }],
    }),
    doc,
    1,
  );
  assert.equal(badKind.ok, false);
  assert.ok(badKind.reasons.some((reason) => reason.includes("kind")));

  const noSignals = verifyForgerySignals(
    JSON.stringify({ disclaimer: FORGERY_DISCLAIMER }),
    doc,
    1,
  );
  assert.equal(noSignals.ok, false);
});

test("a signal note worded as a forgery judgement is refused, in English and Arabic", () => {
  const doc = source();
  const base = JSON.parse(SIGNALS_OK).signals[0];

  for (const judged of [
    "This amount was forged by the contractor.",
    "The document is a forgery.",
    "المبلغ مزور ولا يمكن الاعتماد عليه.",
  ]) {
    const check = verifyForgerySignals(
      JSON.stringify({
        signals: [{ ...base, note: judged }],
        disclaimer: FORGERY_DISCLAIMER,
      }),
      doc,
      1,
    );
    assert.equal(check.ok, false, judged);
    assert.ok(
      check.reasons.some((reason) => reason.includes("forgery judgement")),
      check.reasons.join("; "),
    );
  }
});

test("a paraphrased signal quote or a page off the document is refused", () => {
  const doc = source();
  const base = JSON.parse(SIGNALS_OK).signals[0];

  const paraphrased = verifyForgerySignals(
    JSON.stringify({
      signals: [{ ...base, quote: "the instalments add up to the total" }],
      disclaimer: FORGERY_DISCLAIMER,
    }),
    doc,
    1,
  );
  assert.equal(paraphrased.ok, false);
  assert.ok(
    paraphrased.reasons.some((reason) => reason.includes("verbatim quote")),
    paraphrased.reasons.join("; "),
  );

  const badPage = verifyForgerySignals(
    JSON.stringify({
      signals: [{ ...base, page: 4 }],
      disclaimer: FORGERY_DISCLAIMER,
    }),
    doc,
    2,
  );
  assert.equal(badPage.ok, false);
  assert.ok(badPage.reasons.some((reason) => reason.includes("page 4")));
});

// --- end-to-end through the engine ----------------------------------------

test("contract-risks returns the parsed JSON report through the real run path", async () => {
  const spy = [];
  const bytes = await contractPdf();
  const before = Uint8Array.from(bytes);
  const result = await contractRisksDocument({
    bytes,
    generator: answers(RISKS_OK, spy),
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.text, RISKS_OK);
  assert.equal(result.pages, 1);
  assert.ok(spy[0].system.includes('"risks"'));
  assert.ok(spy[0].user.includes("1 April 2027"));
  assert.deepEqual(Uint8Array.from(bytes), before, "the input is not mutated");
});

test("forgery-signals returns the parsed JSON report with the exact disclaimer", async () => {
  const spy = [];
  const bytes = await contractPdf();
  const result = await forgerySignalsDocument({
    bytes,
    generator: answers(SIGNALS_OK, spy),
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.text, SIGNALS_OK);
  const parsed = JSON.parse(result.text);
  assert.equal(parsed.disclaimer, FORGERY_DISCLAIMER);
  assert.ok(spy[0].system.includes('"signals"'));
});

test("an unverified risk answer is refused with the why, not shipped", async () => {
  const bad = JSON.stringify({
    risks: [
      {
        quote: "the delivery deadline is risky for the client",
        page: 1,
        why: "The date is tight.",
      },
    ],
  });
  const result = await contractRisksDocument({
    bytes: await contractPdf(),
    generator: answers(bad),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "unverified_output");
  assert.ok(result.message.includes("not a verbatim quote"), result.message);
});

test("both new capabilities are routed by runTicket and fail honestly without a model", async () => {
  for (const capabilityId of ["contract-risks", "forgery-signals"]) {
    const run = await runTicket(
      {
        schemaVersion: 1,
        goal: capabilityId,
        steps: [
          {
            id: "s1",
            capabilityId,
            params: { files: [at(await contractPdf())] },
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

test("a risks screen of more than 20 pages is refused, not cut, with the right wording", async () => {
  const document = await makePdf(MAX_PAGES + 1);
  const result = await contractRisksDocument({
    bytes: document,
    generator: answers(RISKS_OK),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "too_many_pages");
  assert.ok(result.message.includes(`at most ${MAX_PAGES}`), result.message);
  assert.ok(result.message.includes("screening"), result.message);
});

test("a forgery scan of more than 20 pages is refused, not cut, with the right wording", async () => {
  const document = await makePdf(MAX_PAGES + 1);
  const result = await forgerySignalsDocument({
    bytes: document,
    generator: answers(SIGNALS_OK),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "too_many_pages");
  assert.ok(result.message.includes("scanning"), result.message);
});

test("a buffer written while screening is reported as input_mutated", async () => {
  const bytes = await contractPdf();
  const result = await contractRisksDocument({
    bytes,
    generator: async () => {
      bytes[0] = 0;
      return RISKS_OK;
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "input_mutated");
});
