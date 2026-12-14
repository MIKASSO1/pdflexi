// The edit-text-ai batch: the described-in-words twin of edit-text, as
// docs/edit-text-decision.md decided. It is Pro work, so the browser never reaches it
// while no Pro endpoint exists; the engine work is proven here, directly. The model
// turns one sentence into edits it must quote from the printed page, and an edit that
// quotes words the page does not print, or replaces a run with itself, is refused.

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
  MAX_EDITS,
  MAX_INSTRUCTIONS,
  MAX_REPLACEMENT_CHARS,
  aiEngine,
  editTextDocument,
  verifyEditPlan,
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

const PAGE_1 = [
  "Residential lease",
  "The tenant is Jordan Haddad.",
  "The rent is 2400 per month.",
  "The deposit equals one month of rent.",
];
const PAGE_2 = [
  "The lease ends on 28 February 2026.",
  "The landlord is Samir Khoury.",
];

const lease = () => makePdf([PAGE_1]);
const leaseTwoPages = () => makePdf([PAGE_1, PAGE_2]);

const answers = (text, spy) => async (request) => {
  spy?.push(request);
  return text;
};

const edit = (page, quote, replacement) => ({ page, quote, replacement });
const plan = (...items) => JSON.stringify({ edits: items });

const INSTRUCTIONS =
  "change the monthly rent to 2600 and the end date to 31 March 2026";
const GOOD_PLAN = plan(
  edit(1, "The rent is 2400 per month", "The rent is 2600 per month"),
  edit(
    2,
    "The lease ends on 28 February 2026",
    "The lease ends on 31 March 2026",
  ),
);

// --- the capability entry -----------------------------------------------------------------

test("edit-text-ai is paid work on the ai engine, with its own file and instruction rules", () => {
  const capability = menu.get("edit-text-ai");
  assert.equal(capability.engine, "ai", "runs on the ai engine");
  assert.equal(capability.tier, "pro", "is paid work");
  assert.equal(
    capability.output,
    "json",
    "delivers a verified plan, not a PDF",
  );
  assert.ok(aiEngine.supports(capability), "is implemented");
  assert.equal(capabilityMenu.get("edit-text-ai").tier, "pro", "is gated");
  const files = capability.params.files;
  assert.deepEqual([files.min, files.max, files.required], [1, 1, true]);
  const instructions = capability.params.instructions;
  assert.deepEqual(
    [instructions.min, instructions.max, instructions.required],
    [3, 500, true],
  );
});

test("the free edit-text tool is untouched: exact find-and-replace stays on the pdf engine", () => {
  const free = menu.get("edit-text");
  assert.equal(free.engine, "pdf");
  assert.equal(free.tier, "free");
  assert.equal(free.output, "pdf");
  assert.deepEqual(Object.keys(free.params).sort(), [
    "files",
    "find",
    "pages",
    "replace",
  ]);
});

test("the registry carries edit-text-ai as legacy id 42, paid, in all three languages", () => {
  const entry = registryJson.find(
    (capability) => capability.id === "edit-text-ai",
  );
  assert.ok(entry, "the entry exists");
  assert.equal(entry.legacyId, 42);
  assert.equal(entry.tier, "pro");
  for (const locale of ["en", "ar", "fr"]) {
    assert.ok(entry.name[locale]?.trim(), `name.${locale}`);
    assert.ok(entry.description[locale]?.trim(), `description.${locale}`);
    assert.ok(entry.prompt[locale]?.trim(), `prompt.${locale}`);
  }
});

test("the contract refuses a missing file, missing instructions and a too-short instruction", async () => {
  const bytes = await lease();
  const cases = [
    [{ instructions: INSTRUCTIONS }, "no file", null],
    [{ files: [] }, "no instructions", null],
    [{}, "a two-character instruction", "ab"],
  ];
  for (const [params, what, instructions] of cases) {
    const base =
      what === "no file" ? {} : { files: [{ name: "a.pdf", bytes }] };
    const issues = validateOrder(
      {
        capabilityId: "edit-text-ai",
        params: {
          ...base,
          ...params,
          ...(instructions === null ? {} : { instructions }),
        },
        provenance: `edit-text-ai with ${what}`,
      },
      menu,
    );
    assert.ok(issues.length > 0, `edit-text-ai with ${what} is refused`);
  }
});

