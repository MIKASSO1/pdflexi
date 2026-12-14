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
  MAX_PAGES,
  MAX_SOURCE_CHARS,
  aiEngine,
  setAiHost,
  summarizeDocument,
  verifySummary,
} from "../src/core/engines/aiEngine.ts";
import { protectPdf } from "../src/core/engines/pdfCrypto.ts";

const { menu } = buildMenu(registryJson);
if (!listEngines().includes(aiEngine.id)) registerEngine(aiEngine);

const LEASE = [
  "The lease begins on 1 March 2027 and ends on 28 February 2030.",
  "The tenant pays 2400 per month, reviewed every twelve months.",
  "Either party may end the agreement with ninety days written notice.",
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
const at = (bytes, name = "lease.pdf") => ({ name, bytes });

// A generator that answers with text the test chose, so the engine's own logic is what
// is measured; no weights are downloaded and nothing leaves the process.
const answers = (text, spy) => async (request) => {
  spy?.push(request);
  return text;
};

const summarize = (bytes, text, extra = {}) =>
  summarizeDocument({
    bytes,
    generator: answers(text, extra.spy),
    ...extra,
  });

test("summarize-contract is bound to the ai engine with exactly one file", () => {
  const capability = menu.get("summarize-contract");
  assert.ok(capability);
  assert.equal(capability.engine, "ai");
  assert.equal(capability.op, "summarize");
  assert.equal(capability.output, "text");
  assert.equal(capability.requiresAi, true);
  assert.deepEqual(capability.params.files, {
    type: "files",
    min: 1,
    max: 1,
    required: true,
  });

  const missing = validateTicket(
    {
      schemaVersion: 1,
      goal: "summarise with no file",
      steps: [
        {
          id: "s1",
          capabilityId: "summarize-contract",
          params: {},
          provenance: "summarise the lease",
        },
      ],
    },
    menu,
  );
  assert.ok(
    missing.some((issue) => issue.param === "files"),
    "a summary order without a file is rejected",
  );

  // Batch 5: a question about a document needs the document, and so does a quiz.
  for (const id of ["chat-pdf", "generate-quiz"]) {
    const added = menu.get(id);
    assert.deepEqual(
      added.params.files,
      menu.get("summarize-contract").params.files,
      `${id} reads exactly one file`,
    );
  }
});

test("a three-sentence summary quoting the lease is accepted and returned as one text output", async () => {
  const spy = [];
  const summary = LEASE.join(" ");
  const result = await summarize(await leasePdf(), summary, { spy });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.text, summary);
  assert.equal(result.pages, 1);
  assert.equal(result.model, "onnx-community/Qwen2.5-1.5B-Instruct");
  assert.ok(
    result.characters > 100 && result.characters < 300,
    `measured ${result.characters} characters`,
  );
  assert.equal(spy.length, 1);
  assert.ok(spy[0].user.includes("The tenant pays 2400 per month"));

  const run = await runTicket(
    {
      schemaVersion: 1,
      goal: "summarise",
      steps: [
        {
          id: "s1",
          capabilityId: "summarize-contract",
          params: { files: [at(await leasePdf())] },
          provenance: "summarise the lease",
        },
      ],
    },
    {
      menu,
      resolveEngine: (capability) =>
        aiEngine.supports(capability) ? aiEngine : undefined,
    },
  );
  assert.equal(
    run.status,
    "failed",
    "a registered engine with no model fails the step honestly",
  );
  assert.equal(run.results[0].result.error.code, "model_not_available");
});

test("an invented number or an unsupported sentence is refused, not shipped", () => {
  const source = LEASE.join(" ");
  const invented = verifySummary(
    "The lease begins on 1 March 2027. The landlord must repaint the lobby in 1999. The tenant pays 2400 per month.",
    source,
  );
  assert.equal(invented.ok, false);
  assert.ok(invented.reasons.some((reason) => reason.includes("1999")));
  assert.ok(invented.reasons.some((reason) => reason.includes("quote")));

  const paraphrase = verifySummary(
    "The parties agreed to a long tenancy at a fixed rent. Payment happens monthly. Notice is generous.",
    source,
  );
  assert.equal(paraphrase.ok, false);

  const twoSentences = verifySummary(
    "The lease begins on 1 March 2027. The tenant pays 2400 per month.",
    source,
  );
  assert.equal(twoSentences.ok, false);
  assert.ok(
    twoSentences.reasons.some((reason) => reason.includes("3 are required")),
  );
});

test("a summary in another script than the document is refused", () => {
  const arabicSource =
    "يبدأ عقد الإيجار في 1 مارس 2027 وينتهي في 28 فبراير 2030. يدفع المستأجر 2400 كل شهر. يجوز لأي طرف إنهاء الاتفاق بإشعار كتابي مدته تسعون يومًا.";
  const latinAnswer = verifySummary(
    "The lease begins on 1 March 2027. The tenant pays 2400 per month. Either party may end it with ninety days notice.",
    arabicSource,
  );
  assert.equal(latinAnswer.ok, false);
  assert.ok(
    latinAnswer.reasons.some((reason) => reason.includes("different script")),
  );

  const arabicAnswer = verifySummary(arabicSource, arabicSource);
  assert.equal(arabicAnswer.ok, true, JSON.stringify(arabicAnswer));
});

