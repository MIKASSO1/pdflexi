import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, StandardFonts } from "pdf-lib";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import {
  buildMenu,
  runTicket,
  validateTicket,
} from "../src/core/capabilities/contract.mjs";
import { listEngines, registerEngine } from "../src/core/engines/registry.ts";
import {
  FORGERY_DISCLAIMER,
  MAX_PAGES,
  aiEngine,
  contractRisksDocument,
  forgerySignalsDocument,
  simplifyDocument,
  tailorCvDocument,
  verifyContractRisks,
  verifyForgerySignals,
  verifySimplified,
  verifyTailored,
} from "../src/core/engines/aiEngine.ts";

const { menu } = buildMenu(registryJson);
if (!listEngines().includes(aiEngine.id)) registerEngine(aiEngine);

const LEASE = [
  "The lease begins on 1 March 2027 and ends on 28 February 2030.",
  "The tenant pays 2400 per month, reviewed every twelve months.",
  "Either party may end the agreement with ninety days written notice.",
];

const CV = [
  "Waleed Haddad — Product Manager",
  "As a Product Manager I led the 2021 platform launch",
  "I grew adoption by 30 percent across the region",
  "I mentored five engineers in the payments team",
  "I hold a BSc in Computer Science from Cairo University",
];

const makePdf = async (pages, { size = 11, step = 16 } = {}) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = doc.addPage();
    let y = 780;
    for (const line of lines) {
      page.drawText(line, { x: 40, y, size, font });
      y -= step;
    }
  }
  return new Uint8Array(await doc.save());
};

const leasePdf = () => makePdf([LEASE]);
const cvPdf = () => makePdf([CV]);
const at = (bytes, name = "document.pdf") => ({ name, bytes });

const answers = (text, spy) => async (request) => {
  spy?.push(request);
  return text;
};

const words = (text) => (text.match(/[\p{L}\p{N}]+/gu) ?? []).length;
const averageOf = (sentences) =>
  Math.round(
    sentences.reduce((sum, sentence) => sum + words(sentence), 0) /
      sentences.length,
  );

// A simplification that keeps every fact, is shorter than the lease, and averages well
// under the kid cap: 3 sentences, no new number, no new month.
const SIMPLE = [
  "The lease starts on 1 March 2027 and finishes on 28 February 2030.",
  "Rent is 2400 a month and is checked each year.",
  "Either side can end the deal with ninety days notice.",
].join(" ");

const TAILORED = [
  "As a Product Manager I led the 2021 platform launch.",
  "I grew adoption by 30 percent across the region.",
  "I mentored five engineers in the payments team.",
].join(" ");

test("simplify-text and tailor-cv each require exactly one file, measured from the contract", () => {
  const simplify = menu.get("simplify-text");
  const tailor = menu.get("tailor-cv");
  for (const [id, capability] of [
    ["simplify-text", simplify],
    ["tailor-cv", tailor],
  ]) {
    assert.ok(capability, `${id} exists`);
    assert.equal(capability.engine, "ai", `${id} engine`);
    assert.equal(capability.output, "text", `${id} output`);
    assert.equal(capability.requiresAi, true, `${id} requiresAi`);
    assert.deepEqual(
      capability.params.files,
      { type: "files", min: 1, max: 1, required: true },
      `${id} files`,
    );
  }
  assert.deepEqual(simplify.params.level, {
    type: "enum",
    values: ["kid", "teen", "adult"],
  });
  assert.deepEqual(tailor.params.role, {
    type: "text",
    min: 3,
    max: 200,
    required: true,
  });

  for (const capabilityId of ["simplify-text", "tailor-cv"]) {
    const issues = validateTicket(
      {
        schemaVersion: 1,
        goal: "no file",
        steps: [
          {
            id: "s1",
            capabilityId,
            params: capabilityId === "tailor-cv" ? { role: "Analyst" } : {},
            provenance: "no file attached",
          },
        ],
      },
      menu,
    );
    assert.ok(
      issues.some((issue) => issue.param === "files"),
      `${capabilityId} without a file is rejected`,
    );
  }
});

test("the ai engine answers exactly the sixteen implemented operations, counted from the menu", () => {
  const aiCapabilities = [...menu.values()].filter(
    (capability) => capability.requiresAi === true,
  );
  const supported = aiCapabilities.filter((capability) =>
    aiEngine.supports(capability),
  );
  const unsupported = aiCapabilities.filter(
    (capability) => !aiEngine.supports(capability),
  );

  assert.equal(aiCapabilities.length, 16, "AI capabilities in the contract");
  assert.deepEqual(supported.map((capability) => capability.id).sort(), [
    "bank-statement-excel",
    "chat-pdf",
    "compare-contracts",
    "contract-risks",
    "edit-text-ai",
    "extract-tables-ai",
    "fill-form",
    "forgery-signals",
    "generate-quiz",
    "invoice-excel",
    "redact-ai",
    "simplify-text",
    "smart-split-content",
    "summarize-contract",
    "tailor-cv",
    "translate-layout",
  ]);
  assert.equal(
    unsupported.length,
    aiCapabilities.length - supported.length,
    "every other AI capability stays unsupported",
  );
  // The edit-text-ai batch answers the last AI capability the contract declares, so
  // every one of them now has an implementation behind the same run path.
  assert.equal(unsupported.length, 0);
});

