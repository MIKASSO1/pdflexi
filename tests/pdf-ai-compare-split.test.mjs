// Batch 6: compare-contracts and smart-split-content. Both are Pro capabilities, so
// the browser never reaches them while no Pro endpoint exists; the engine work is
// proven here, directly, against a fake generator the way batch 5 proved its two.
// The model never decides anything that is not checked against the printed pages:
// every difference quotes the document it names, every part quotes the page it
// starts on, and the plan must cover the document or it is refused whole.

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
  capabilityMenu,
  localResolveEngine,
  runCapability,
} from "../src/core/engines/setup.ts";
import {
  PRO_UNAVAILABLE_MESSAGE,
  proRunMetadata,
} from "../src/core/engines/proEngine.ts";
import {
  resetRouteContext,
  setRouteContext,
} from "../src/core/router/routeContext.ts";
import {
  MAX_COMPARE_DIFFERENCES,
  MAX_SPLIT_PARTS,
  MIN_SPLIT_PARTS,
  aiEngine,
  compareContractsDocument,
  smartSplitDocument,
  verifyCompareDifferences,
  verifySplitPlan,
} from "../src/core/engines/aiEngine.ts";

const { menu } = buildMenu(registryJson);
if (!listEngines().includes(aiEngine.id)) registerEngine(aiEngine);

const makePdf = async (pages) => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = doc.addPage();
    let y = 760;
    for (const text of lines) {
      page.drawText(text, { x: 40, y, size: 11, font });
      y -= 16;
    }
  }
  return new Uint8Array(await doc.save());
};

const LEASE = [
  "Residential lease",
  "The tenant is Jordan Haddad.",
  "The rent is 2400 per month.",
  "The deposit equals one month of rent.",
  "The lease ends on 28 February 2026.",
  "The landlord is Samir Khoury.",
];
const APPENDIX = ["Appendix", "The rent review is annual."];
const SECOND_LEASE = [
  "Residential lease",
  "The tenant is Rana Fares.",
  "The rent is 3100 per month.",
  "The deposit equals two months of rent.",
  "The lease ends on 31 March 2026.",
  "The landlord is Samir Khoury.",
];

const lease = () => makePdf([LEASE]);
const secondLease = () => makePdf([SECOND_LEASE]);
const leaseWithAppendix = () => makePdf([LEASE, APPENDIX]);

const answers = (text, spy) => async (request) => {
  spy?.push(request);
  return text;
};

const difference = (document, quote, topic) => ({ document, quote, topic });
const differences = (...items) => JSON.stringify({ differences: items });
const part = (title, from, to, quote) => ({ title, from, to, quote });
const plan = (...parts) => JSON.stringify({ parts });

const GOOD_COMPARE = differences(
  difference(1, "The tenant is Jordan Haddad", "the tenant is named in both"),
  difference(
    2,
    "The rent is 3100 per month",
    "the rent differs between the two",
  ),
);

const GOOD_PLAN = plan(
  part("The lease terms", 1, 1, "The rent is 2400 per month"),
  part("The appendix", 2, 2, "The rent review is annual"),
);

// --- the two capability entries ------------------------------------------------------

test("both capabilities run on the ai engine as paid work with their own file rule", () => {
  const cases = [
    ["compare-contracts", "json"],
    ["smart-split-content", "files"],
  ];
  for (const [id, output] of cases) {
    const capability = menu.get(id);
    assert.equal(capability.engine, "ai", `${id} runs on the ai engine`);
    assert.equal(capability.tier, "pro", `${id} is paid work`);
    assert.equal(capability.output, output, `${id} delivers ${output}`);
    assert.ok(aiEngine.supports(capability), `${id} is implemented`);
    assert.equal(
      capabilityMenu.get(id).tier,
      "pro",
      `${id} is gated as paid work`,
    );
  }
  const compare = menu.get("compare-contracts").params.files;
  assert.deepEqual([compare.min, compare.max, compare.required], [2, 5, true]);
  const split = menu.get("smart-split-content").params.files;
  assert.deepEqual([split.min, split.max, split.required], [1, 1, true]);
});

// --- the contract refuses wrong file counts before any engine runs --------------------