test("the engine returns unverified_output when the model fabricates", async () => {
  const result = await summarize(
    await leasePdf(),
    "The lease begins on 1 March 2027. The landlord must repaint the lobby in 1999. The tenant pays 2400 per month.",
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, "unverified_output");
  assert.ok(result.message.includes("1999"));
});

test("an encrypted PDF is refused with the unlock instruction", async () => {
  const { bytes } = await protectPdf(await leasePdf(), {
    password: "open-me",
    ownerPassword: "owner",
  });
  const result = await summarize(bytes, LEASE.join(" "));
  assert.equal(result.ok, false);
  assert.equal(result.code, "unreadable_pdf");
  assert.ok(result.message.includes("unlock it first"));
});

test("damaged bytes and a PDF with no text layer are both refused as unreadable", async () => {
  const junk = new Uint8Array([
    0x25, 0x50, 0x44, 0x46, 0x2d, 0x00, 0x01, 0x02, 0xff,
  ]);
  const damaged = await summarize(junk, LEASE.join(" "));
  assert.equal(damaged.code, "unreadable_pdf");

  const blank = await makePdf([[]]);
  const noText = await summarize(blank, LEASE.join(" "));
  assert.equal(noText.code, "unreadable_pdf");
  assert.ok(noText.message.includes("no readable text layer"));
});

test(`a PDF past ${MAX_PAGES} pages is refused with both numbers`, async () => {
  const pages = Array.from({ length: MAX_PAGES + 1 }, (_, index) => [
    `Page ${index + 1} of the lease.`,
  ]);
  const result = await summarize(await makePdf(pages), "Page 1 of the lease.");
  assert.equal(result.ok, false);
  assert.equal(result.code, "too_many_pages");
  assert.ok(result.message.includes(`${MAX_PAGES + 1} pages`), result.message);
  assert.ok(result.message.includes(`at most ${MAX_PAGES}`), result.message);
});

test(`text past ${MAX_SOURCE_CHARS} characters is refused instead of cut`, async () => {
  const longLines = Array.from({ length: 80 }, (_, index) =>
    `Clause ${index} says ${`term${index} `.repeat(30)}`.trim(),
  );
  const bytes = await makePdf([longLines], { size: 4, step: 8 });
  const result = await summarize(bytes, "The lease begins on 1 March 2027.");
  assert.equal(result.ok, false);
  assert.equal(result.code, "input_too_long");
  assert.ok(result.message.includes(String(MAX_SOURCE_CHARS)), result.message);
});

test("no model is loaded without consent, and nothing is fetched", async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    calls.push(args[0]);
    throw new Error("network is not allowed in this test");
  };
  try {
    setAiHost(null);
    const withoutHost = await summarizeDocument({ bytes: await leasePdf() });
    assert.equal(withoutHost.code, "model_not_available");
    assert.ok(
      withoutHost.message.includes("has not asked"),
      withoutHost.message,
    );

    setAiHost({ consent: () => false });
    const refused = await summarizeDocument({ bytes: await leasePdf() });
    assert.equal(refused.code, "model_not_available");
    assert.ok(refused.message.includes("was not accepted"), refused.message);
    assert.ok(refused.message.includes("about 1.2 GB"), refused.message);

    assert.deepEqual(
      calls,
      [],
      "no request left the process while a model was unavailable",
    );
  } finally {
    globalThis.fetch = originalFetch;
    setAiHost(null);
  }
});

test("the document text reaches only the local generator, never the network", async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    calls.push(args[0]);
    throw new Error("network is not allowed in this test");
  };
  const spy = [];
  try {
    const result = await summarize(await leasePdf(), LEASE.join(" "), { spy });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(calls, []);
    assert.equal(spy.length, 1);
    assert.ok(
      spy[0].user.includes("1 March 2027"),
      "the generator is the only receiver of the text",
    );
    assert.ok(spy[0].system.includes("same language"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a buffer written during summarising is reported as input_mutated", async () => {
  const bytes = await leasePdf();
  const result = await summarizeDocument({
    bytes,
    generator: async () => {
      bytes[bytes.length - 1] ^= 0xff;
      return LEASE.join(" ");
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "input_mutated");
});

test("the ai engine answers the operations it implements, and no others", () => {
  assert.equal(aiEngine.supports(menu.get("summarize-contract")), true);
  assert.equal(aiEngine.supports(menu.get("simplify-text")), true);
  assert.equal(aiEngine.supports(menu.get("tailor-cv")), true);
  assert.equal(aiEngine.supports(menu.get("chat-pdf")), true);
  assert.equal(aiEngine.supports(menu.get("generate-quiz")), true);
  assert.equal(aiEngine.supports(menu.get("translate-layout")), true);
  assert.equal(aiEngine.supports(menu.get("fill-form")), true);
  assert.equal(aiEngine.supports(menu.get("merge")), false);
});
