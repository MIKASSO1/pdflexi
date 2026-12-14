// Batch 5: chat-pdf and generate-quiz. Both are Pro capabilities, so the browser never
// reaches them while no Pro endpoint exists; the engine work is proven here, directly,
// against a real PDF, and the gate is proven separately below.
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
  DEFAULT_QUIZ_CARDS,
  MAX_ANSWER_SENTENCES,
  MAX_QUIZ_CARDS,
  MIN_QUIZ_CARDS,
  NOT_IN_DOCUMENT,
  aiEngine,
  chatPdfDocument,
  generateQuizDocument,
  verifyChatAnswer,
  verifyQuizReport,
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

const lease = () => makePdf([LEASE]);
const leaseWithAppendix = () => makePdf([LEASE, APPENDIX]);

const answers = (text, spy) => async (request) => {
  spy?.push(request);
  return text;
};

const card = (question, answer, page, quote) => ({
  question,
  answer,
  page,
  quote,
});
const quiz = (...cards) => JSON.stringify({ cards });

const GOOD_QUIZ = quiz(
  card("Who is the tenant?", "Jordan Haddad", 1, "The tenant is Jordan Haddad"),
  card(
    "How much is the rent?",
    "2400 per month",
    1,
    "The rent is 2400 per month",
  ),
  card(
    "When does the lease end?",
    "28 February 2026",
    1,
    "The lease ends on 28 February 2026",
  ),
);

const GOOD_ANSWER =
  'The rent is 2400 per month, as the lease says: "The rent is 2400 per month."';

// --- the two capability entries ------------------------------------------------------

test("both capabilities declare one required file and keep their own params", () => {
  for (const [id, output] of [
    ["chat-pdf", "text"],
    ["generate-quiz", "json"],
  ]) {
    const capability = menu.get(id);
    assert.equal(capability.engine, "ai", `${id} runs on the ai engine`);
    assert.equal(capability.tier, "pro", `${id} is paid work`);
    assert.equal(capability.output, output, `${id} output kind`);
    assert.deepEqual(
      capability.params.files,
      { type: "files", min: 1, max: 1, required: true },
      `${id} takes exactly one file`,
    );
    assert.equal(
      aiEngine.supports(capability),
      true,
      `${id} is routed by the engine`,
    );
  }
  assert.equal(menu.get("chat-pdf").params.question.required, true);
  assert.equal(menu.get("chat-pdf").params.question.max, 500);
  assert.equal(menu.get("generate-quiz").params.count.optional, undefined);
  assert.equal(menu.get("generate-quiz").params.count.required, undefined);
  assert.equal(menu.get("generate-quiz").params.count.min, 3);
  assert.equal(menu.get("generate-quiz").params.count.max, 50);
});

test("the contract refuses an order that carries no file", () => {
  for (const [id, params] of [
    ["chat-pdf", { question: "How much is the rent?" }],
    ["generate-quiz", {}],
  ]) {
    const issues = validateOrder(
      { capabilityId: id, params, provenance: `${id} without a file` },
      menu,
    );
    assert.ok(
      issues.some((issue) => issue.param === "files"),
      JSON.stringify(issues),
    );
  }
});

test("the contract refuses a question that is too short", () => {
  const issues = validateOrder(
    {
      capabilityId: "chat-pdf",
      params: {
        files: [{ name: "a.pdf", bytes: new Uint8Array([1]) }],
        question: "?",
      },
      provenance: "chat with a one-character question",
    },
    menu,
  );
  assert.ok(
    issues.some((issue) => issue.param === "question"),
    JSON.stringify(issues),
  );
});

// --- chat-pdf -------------------------------------------------------------------------