test("a kid-level simplification of the lease is accepted and returned as one text output", async () => {
  const before = Uint8Array.from(await leasePdf());
  const snapshot = Uint8Array.from(before);
  const result = await simplifyDocument({
    bytes: before,
    level: "kid",
    generator: answers(SIMPLE),
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.text, SIMPLE);
  assert.equal(result.pages, 1);
  assert.ok(result.characters > 100 && result.characters < 300);
  assert.deepEqual(
    before,
    snapshot,
    "the caller's bytes come out of the run untouched (read from a copy)",
  );
});

test("an omitted level means the adult cap, and the prompt carries that level", async () => {
  const adultSpy = [];
  const kidSpy = [];
  const adult = await simplifyDocument({
    bytes: await leasePdf(),
    generator: answers(SIMPLE, adultSpy),
  });
  const kid = await simplifyDocument({
    bytes: await leasePdf(),
    level: "kid",
    generator: answers(SIMPLE, kidSpy),
  });
  assert.equal(adult.ok, true, JSON.stringify(adult));
  assert.equal(kid.ok, true, JSON.stringify(kid));
  assert.ok(adultSpy[0].system.includes("about 25 words"));
  assert.ok(kidSpy[0].system.includes("about 12 words"));
  assert.equal(
    adultSpy[0].user,
    kidSpy[0].user,
    "the level lives in the system prompt",
  );
});

test("a simplification with too few sentences is refused, with the count measured", () => {
  const twoSentences =
    "The lease starts on 1 March 2027. Rent is 2400 a month.";
  const check = verifySimplified(twoSentences, LEASE.join(" "), "adult");
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) =>
      reason.includes("has 2 sentences; 3 are required"),
    ),
    check.reasons.join("; "),
  );
});

test("a simplification longer than the document is refused, with both lengths measured", () => {
  const padded = [
    "The lease starts on 1 March 2027 and finishes on 28 February 2030 with many extra words that add nothing at all here today.",
    "Rent is 2400 a month and is checked each year with further words that were never needed in the first place.",
    "Either side can end the deal with ninety days notice and another line of words that only makes the answer longer.",
  ].join(" ");
  const source = LEASE.join(" ");
  const check = verifySimplified(padded, source, "adult");
  assert.equal(check.ok, false);
  const expected = `the answer is ${padded.length} characters; the document is ${source.length}`;
  assert.ok(
    check.reasons.some((reason) => reason.startsWith(expected)),
    check.reasons.join("; "),
  );
  assert.ok(padded.length > source.length);
});

test("the level cap is measured: the same answer fails kid and passes adult", () => {
  const sentences = [
    "The lease starts on 1 March 2027 and it finishes on 28 February 2030 now.",
    "The tenant pays 2400 per month and the rent is checked every twelve months here.",
    "Either party may end the agreement with ninety days written notice today.",
  ].join(" ");
  const average = averageOf(sentences.split(/(?<=\.)\s/).filter(Boolean));
  assert.ok(average > 12 && average <= 25, `measured average ${average}`);
  const source = `${LEASE.join(" ")} ${LEASE.join(" ")}`;
  assert.ok(
    sentences.length < source.length,
    "the answer is shorter than the source",
  );

  const kid = verifySimplified(sentences, source, "kid");
  const adult = verifySimplified(sentences, source, "adult");
  assert.equal(kid.ok, false);
  assert.ok(
    kid.reasons.some(
      (reason) =>
        reason.includes(`average sentence is ${average} words`) &&
        reason.includes("kid"),
    ),
    kid.reasons.join("; "),
  );
  assert.equal(adult.ok, true, JSON.stringify(adult.reasons ?? adult));
});

test("a simplification that invents a number, a month, or copies the document is refused", () => {
  const source = LEASE.join(" ");

  const year = verifySimplified(
    SIMPLE.replace("28 February 2030", "28 February 2031"),
    source,
    "adult",
  );
  assert.equal(year.ok, false);
  assert.ok(year.reasons.some((reason) => reason.includes("2031")));

  const month = verifySimplified(
    SIMPLE.replace("28 February 2030", "28 April 2030"),
    source,
    "adult",
  );
  assert.equal(month.ok, false);
  assert.ok(month.reasons.some((reason) => reason.includes("names april")));

  const copied = verifySimplified(source, source, "adult");
  assert.equal(copied.ok, false);
  assert.ok(
    copied.reasons.some((reason) => reason.includes("copies the document")),
  );
});