test("the contract refuses the file counts the capabilities do not accept", () => {
  const cases = [
    ["compare-contracts", {}, "no file at all"],
    [
      "compare-contracts",
      { files: [{ name: "a.pdf", bytes: new Uint8Array(8) }] },
      "one file",
    ],
    [
      "compare-contracts",
      {
        files: Array.from({ length: 6 }, (_, index) => ({
          name: `${index}.pdf`,
          bytes: new Uint8Array(8),
        })),
      },
      "six files",
    ],
    ["smart-split-content", {}, "no file at all"],
    [
      "smart-split-content",
      {
        files: [
          { name: "a.pdf", bytes: new Uint8Array(8) },
          { name: "b.pdf", bytes: new Uint8Array(8) },
        ],
      },
      "two files",
    ],
  ];
  for (const [id, params, what] of cases) {
    const issues = validateOrder(
      { capabilityId: id, params, provenance: `${id} with ${what}` },
      menu,
    );
    assert.ok(
      issues.some((issue) => issue.param === "files"),
      `${id} with ${what} is refused: ${JSON.stringify(issues)}`,
    );
  }
});

test("the contract accepts the file counts the capabilities declare", async () => {
  const bytes = await lease();
  for (const [id, params] of [
    [
      "compare-contracts",
      {
        files: [
          { name: "a.pdf", bytes },
          { name: "b.pdf", bytes },
        ],
      },
    ],
    [
      "compare-contracts",
      {
        files: Array.from({ length: 5 }, (_, index) => ({
          name: `${index}.pdf`,
          bytes,
        })),
      },
    ],
    ["smart-split-content", { files: [{ name: "a.pdf", bytes }] }],
  ]) {
    const issues = validateOrder(
      { capabilityId: id, params, provenance: `${id} happy path` },
      menu,
    );
    assert.deepEqual(issues, [], `${id}: ${JSON.stringify(issues)}`);
  }
});

// --- comparing contracts ---------------------------------------------------------------