test("the contract accepts a one-file order with a described instruction", async () => {
  const bytes = await lease();
  const issues = validateOrder(
    {
      capabilityId: "edit-text-ai",
      params: { files: [{ name: "a.pdf", bytes }], instructions: INSTRUCTIONS },
      provenance: "please change the rent in this lease",
    },
    menu,
  );
  assert.deepEqual(issues, [], JSON.stringify(issues));
});

// --- the run ---------------------------------------------------------------------------------

test("an instruction becomes edits that quote their page and change something", async () => {
  const spy = [];
  const result = await editTextDocument({
    bytes: await leaseTwoPages(),
    instructions: INSTRUCTIONS,
    generator: answers(GOOD_PLAN, spy),
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(spy.length, 1, "one model call");
  assert.ok(
    spy[0].system.includes(INSTRUCTIONS),
    "the person's sentence was carried",
  );
  assert.ok(spy[0].user.includes("Page 1:"), "the pages were labelled");
  assert.ok(spy[0].user.includes("Jordan Haddad"), "the text was carried");
  const parsed = JSON.parse(result.text);
  assert.equal(parsed.edits.length, 2);
  assert.equal(parsed.edits[0].replacement, "The rent is 2600 per month");
});

test("an edit that quotes words its page does not print is refused", async () => {
  const result = await editTextDocument({
    bytes: await lease(),
    instructions: INSTRUCTIONS,
    generator: answers(
      plan(edit(1, "The rent is 3000 per month", "The rent is 2600 per month")),
    ),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "unverified_output");
  assert.ok(result.message.includes("does not print"), result.message);
});

test("an edit that replaces a run with itself is refused", async () => {
  const result = await editTextDocument({
    bytes: await lease(),
    instructions: INSTRUCTIONS,
    generator: answers(
      plan(edit(1, "The rent is 2400 per month", "the rent is 2400 per month")),
    ),
  });
  assert.equal(result.ok, false);
  assert.ok(result.message.includes("changes nothing"), result.message);
});

test("a plan that makes no edit is refused", async () => {
  const result = await editTextDocument({
    bytes: await lease(),
    instructions: INSTRUCTIONS,
    generator: answers(plan()),
  });
  assert.equal(result.ok, false);
  assert.ok(result.message.includes("makes no edit"), result.message);
});

test("an answer that is not an edit plan is refused", () => {
  for (const answer of [
    "",
    "not json",
    "[]",
    JSON.stringify({}),
    JSON.stringify({ edits: "x" }),
  ]) {
    const check = verifyEditPlan(answer, [PAGE_1.join(" ")]);
    assert.equal(check.ok, false, answer);
  }
});

test("an edit with fields other than page, quote and replacement is refused", () => {
  const check = verifyEditPlan(
    JSON.stringify({
      edits: [
        {
          page: 1,
          quote: "The rent is 2400 per month",
          replacement: "The rent is 2600 per month",
          note: "extra",
        },
      ],
    }),
    [PAGE_1.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("other than page")),
    check.reasons.join("; "),
  );
});

test("a page outside the document is refused", () => {
  const check = verifyEditPlan(
    plan(edit(3, "The rent is 2400 per month", "The rent is 2600 per month")),
    [PAGE_1.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("the document has 1 page")),
    check.reasons.join("; "),
  );
});

test("the same run edited twice on one page is refused", () => {
  const check = verifyEditPlan(
    plan(
      edit(1, "The rent is 2400 per month", "The rent is 2600 per month"),
      edit(1, "The rent is 2400 per month", "The rent is 2700 per month"),
    ),
    [PAGE_1.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("twice")),
    check.reasons.join("; "),
  );
});

test("a replacement longer than the rule allows is refused", () => {
  const check = verifyEditPlan(
    plan(
      edit(
        1,
        "The rent is 2400 per month",
        "x".repeat(MAX_REPLACEMENT_CHARS + 1),
      ),
    ),
    [PAGE_1.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("at most")),
    check.reasons.join("; "),
  );
});

test("an edit with no replacement is refused", () => {
  const check = verifyEditPlan(
    plan(edit(1, "The rent is 2400 per month", "  ")),
    [PAGE_1.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("no replacement")),
    check.reasons.join("; "),
  );
});

test("a plan over the edit budget is refused", () => {
  const check = verifyEditPlan(
    plan(
      ...Array.from({ length: MAX_EDITS + 1 }, () =>
        edit(1, "The rent is 2400 per month", "The rent is 2600 per month"),
      ),
    ),
    [PAGE_1.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("at most")),
    check.reasons.join("; "),
  );
});

test("an instruction outside its length is refused before any page is read", async () => {
  const bytes = await lease();
  for (const instructions of ["", "ab", "x".repeat(MAX_INSTRUCTIONS + 1)]) {
    const result = await editTextDocument({
      bytes,
      instructions,
      generator: answers(GOOD_PLAN),
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, "invalid_param");
  }
});

test("the model that stopped before answering is refused rather than retried blind", async () => {
  const result = await editTextDocument({
    bytes: await lease(),
    instructions: INSTRUCTIONS,
    generator: async () => {
      throw new Error("out of memory");
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "model_not_available");
  assert.ok(result.message.includes("out of memory"), result.message);
});

test("the document is read from a copy, so an edit leaves the caller's bytes untouched", async () => {
  const bytes = await leaseTwoPages();
  const before = new Uint8Array(bytes);
  const result = await editTextDocument({
    bytes,
    instructions: INSTRUCTIONS,
    generator: answers(GOOD_PLAN),
  });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(bytes, before);
  assert.equal((await readPdfText(bytes)).ok, true);
});

test("the engine refuses an instruction that is not text at the dispatch boundary", async () => {
  const capability = menu.get("edit-text-ai");
  const result = await aiEngine.execute({
    capability,
    order: {
      capabilityId: "edit-text-ai",
      params: {
        files: [{ name: "a.pdf", bytes: await lease() }],
        instructions: 7,
      },
      provenance: "dispatch test",
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "invalid_param");
  assert.deepEqual(result.outputs, []);
});

// --- the Pro gate ------------------------------------------------------------------------------

test.afterEach(() => {
  resetRouteContext();
});

test("edit-text-ai is refused as unavailable while no Pro endpoint exists", async () => {
  resetRouteContext();
  setRouteContext({ plan: "pro", mode: "server", device: "unknown" });
  const outcome = await runCapability(
    "edit-text-ai",
    {
      files: [{ name: "a.pdf", bytes: await lease() }],
      instructions: INSTRUCTIONS,
    },
    "edit-text-ai gate",
  );
  assert.equal(outcome.status, "unavailable");
  assert.equal(outcome.message, PRO_UNAVAILABLE_MESSAGE);
  assert.deepEqual(outcome.outputs, []);
});

test("no browser resolver hands edit-text-ai to Mini", () => {
  assert.equal(
    localResolveEngine(capabilityMenu.get("edit-text-ai")),
    undefined,
  );
});

test("the Pro metadata for edit-text-ai carries no text", () => {
  const metadata = proRunMetadata("edit-text-ai", 2, 1700000000000);
  assert.deepEqual(Object.keys(metadata).sort(), [
    "capabilityId",
    "pageCount",
    "startedAt",
  ]);
  const serialized = JSON.stringify(metadata);
  assert.equal(serialized.includes("Jordan"), false, serialized);
  assert.equal(serialized.includes("rent"), false, serialized);
});
