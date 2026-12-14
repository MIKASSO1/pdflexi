// Batch 7: fill-form and translate-layout. Both are Pro capabilities, so the browser
// never reaches them while no Pro endpoint exists; the engine work is proven here,
// directly. The model never writes a value: it places the person's own values on the
// printed field labels, and it translates runs it must quote from the page they name.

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
  MAX_FORM_FIELDS,
  MAX_TRANSLATION_BLOCKS,
  aiEngine,
  fillFormDocument,
  readFieldValues,
  translateLayoutDocument,
  verifyFormPlan,
  verifyTranslationPlan,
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

const FORM = [
  "Application form",
  "Full name:",
  "Email address:",
  "Date of birth:",
  "Signature:",
];
const FORM_PAGE_2 = ["Emergency contact:", "Phone number:"];
const LEASE_PAGE_1 = [
  "Residential lease",
  "The rent is 2400 per month.",
  "The tenant is Jordan Haddad.",
];
const LEASE_PAGE_2 = [
  "The lease ends on 28 February 2026.",
  "The deposit is refundable.",
];

const form = () => makePdf([FORM]);
const formTwoPages = () => makePdf([FORM, FORM_PAGE_2]);
const lease = () => makePdf([LEASE_PAGE_1]);
const leaseTwoPages = () => makePdf([LEASE_PAGE_1, LEASE_PAGE_2]);

const answers = (text, spy) => async (request) => {
  spy?.push(request);
  return text;
};

const placement = (name, page, label) => ({ name, page, label });
const formPlan = (...items) => JSON.stringify({ fields: items });
const block = (page, quote, translation) => ({ page, quote, translation });
const translation = (...items) => JSON.stringify({ blocks: items });

const FIELDS = {
  "Full name": "Jordan Haddad",
  "Email address": "jordan@example.com",
};
const GOOD_FORM = formPlan(
  placement("Full name", 1, "Full name:"),
  placement("Email address", 1, "Email address:"),
);
const GOOD_TRANSLATION = translation(
  block(1, "The rent is 2400 per month", "الإيجار 2400 في الشهر"),
  block(
    2,
    "The lease ends on 28 February 2026",
    "ينتهي الإيجار في 28 فبراير 2026",
  ),
  block(2, "The deposit is refundable", "الوديعة قابلة للاسترداد"),
);

// --- the two capability entries ------------------------------------------------------

test("both capabilities are paid work with one file and their own required parameter", () => {
  const cases = [
    ["fill-form", "json", "fields"],
    ["translate-layout", "json", "targetLanguage"],
  ];
  for (const [id, output, param] of cases) {
    const capability = menu.get(id);
    assert.equal(capability.engine, "ai", `${id} runs on the ai engine`);
    assert.equal(capability.tier, "pro", `${id} is paid work`);
    assert.equal(capability.output, output, `${id} delivers ${output}`);
    assert.ok(aiEngine.supports(capability), `${id} is implemented`);
    assert.equal(capabilityMenu.get(id).tier, "pro", `${id} is gated`);
    const files = capability.params.files;
    assert.deepEqual(
      [files.min, files.max, files.required],
      [1, 1, true],
      `${id} takes one file`,
    );
    assert.ok(capability.params[param], `${id} requires ${param}`);
  }
});

test("the contract refuses a missing file, a missing parameter and a bad language tag", async () => {
  const bytes = await form();
  const cases = [
    ["fill-form", [{ name: "a.pdf", bytes }], "no fields"],
    ["fill-form", [], "no file"],
    ["translate-layout", [{ name: "a.pdf", bytes }], "no language"],
    ["translate-layout", [], "no file"],
    [
      "translate-layout",
      [{ name: "a.pdf", bytes }],
      "a bad language tag",
      { targetLanguage: "English" },
    ],
  ];
  for (const [id, files, what, extra = {}] of cases) {
    const issues = validateOrder(
      {
        capabilityId: id,
        params: { ...extra, ...(files.length ? { files } : {}) },
        provenance: `${id} with ${what}`,
      },
      menu,
    );
    assert.ok(issues.length > 0, `${id} with ${what} is refused`);
  }
});