test("a comparison of two leases is verified against each document it names", async () => {
  const spy = [];
  const result = await compareContractsDocument({
    files: [
      { name: "lease-a.pdf", bytes: await lease() },
      { name: "lease-b.pdf", bytes: await secondLease() },
    ],
    generator: answers(GOOD_COMPARE, spy),
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(spy.length, 1, "one model call for the whole comparison");
  assert.ok(spy[0].system.includes("JSON object"), spy[0].system);
  assert.ok(
    spy[0].user.includes("Document 1 — lease-a.pdf"),
    spy[0].user.slice(0, 200),
  );
  assert.ok(
    spy[0].user.includes("Document 2 — lease-b.pdf"),
    spy[0].user.slice(0, 200),
  );
  assert.ok(
    spy[0].user.includes("Jordan Haddad"),
    "the first document was carried",
  );
  assert.ok(
    spy[0].user.includes("Rana Fares"),
    "the second document was carried",
  );
  const report = JSON.parse(result.text);
  assert.equal(report.differences.length, 2);
});

test("a difference that quotes a document which does not print the words is refused", async () => {
  const wrongDocument = differences(
    difference(2, "The tenant is Jordan Haddad", "the tenant line differs"),
  );
  const result = await compareContractsDocument({
    files: [
      { name: "a.pdf", bytes: await lease() },
      { name: "b.pdf", bytes: await secondLease() },
    ],
    generator: answers(wrongDocument),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "unverified_output");
  assert.ok(result.message.includes("does not print"), result.message);
});

test("a difference that names a document outside the run is refused", async () => {
  const result = await compareContractsDocument({
    files: [
      { name: "a.pdf", bytes: await lease() },
      { name: "b.pdf", bytes: await secondLease() },
    ],
    generator: answers(
      differences(difference(3, "The rent", "a third document")),
    ),
  });
  assert.equal(result.ok, false);
  assert.ok(result.message.includes("the run compared 2"), result.message);
});

test("a comparison that names no difference at all is refused", async () => {
  const result = await compareContractsDocument({
    files: [
      { name: "a.pdf", bytes: await lease() },
      { name: "b.pdf", bytes: await secondLease() },
    ],
    generator: answers(differences()),
  });
  assert.equal(result.ok, false);
  assert.ok(result.message.includes("no difference"), result.message);
});

test("an answer that is not a differences report is refused", () => {
  for (const answer of [
    "",
    "not json",
    "[]",
    JSON.stringify({}),
    plan(part("x", 1, 1, "y")),
  ]) {
    const check = verifyCompareDifferences(answer, [
      LEASE.join(" "),
      SECOND_LEASE.join(" "),
    ]);
    assert.equal(check.ok, false, answer);
  }
});

test("a difference with fields other than document, quote and topic is refused", () => {
  const check = verifyCompareDifferences(
    JSON.stringify({
      differences: [
        {
          document: 1,
          quote: "The rent is 2400 per month",
          topic: "rent",
          why: "extra",
        },
      ],
    }),
    [LEASE.join(" "), SECOND_LEASE.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("other than document")),
    check.reasons.join("; "),
  );
});

test("a comparison over the difference budget is refused by the verifier", () => {
  const many = differences(
    ...Array.from({ length: MAX_COMPARE_DIFFERENCES + 1 }, (_, index) =>
      difference(1, "The rent is 2400 per month", `topic ${index}`),
    ),
  );
  const check = verifyCompareDifferences(many, [
    LEASE.join(" "),
    SECOND_LEASE.join(" "),
  ]);
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("at most")),
    check.reasons.join("; "),
  );
});

test("the files are read from copies, so a comparison leaves every caller's bytes untouched", async () => {
  const bytesA = await lease();
  const bytesB = await secondLease();
  const beforeA = new Uint8Array(bytesA);
  const beforeB = new Uint8Array(bytesB);
  const result = await compareContractsDocument({
    files: [
      { name: "a.pdf", bytes: bytesA },
      { name: "b.pdf", bytes: bytesB },
    ],
    generator: answers(GOOD_COMPARE),
  });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(bytesA, beforeA, "the first file is unchanged");
  assert.deepEqual(bytesB, beforeB, "the second file is unchanged");
  assert.equal(
    (await readPdfText(bytesA)).ok,
    true,
    "the first file still opens",
  );
  assert.equal(
    (await readPdfText(bytesB)).ok,
    true,
    "the second file still opens",
  );
});

// --- splitting by content ---------------------------------------------------------------

test("a split plan that covers the document page by page is verified", async () => {
  const spy = [];
  const bytes = await leaseWithAppendix();
  const result = await smartSplitDocument({
    bytes,
    generator: answers(GOOD_PLAN, spy),
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(spy.length, 1, "one model call");
  assert.ok(spy[0].system.includes("2 to"), spy[0].system);
  const parsed = JSON.parse(result.text);
  assert.equal(parsed.parts.length, 2);
});

test("a part that quotes words its first page does not print is refused", async () => {
  const wrongPage = plan(
    part("The lease terms", 1, 1, "The rent review is annual"),
    part("The appendix", 2, 2, "The rent is 2400 per month"),
  );
  const result = await smartSplitDocument({
    bytes: await leaseWithAppendix(),
    generator: answers(wrongPage),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "unverified_output");
  assert.ok(result.message.includes("does not print"), result.message);
});

test("a plan that skips a page or overlaps is refused", () => {
  const source = `${LEASE.join(" ")} ${APPENDIX.join(" ")}`;
  const skipped = verifySplitPlan(
    plan(
      part("The lease terms", 1, 1, "The rent is 2400 per month"),
      part("The appendix", 3, 3, "The rent review is annual"),
    ),
    source,
    3,
    [LEASE.join(" "), ["Middle page"].join(" "), APPENDIX.join(" ")],
  );
  assert.equal(skipped.ok, false);
  assert.ok(
    skipped.reasons.some((reason) => reason.includes("skips page")),
    skipped.reasons.join("; "),
  );
  const overlapped = verifySplitPlan(
    plan(
      part("The lease terms", 1, 2, "The rent is 2400 per month"),
      part("The appendix", 2, 3, "The rent review is annual"),
    ),
    source,
    3,
    [LEASE.join(" "), "Middle page", APPENDIX.join(" ")],
  );
  assert.equal(overlapped.ok, false);
  assert.ok(
    overlapped.reasons.some((reason) => reason.includes("already covers")),
    overlapped.reasons.join("; "),
  );
  const short = verifySplitPlan(
    plan(
      part("The lease terms", 1, 1, "The rent is 2400 per month"),
      part("The appendix", 2, 2, "The rent review is annual"),
    ),
    source,
    3,
    [LEASE.join(" "), "Middle page", APPENDIX.join(" ")],
  );
  assert.equal(short.ok, false);
  assert.ok(
    short.reasons.some((reason) => reason.includes("stops on page")),
    short.reasons.join("; "),
  );
});

test("a single part is refused, because one part is not a split", () => {
  const check = verifySplitPlan(
    plan(part("The whole lease", 1, 2, "The rent is 2400 per month")),
    LEASE.join(" "),
    2,
    [LEASE.join(" "), APPENDIX.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) =>
      reason.includes(`at least ${MIN_SPLIT_PARTS}`),
    ),
    check.reasons.join("; "),
  );
});

test("an answer that is not a split plan is refused", () => {
  for (const answer of [
    "",
    "not json",
    "[]",
    JSON.stringify({}),
    differences(difference(1, "a", "b")),
  ]) {
    const check = verifySplitPlan(answer, LEASE.join(" "), 1, [
      LEASE.join(" "),
    ]);
    assert.equal(check.ok, false, answer);
  }
});

test("a part with fields other than title, from, to and quote is refused", () => {
  const check = verifySplitPlan(
    JSON.stringify({
      parts: [
        {
          title: "Terms",
          from: 1,
          to: 1,
          quote: "The rent is 2400 per month",
          note: "extra",
        },
      ],
    }),
    LEASE.join(" "),
    1,
    [LEASE.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("other than title")),
    check.reasons.join("; "),
  );
});

test("a page number that is not a whole page is refused without naming the quote", () => {
  const check = verifySplitPlan(
    plan(
      part("Half a page", 1, 1.5, "The rent is 2400 per month"),
      part("The rest", 2, 2, "The rent review is annual"),
    ),
    `${LEASE.join(" ")} ${APPENDIX.join(" ")}`,
    2,
    [LEASE.join(" "), APPENDIX.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("not a whole page")),
    check.reasons.join("; "),
  );
});

test("a plan over the part budget is refused by the verifier", () => {
  const many = plan(
    ...Array.from({ length: MAX_SPLIT_PARTS + 1 }, (_, index) =>
      part(`Part ${index}`, index + 1, index + 1, "The rent is 2400 per month"),
    ),
  );
  const check = verifySplitPlan(
    many,
    LEASE.join(" "),
    MAX_SPLIT_PARTS + 1,
    Array.from({ length: MAX_SPLIT_PARTS + 1 }, () => LEASE.join(" ")),
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("at most")),
    check.reasons.join("; "),
  );
});

test("the bytes are read from a copy, so a split leaves the caller's bytes untouched", async () => {
  const bytes = await leaseWithAppendix();
  const before = new Uint8Array(bytes);
  const result = await smartSplitDocument({
    bytes,
    generator: answers(GOOD_PLAN),
  });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(bytes, before, "the caller's bytes are unchanged");
  assert.equal(
    (await readPdfText(bytes)).ok,
    true,
    "the file still opens after the run",
  );
});

// --- the Pro gate ---------------------------------------------------------------------

test.afterEach(() => {
  resetRouteContext();
});

test("both capabilities are refused as unavailable while no Pro endpoint exists", async () => {
  resetRouteContext();
  setRouteContext({ plan: "pro", mode: "server", device: "unknown" });
  const bytes = await lease();
  for (const [id, params] of [
    [
      "compare-contracts",
      {
        files: [
          { name: "a.pdf", bytes },
          { name: "b.pdf", bytes },
        ],
      },
    ],
    ["smart-split-content", { files: [{ name: "a.pdf", bytes }] }],
  ]) {
    const outcome = await runCapability(id, params, "batch 6 gate");
    assert.equal(
      outcome.status,
      "unavailable",
      `${id} is paid work with no pool`,
    );
    assert.equal(outcome.message, PRO_UNAVAILABLE_MESSAGE);
    assert.deepEqual(outcome.outputs, [], `${id} delivers nothing`);
  }
});

test("no browser resolver hands either capability to Mini", () => {
  for (const id of ["compare-contracts", "smart-split-content"]) {
    assert.equal(localResolveEngine(capabilityMenu.get(id)), undefined, id);
  }
});

test("the Pro metadata for either capability carries no document text", () => {
  for (const id of ["compare-contracts", "smart-split-content"]) {
    const metadata = proRunMetadata(id, 3, 1700000000000);
    assert.deepEqual(Object.keys(metadata).sort(), [
      "capabilityId",
      "pageCount",
      "startedAt",
    ]);
    const serialized = JSON.stringify(metadata);
    assert.equal(serialized.includes("Jordan"), false, serialized);
    assert.equal(serialized.includes("rent"), false, serialized);
  }
});