test("an answer that quotes its passage word for word is delivered as one text output", async () => {
  const spy = [];
  const result = await chatPdfDocument({
    bytes: await lease(),
    question: "How much is the rent?",
    generator: answers(GOOD_ANSWER, spy),
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.text, GOOD_ANSWER);
  assert.equal(result.pages, 1);
  assert.equal(spy.length, 1, "one model call");
  assert.ok(
    spy[0].system.includes("How much is the rent?"),
    "the question reaches the model",
  );
  assert.ok(
    spy[0].user.includes("The rent is 2400 per month"),
    "the page reaches the model",
  );
});

test("a refusal is a valid answer and needs no quote", async () => {
  const result = await chatPdfDocument({
    bytes: await lease(),
    question: "What is the tenant's shoe size?",
    generator: answers(NOT_IN_DOCUMENT),
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.text, NOT_IN_DOCUMENT);
});

test("a quoted passage that is not printed is refused and nothing is delivered", async () => {
  const result = await chatPdfDocument({
    bytes: await lease(),
    question: "How much is the deposit?",
    generator: answers(
      'One month, as it says: "The deposit is 5000 per month."',
    ),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "unverified_output");
  assert.ok(
    result.message.includes("The deposit is 5000 per month"),
    result.message,
  );
});

test("an answer that quotes nothing is refused", async () => {
  const result = await chatPdfDocument({
    bytes: await lease(),
    question: "How much is the rent?",
    generator: answers("The rent is 2400 per month."),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "unverified_output");
  assert.ok(result.message.includes("quotes no passage"), result.message);
});

test("a number the document does not contain is refused", async () => {
  const check = verifyChatAnswer(
    'The rent is 3200 per month: "The rent is 2400 per month."',
    LEASE.join(" "),
    1,
    [LEASE.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("3200")),
    check.reasons.join("; "),
  );
});

test("an answer longer than the sentence budget is refused", async () => {
  const long = Array.from(
    { length: MAX_ANSWER_SENTENCES + 1 },
    (_, index) => `This is sentence number ${index + 1}`,
  ).join(". ");
  const check = verifyChatAnswer(
    `${long}. "The tenant is Jordan Haddad."`,
    LEASE.join(" "),
    1,
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) =>
      reason.includes(String(MAX_ANSWER_SENTENCES)),
    ),
    check.reasons.join("; "),
  );
});

test("a missing question is refused before the model is asked", async () => {
  const spy = [];
  const short = await chatPdfDocument({
    bytes: await lease(),
    question: "?",
    generator: answers(GOOD_ANSWER, spy),
  });
  assert.equal(short.ok, false);
  assert.equal(short.code, "invalid_param");
  assert.equal(spy.length, 0, "no model call, no charge");

  const huge = await chatPdfDocument({
    bytes: await lease(),
    question: "a".repeat(501),
    generator: answers(GOOD_ANSWER, spy),
  });
  assert.equal(huge.ok, false);
  assert.equal(huge.code, "invalid_param");
  assert.equal(spy.length, 0);
});

// --- generate-quiz --------------------------------------------------------------------

test("a quiz whose every quote is printed on the page it names is delivered as json", async () => {
  const spy = [];
  const result = await generateQuizDocument({
    bytes: await lease(),
    count: 3,
    generator: answers(GOOD_QUIZ, spy),
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.pages, 1);
  const parsed = JSON.parse(result.text);
  assert.equal(parsed.cards.length, 3);
  assert.ok(spy[0].system.includes("3 cards"), "the count reaches the model");
});

test("a quote lifted from another page is refused even though it exists in the file", async () => {
  const check = verifyQuizReport(
    quiz(card("What is the review?", "Annual", 1, "The rent review is annual")),
    [LEASE, APPENDIX].flat().join(" "),
    2,
    [LEASE.join(" "), APPENDIX.join(" ")],
    3,
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("not printed on page 1")),
    check.reasons.join("; "),
  );
});

test("the page number of every card is honoured", async () => {
  const result = await generateQuizDocument({
    bytes: await leaseWithAppendix(),
    count: 4,
    generator: answers(
      quiz(
        card(
          "Who is the tenant?",
          "Jordan Haddad",
          1,
          "The tenant is Jordan Haddad",
        ),
        card(
          "How much is the rent?",
          "2400 per month",
          1,
          "The rent is 2400 per month",
        ),
        card("What is the review?", "Annual", 2, "The rent review is annual"),
      ),
    ),
  });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.pages, 2);
});

test("a card that invents a number is refused", async () => {
  const check = verifyQuizReport(
    quiz(
      card(
        "How much is the rent?",
        "3200 per month",
        1,
        "The rent is 2400 per month",
      ),
    ),
    LEASE.join(" "),
    1,
    [LEASE.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("3200")),
    check.reasons.join("; "),
  );
});

test("two cards asking the same question are refused", async () => {
  const check = verifyQuizReport(
    quiz(
      card(
        "Who is the tenant?",
        "Jordan Haddad",
        1,
        "The tenant is Jordan Haddad",
      ),
      card(
        "who is the tenant?",
        "Jordan Haddad",
        1,
        "The tenant is Jordan Haddad",
      ),
      card(
        "How much is the rent?",
        "2400 per month",
        1,
        "The rent is 2400 per month",
      ),
    ),
    LEASE.join(" "),
    1,
    [LEASE.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("repeats")),
    check.reasons.join("; "),
  );
});

test("a question that is not a question is refused", async () => {
  const check = verifyQuizReport(
    quiz(card("The tenant", "Jordan Haddad", 1, "The tenant is Jordan Haddad")),
    LEASE.join(" "),
    1,
    [LEASE.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("question mark")),
    check.reasons.join("; "),
  );
});

test("a card with a field the shape does not name is refused", async () => {
  const check = verifyQuizReport(
    JSON.stringify({
      cards: [
        {
          ...card(
            "Who is the tenant?",
            "Jordan Haddad",
            1,
            "The tenant is Jordan Haddad",
          ),
          hint: "x",
        },
      ],
    }),
    LEASE.join(" "),
    1,
    [LEASE.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("hint")),
    check.reasons.join("; "),
  );
});

test("fewer than three cards, or more than were asked for, is refused", async () => {
  const few = verifyQuizReport(
    quiz(
      card(
        "Who is the tenant?",
        "Jordan Haddad",
        1,
        "The tenant is Jordan Haddad",
      ),
      card(
        "How much is the rent?",
        "2400 per month",
        1,
        "The rent is 2400 per month",
      ),
    ),
    LEASE.join(" "),
    1,
    [LEASE.join(" ")],
  );
  assert.equal(few.ok, false);
  assert.ok(
    few.reasons.some((reason) => reason.includes("3 are required")),
    few.reasons.join("; "),
  );

  const many = verifyQuizReport(
    quiz(
      card(
        "Who is the tenant?",
        "Jordan Haddad",
        1,
        "The tenant is Jordan Haddad",
      ),
      card(
        "How much is the rent?",
        "2400 per month",
        1,
        "The rent is 2400 per month",
      ),
      card(
        "When does the lease end?",
        "28 February 2026",
        1,
        "The lease ends on 28 February 2026",
      ),
      card(
        "Who is the landlord?",
        "Samir Khoury",
        1,
        "The landlord is Samir Khoury",
      ),
    ),
    LEASE.join(" "),
    1,
    [LEASE.join(" ")],
    3,
  );
  assert.equal(many.ok, false);
  assert.ok(
    many.reasons.some((reason) => reason.includes("at most 3")),
    many.reasons.join("; "),
  );
});

test("an answer that is not a json object is refused", async () => {
  for (const answer of ["", "not json", "[]", JSON.stringify({})]) {
    const check = verifyQuizReport(answer, LEASE.join(" "), 1, [
      LEASE.join(" "),
    ]);
    assert.equal(check.ok, false, answer);
  }
});

test("a quiz count outside the contract range is refused before the model is asked", async () => {
  const spy = [];
  for (const count of [MIN_QUIZ_CARDS - 1, MAX_QUIZ_CARDS + 1, 2.5]) {
    const result = await generateQuizDocument({
      bytes: await lease(),
      count,
      generator: answers(GOOD_QUIZ, spy),
    });
    assert.equal(result.ok, false, String(count));
    assert.equal(result.code, "invalid_param");
  }
  assert.equal(spy.length, 0, "no model call, no charge");
});

test("a quiz with no count asked for uses the default budget", async () => {
  const spy = [];
  const result = await generateQuizDocument({
    bytes: await lease(),
    generator: answers(GOOD_QUIZ, spy),
  });
  assert.equal(result.ok, true, result.message);
  assert.ok(
    spy[0].system.includes(`${DEFAULT_QUIZ_CARDS} cards`),
    spy[0].system,
  );
});

test("a page that was not read cannot carry a card", () => {
  const check = verifyQuizReport(
    quiz(card("What is the review?", "Annual", 2, "The rent review is annual")),
    LEASE.join(" "),
    2,
    [LEASE.join(" ")],
  );
  assert.equal(check.ok, false);
  assert.ok(
    check.reasons.some((reason) => reason.includes("was not read")),
    check.reasons.join("; "),
  );
});

// --- the Pro gate ---------------------------------------------------------------------

test.afterEach(() => {
  resetRouteContext();
});

test("both capabilities are refused as unavailable while no Pro endpoint exists", async () => {
  resetRouteContext();
  setRouteContext({ plan: "pro", mode: "server", device: "unknown" });
  for (const [id, params] of [
    ["chat-pdf", { question: "How much is the rent?" }],
    ["generate-quiz", {}],
  ]) {
    const outcome = await runCapability(
      id,
      { ...params, files: [{ name: "a.pdf", bytes: await lease() }] },
      "batch 5 gate",
    );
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
  for (const id of ["chat-pdf", "generate-quiz"]) {
    assert.equal(localResolveEngine(capabilityMenu.get(id)), undefined, id);
  }
});

test("the Pro metadata for either capability carries no question and no document text", () => {
  for (const id of ["chat-pdf", "generate-quiz"]) {
    const metadata = proRunMetadata(id, 3, 1700000000000);
    assert.deepEqual(Object.keys(metadata).sort(), [
      "capabilityId",
      "pageCount",
      "startedAt",
    ]);
    const serialized = JSON.stringify(metadata);
    assert.equal(serialized.includes("rent"), false, serialized);
    assert.equal(serialized.includes("Jordan"), false, serialized);
  }
});

test("the pages are read from a copy, so a run leaves the caller's bytes untouched", async () => {
  const bytes = await lease();
  const before = new Uint8Array(bytes);
  const result = await chatPdfDocument({
    bytes,
    question: "How much is the rent?",
    generator: answers(GOOD_ANSWER),
  });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(bytes, before, "the caller's bytes are unchanged");
  const read = await readPdfText(bytes);
  assert.equal(read.ok, true, "the file still opens after the run");
});