test("the contract accepts the happy-path orders for both", async () => {
  const bytes = await form();
  for (const [id, params] of [
    ["fill-form", { files: [{ name: "a.pdf", bytes }], fields: FIELDS }],
    [
      "translate-layout",
      { files: [{ name: "a.pdf", bytes }], targetLanguage: "ar" },
    ],
  ]) {
    const issues = validateOrder(
      { capabilityId: id, params, provenance: "happy path" },
      menu,
    );
    assert.deepEqual(issues, [], `${id}: ${JSON.stringify(issues)}`);
  }
});

test("targetLanguage is accepted as a language tag and refused otherwise", async () => {
  const bytes = await form();
  for (const tag of ["ar", "en-GB", "fr"]) {
    const issues = validateOrder(
      {
        capabilityId: "translate-layout",
        params: { files: [{ name: "a.pdf", bytes }], targetLanguage: tag },
        provenance: "please translate this form into Arabic for the tenant",
      },
      menu,
    );
    assert.deepEqual(issues, [], tag);
  }
});

// --- filling a form ---------------------------------------------------------------------

test("the model that stopped before answering is refused rather than retried blind", async () => {
  const bytes = await form();
  const result = await translateLayoutDocument({
    bytes,
    targetLanguage: "ar",
    generator: async () => {
      throw new Error("out of memory");
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "model_not_available");
  assert.ok(result.message.includes("out of memory"), result.message);
});

test("fields are read as names and text values, with limits of their own", () => {
  const ok = readFieldValues({ "Full name": "Jordan Haddad", Age: 34 });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.fields, [
    { name: "Full name", value: "Jordan Haddad" },
    { name: "Age", value: "34" },
  ]);
  assert.equal(readFieldValues(undefined).ok, false);
  assert.equal(readFieldValues([]).ok, false);
  assert.equal(readFieldValues({}).ok, false);
  assert.equal(readFieldValues({ " ": "x" }).ok, false);
  assert.equal(readFieldValues({ name: { nested: true } }).ok, false);
  assert.equal(readFieldValues({ age: "x".repeat(201) }).ok, false);
  const tooMany = Object.fromEntries(
    Array.from({ length: MAX_FORM_FIELDS + 1 }, (_, index) => [
      `field ${index}`,
      "value",
    ]),
  );
  const many = readFieldValues(tooMany);
  assert.equal(many.ok, false);
  assert.ok(many.message.includes("entries"), many.message);
});

test("a filled form carries the person's own values on verified printed labels", async () => {
  const spy = [];
  const result = await fillFormDocument({
    bytes: await form(),
    fields: [
      { name: "Full name", value: "Jordan Haddad" },
      { name: "Email address", value: "jordan@example.com" },
    ],
    generator: answers(GOOD_FORM, spy),
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(spy.length, 1, "one model call");
  assert.ok(spy[0].user.includes("Full name:"), "the labels were carried");
  assert.ok(spy[0].system.includes("label"), spy[0].system.slice(0, 120));
  const report = JSON.parse(result.text);
  assert.deepEqual(report.fields, [
    { name: "Full name", value: "Jordan Haddad", page: 1, label: "Full name:" },
    {
      name: "Email address",
      value: "jordan@example.com",
      page: 1,
      label: "Email address:",
    },
  ]);
});

test("a field the plan could not place is refused, not filled blind", async () => {
  const result = await fillFormDocument({
    bytes: await form(),
    fields: [
      { name: "Full name", value: "Jordan Haddad" },
      { name: "Email address", value: "jordan@example.com" },
    ],
    generator: answers(formPlan(placement("Full name", 1, "Full name:"))),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "unverified_output");
  assert.ok(result.message.includes("Email address"), result.message);
});

test("a label the named page does not print is refused", async () => {
  const result = await fillFormDocument({
    bytes: await form(),
    fields: [{ name: "Full name", value: "Jordan Haddad" }],
    generator: answers(formPlan(placement("Full name", 1, "Passport number:"))),
  });
  assert.equal(result.ok, false);
  assert.ok(result.message.includes("does not print"), result.message);
});

test("a field the person did not name is refused", async () => {
  const result = await fillFormDocument({
    bytes: await form(),
    fields: [{ name: "Full name", value: "Jordan Haddad" }],
    generator: answers(
      formPlan(
        placement("Full name", 1, "Full name:"),
        placement("Salary", 1, "Signature:"),
      ),
    ),
  });
  assert.equal(result.ok, false);
  assert.ok(
    result.message.includes("was not a requested field"),
    result.message,
  );
});

test("the same field placed twice is refused", () => {
  const check = verifyFormPlan(
    formPlan(
      placement("Full name", 1, "Full name:"),
      placement("Full name", 1, "Signature:"),
    ),
    ["Full name"],
    [FORM.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("placed 2 times")),
    check.reasons.join("; "),
  );
});

test("an answer that is not a form plan is refused", () => {
  for (const answer of [
    "",
    "not json",
    "[]",
    JSON.stringify({}),
    GOOD_TRANSLATION,
  ]) {
    const check = verifyFormPlan(answer, ["Full name"], [FORM.join(" ")]);
    assert.equal(check.ok, false, answer);
  }
});

test("a placement with fields other than name, page and label is refused", () => {
  const check = verifyFormPlan(
    JSON.stringify({
      fields: [{ name: "Full name", page: 1, label: "Full name:", value: "x" }],
    }),
    ["Full name"],
    [FORM.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("other than name")),
    check.reasons.join("; "),
  );
});

test("a page outside the form is refused", () => {
  const check = verifyFormPlan(
    formPlan(placement("Full name", 3, "Full name:")),
    ["Full name"],
    [FORM.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("the form has 1 page")),
    check.reasons.join("; "),
  );
});

test("the form is read from a copy, so a fill leaves the caller's bytes untouched", async () => {
  const bytes = await form();
  const before = new Uint8Array(bytes);
  const result = await fillFormDocument({
    bytes,
    fields: [{ name: "Full name", value: "Jordan Haddad" }],
    generator: answers(formPlan(placement("Full name", 1, "Full name:"))),
  });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(bytes, before);
  assert.equal((await readPdfText(bytes)).ok, true);
});

// --- translating with layout -------------------------------------------------------------

test("a translation that quotes each page and keeps every number is verified", async () => {
  const spy = [];
  const result = await translateLayoutDocument({
    bytes: await leaseTwoPages(),
    targetLanguage: "ar",
    generator: answers(GOOD_TRANSLATION, spy),
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(spy.length, 1, "one model call");
  assert.ok(spy[0].system.includes("ar"), spy[0].system.slice(0, 80));
  const plan = JSON.parse(result.text);
  assert.equal(plan.blocks.length, 3);
});

test("a page with text and no translated block is refused", async () => {
  const result = await translateLayoutDocument({
    bytes: await leaseTwoPages(),
    targetLanguage: "ar",
    generator: answers(
      translation(
        block(1, "The rent is 2400 per month", "الإيجار 2400 في الشهر"),
      ),
    ),
  });
  assert.equal(result.ok, false);
  assert.ok(result.message.includes("left untranslated"), result.message);
});

test("a block that quotes words its page does not print is refused", async () => {
  const result = await translateLayoutDocument({
    bytes: await lease(),
    targetLanguage: "ar",
    generator: answers(
      translation(
        block(1, "The rent is 3000 per month", "الإيجار 2400 في الشهر"),
      ),
    ),
  });
  assert.equal(result.ok, false);
  assert.ok(result.message.includes("does not print"), result.message);
});

test("a translation that changes a number is refused", () => {
  const check = verifyTranslationPlan(
    translation(
      block(1, "The rent is 2400 per month", "الإيجار 2500 في الشهر"),
    ),
    [LEASE_PAGE_1.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(check.reasons.length > 0, check.reasons.join("; "));
});

test("an answer that is not a translation plan is refused", () => {
  for (const answer of ["", "not json", "[]", JSON.stringify({}), GOOD_FORM]) {
    const check = verifyTranslationPlan(answer, [LEASE_PAGE_1.join(" ")]);
    assert.equal(check.ok, false, answer);
  }
});

test("a block with fields other than page, quote and translation is refused", () => {
  const check = verifyTranslationPlan(
    JSON.stringify({
      blocks: [
        {
          page: 1,
          quote: "The rent is 2400 per month",
          translation: "الإيجار 2400 في الشهر",
          note: "extra",
        },
      ],
    }),
    [LEASE_PAGE_1.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("other than page")),
    check.reasons.join("; "),
  );
});

test("a plan over the block budget is refused", () => {
  const page = LEASE_PAGE_1.join(" ");
  const check = verifyTranslationPlan(
    translation(
      ...Array.from({ length: MAX_TRANSLATION_BLOCKS + 1 }, () =>
        block(1, "The rent is 2400 per month", "الإيجار 2400 في الشهر"),
      ),
    ),
    [page],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("at most")),
    check.reasons.join("; "),
  );
});

test("a language tag that is not a tag is refused before any page is read", async () => {
  const bytes = await lease();
  for (const tag of ["", "English", "AR", "arabic-1"]) {
    const result = await translateLayoutDocument({
      bytes,
      targetLanguage: tag,
      generator: answers("{}"),
    });
    assert.equal(result.ok, false, tag);
    assert.equal(result.code, "invalid_param", tag);
  }
});

test("the document is read from a copy, so a translation leaves the caller's bytes untouched", async () => {
  const bytes = await leaseTwoPages();
  const before = new Uint8Array(bytes);
  const result = await translateLayoutDocument({
    bytes,
    targetLanguage: "ar",
    generator: answers(GOOD_TRANSLATION),
  });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(bytes, before);
});

// --- the engine dispatch -------------------------------------------------------------------

test("the engine reads the fields parameter before it runs the model", async () => {
  const capability = menu.get("fill-form");
  const result = await aiEngine.execute({
    capability,
    order: {
      capabilityId: "fill-form",
      params: {
        files: [{ name: "a.pdf", bytes: await form() }],
        fields: "not an object",
      },
      provenance: "dispatch test",
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "invalid_param");
  assert.deepEqual(result.outputs, []);
});

test("the engine refuses a bad language tag at the dispatch boundary", async () => {
  const capability = menu.get("translate-layout");
  const result = await aiEngine.execute({
    capability,
    order: {
      capabilityId: "translate-layout",
      params: {
        files: [{ name: "a.pdf", bytes: await lease() }],
        targetLanguage: 7,
      },
      provenance: "dispatch test",
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "invalid_param");
  assert.deepEqual(result.outputs, []);
});

// --- the Pro gate ---------------------------------------------------------------------------

test.afterEach(() => {
  resetRouteContext();
});

test("both capabilities are refused as unavailable while no Pro endpoint exists", async () => {
  resetRouteContext();
  setRouteContext({ plan: "pro", mode: "server", device: "unknown" });
  const bytes = await form();
  for (const [id, params] of [
    ["fill-form", { files: [{ name: "a.pdf", bytes }], fields: FIELDS }],
    [
      "translate-layout",
      { files: [{ name: "a.pdf", bytes }], targetLanguage: "ar" },
    ],
  ]) {
    const outcome = await runCapability(id, params, "batch 7 gate");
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
  for (const id of ["fill-form", "translate-layout"]) {
    assert.equal(localResolveEngine(capabilityMenu.get(id)), undefined, id);
  }
});

test("the Pro metadata for either capability carries no document text", () => {
  for (const id of ["fill-form", "translate-layout"]) {
    const metadata = proRunMetadata(id, 2, 1700000000000);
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