test("a simplification that writes a different script is refused", () => {
  const source = LEASE.join(" ");
  const check = verifySimplified(
    SIMPLE.replace(
      "Rent is 2400 a month and is checked each year.",
      "الإيجار هو 2400 شهريا ويتم مراجعته كل اثني عشر شهرا.",
    ),
    source,
    "adult",
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("different script")),
  );
});

test("a tailored CV naming the role and quoting the CV is accepted as one text output", async () => {
  const spy = [];
  const result = await tailorCvDocument({
    bytes: await cvPdf(),
    role: "Product Manager",
    generator: answers(TAILORED, spy),
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.text, TAILORED);
  assert.ok(spy[0].system.includes('"Product Manager"'));
  assert.ok(spy[0].user.includes("The role is: Product Manager."));
});

test("a tailored CV that never names the role, invents a claim, or adds a number is refused", () => {
  const source = CV.join(" ");

  const noRole = verifyTailored(
    TAILORED.replaceAll("Product Manager", "the team lead role"),
    source,
    "Product Manager",
  );
  assert.equal(noRole.ok, false);
  assert.ok(
    noRole.reasons.some((reason) =>
      reason.includes('never names the role "Product Manager"'),
    ),
    noRole.reasons.join("; "),
  );

  const invented = verifyTailored(
    `${TAILORED} I single-handedly doubled quarterly revenue for the enterprise division.`,
    source,
    "Product Manager",
  );
  assert.equal(invented.ok, false);
  assert.ok(
    invented.reasons.some((reason) => reason.includes("no three-word quote")),
  );

  const number = verifyTailored(
    TAILORED.replace("30 percent", "55 percent"),
    source,
    "Product Manager",
  );
  assert.equal(number.ok, false);
  assert.ok(number.reasons.some((reason) => reason.includes("states 55")));

  const month = verifyTailored(
    TAILORED.replace("platform launch.", "platform launch in April."),
    source,
    "Product Manager",
  );
  assert.equal(month.ok, false);
  assert.ok(month.reasons.some((reason) => reason.includes("names april")));
});

test("the engine refuses an invalid level and an invalid role before reading the file", async () => {
  const bytes = await leasePdf();
  const order = (capabilityId, params) => ({
    capabilityId,
    params: { files: [at(bytes)], ...params },
    provenance: "invalid params",
  });

  const badLevel = await aiEngine.execute({
    capability: menu.get("simplify-text"),
    order: order("simplify-text", { level: "child" }),
  });
  assert.equal(badLevel.ok, false);
  assert.equal(badLevel.error.code, "invalid_param");

  const badRole = await aiEngine.execute({
    capability: menu.get("tailor-cv"),
    order: order("tailor-cv", { role: "ab" }),
  });
  assert.equal(badRole.ok, false);
  assert.equal(badRole.error.code, "invalid_param");
});

test("both new capabilities are routed by runTicket and fail honestly without a model", async () => {
  for (const [capabilityId, params] of [
    ["simplify-text", { files: [at(await leasePdf())], level: "teen" }],
    ["tailor-cv", { files: [at(await cvPdf())], role: "Product Manager" }],
  ]) {
    const run = await runTicket(
      {
        schemaVersion: 1,
        goal: capabilityId,
        steps: [
          {
            id: "s1",
            capabilityId,
            params,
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

test("contract-risks and forgery-signals each require exactly one file, measured from the contract", () => {
  for (const id of ["contract-risks", "forgery-signals"]) {
    const capability = menu.get(id);
    assert.ok(capability, `${id} exists`);
    assert.equal(capability.engine, "ai", `${id} engine`);
    assert.equal(capability.output, "json", `${id} output`);
    assert.equal(capability.requiresAi, true, `${id} requiresAi`);
    assert.deepEqual(
      capability.params.files,
      { type: "files", min: 1, max: 1, required: true },
      `${id} files`,
    );
    assert.equal(
      Object.keys(capability.params).length,
      1,
      `${id} has no other params`,
    );

    const issues = validateTicket(
      {
        schemaVersion: 1,
        goal: "no file",
        steps: [
          {
            id: "s1",
            capabilityId: id,
            params: {},
            provenance: "no file attached",
          },
        ],
      },
      menu,
    );
    assert.ok(
      issues.some((issue) => issue.param === "files"),
      `${id} without a file is rejected`,
    );
  }
});

test("a buffer written while simplifying is reported as input_mutated", async () => {
  const bytes = await leasePdf();
  const result = await simplifyDocument({
    bytes,
    generator: async () => {
      bytes[0] = 0;
      return SIMPLE;
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "input_mutated");
});

test("a simplification of more than 20 pages is refused, not cut", async () => {
  const document = await makePdf(
    Array.from({ length: MAX_PAGES + 1 }, () => LEASE),
  );
  const result = await simplifyDocument({
    bytes: document,
    generator: answers(SIMPLE),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "too_many_pages");
  assert.ok(result.message.includes(`at most ${MAX_PAGES}`), result.message);
  assert.ok(result.message.includes("simplifying"), result.message);
});
