// Document tasks that run on this machine: summarising, simplifying, and tailoring a CV
// to a role. Each reads the PDF's text layer with the pdf engine, hands the text to a
// local model, and refuses the answer unless it passes the checks written for that task.
// Nothing is uploaded: the only network use is the one-time download of the model
// weights, and only after the host asks the user and gets a yes.

import type { Engine, EngineResult, Order } from "../capabilities/contract.mjs";
import { readPdfText } from "./pdfEngine.ts";

export const LIXY_MINI = {
  label: "Lixy Mini",
  id: "onnx-community/Qwen2.5-1.5B-Instruct",
  parameters: "1.5B",
  dtype: "q4f16",
  // q4f16 weights + tokenizer as published on Hugging Face, measured 2026-12-13.
  approxBytes: 1_228_600_000,
  license: "Apache-2.0",
} as const;

// Qwen 7B and up. Declared so the product has a name for it; no code path loads it.
export const LIXY_PRO = {
  label: "Lixy Pro",
  parameters: "7B and up",
  status: "not built",
} as const;

export const MAX_PAGES = 20;
export const MAX_SOURCE_CHARS = 12_000;
const MAX_SUMMARY_TOKENS = 220;
const MAX_TASK_TOKENS = 300;
const MIN_SENTENCES = 3;
const MAX_SENTENCES = 8;

export type SimplifyLevel = "kid" | "teen" | "adult";
export const DEFAULT_LEVEL: SimplifyLevel = "adult";

// Words per sentence the answer may average, by reading level. The level param is
// optional in the contract, so an omitted level means the adult cap.
export const LEVEL_WORDS: Record<SimplifyLevel, number> = {
  kid: 12,
  teen: 18,
  adult: 25,
};

export const isSimplifyLevel = (value: unknown): value is SimplifyLevel =>
  value === "kid" || value === "teen" || value === "adult";

const LEVEL_HINT: Record<SimplifyLevel, string> = {
  kid: "short sentences of about 12 words or fewer, with everyday words",
  teen: "sentences of about 18 words or fewer",
  adult: "clear, direct sentences of about 25 words or fewer",
};

export type AiFailureCode =
  | "aborted"
  | "input_mutated"
  | "input_too_long"
  | "invalid_files"
  | "invalid_param"
  | "model_not_available"
  | "too_many_pages"
  | "unreadable_pdf"
  | "unverified_output"
  | "unsupported_op";

export type AiGeneration = {
  model: { id: string };
  system: string;
  user: string;
  maxTokens: number;
};

// The model is an injection point: the browser loads the real one, a test passes a
// function that returns fixed text, and neither path can reach the network on its own.
export type AiGenerator = (
  request: AiGeneration,
  signal?: AbortSignal,
) => Promise<string>;

export type AiHost = {
  generator?: AiGenerator;
  // Asked once, right before the weights are downloaded. Returning false is a no.
  consent?: () => boolean | Promise<boolean>;
  onProgress?: (event: {
    status: string;
    file?: string;
    progress?: number;
  }) => void;
};

export type SummarizeRequest = {
  bytes: Uint8Array;
  signal?: AbortSignal;
  generator?: AiGenerator;
};

export type SimplifyRequest = SummarizeRequest & { level?: string };

export type TailorRequest = SummarizeRequest & { role: string };

export type SummarizeResult =
  | { ok: true; text: string; pages: number; characters: number; model: string }
  | { ok: false; code: AiFailureCode; message: string };

export type AiResult = SummarizeResult;

let host: AiHost = {};

export const setAiHost = (next: AiHost | null): void => {
  host = next ?? {};
};

export const currentAiHost = (): AiHost => host;

const SUMMARY_SYSTEM = [
  "You summarise one document for its owner.",
  "Reply with exactly three sentences, in the same language as the document.",
  "Use only facts written in the document: no outside knowledge, no advice, no new numbers.",
  "Do not quote more than a few words at a time.",
].join(" ");

const simplifySystem = (level: SimplifyLevel): string =>
  [
    "You simplify one document for its owner.",
    "Reply with three to eight sentences, in the same language and script as the document.",
    "Keep every fact that matters and drop repetition: no outside knowledge, no advice, no new numbers or dates.",
    `Match this reading level: ${LEVEL_HINT[level]}.`,
    "The answer must be shorter than the document and must not repeat it word for word.",
  ].join(" ");

const tailorSystem = (role: string): string =>
  [
    "You write a short profile that tailors one CV to one role.",
    "Reply in the same language and script as the CV, in plain sentences with no headings or lists.",
    `Name the role explicitly, using these words: "${role}".`,
    "Use only facts written in the CV: no invented jobs, employers, dates, degrees, numbers or skills, and no outside knowledge.",
    "Do not quote whole sentences; every sentence must be supported by the CV's own words.",
  ].join(" ");

// Every claim a risk report makes must be traceable to the document: the quote is the
// evidence, and a quote that is not in the document is refused, not shipped. What cannot
// be checked without a second model — whether a risk is material — is said so in the docs.
const risksSystem = [
  "You screen one contract for risks for its owner.",
  'Reply with only a JSON object of this shape: {"risks":[{"quote":"...","page":1,"why":"..."}]}.',
  "Every quote must be copied word for word from the document and be at least three words long.",
  "page is the 1-based page the quote appears on. why is one short sentence grounded in the quote.",
  "Use only facts written in the document: no outside knowledge, no invented numbers, dates or clauses.",
].join(" ");

// A text-layer scan can only find contradictions inside the text. It can never see a
// forged signature or an edited scan, so the report must carry the disclaimer verbatim
// and no signal may be phrased as a judgement of forgery.
export const FORGERY_DISCLAIMER =
  "This is a scan for internal inconsistencies in the text, not a forgery judgement; only a human with the original document can decide that.";

const FORGERY_JUDGEMENT_WORDS = [
  "forged",
  "forgery",
  "fake",
  "falsified",
  "fraudulent",
  "fraud",
  "مزور",
  "مزورة",
  "تزوير",
];

const forgerySystem = [
  "You scan one document for internal inconsistencies in its text: dates that contradict each other, amounts that do not add up, names spelled differently for the same party.",
  'Reply with only a JSON object of this shape: {"signals":[{"kind":"date","quote":"...","page":1,"note":"..."}],"disclaimer":"..."}.',
  'kind is one of "date", "amount" or "name". Every quote must be copied word for word from the document and be at least three words long.',
  "page is the 1-based page the quote appears on. note is one short sentence grounded in the quote.",
  `The disclaimer field must be exactly this text: "${FORGERY_DISCLAIMER}"`,
  "Use only facts written in the document: no outside knowledge, no invented numbers, dates or names.",
].join(" ");

// --- text helpers ---------------------------------------------------------

const normalizeText = (text: string): string =>
  text
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const wordsOf = (text: string): string[] =>
  normalizeText(text)
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

const numbersOf = (text: string): string[] =>
  (normalizeText(text).match(/\d+(?:[.,]\d+)*/g) ?? []).map((number) =>
    number.replace(/[.,]/g, ""),
  );

// Month names in the three languages this build ships; a date written only in words
// ("last spring") cannot be checked without a second model, and the docs say so.
const MONTHS = new Set(
  [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
    "يناير",
    "فبراير",
    "مارس",
    "أبريل",
    "ابريل",
    "مايو",
    "يونيو",
    "يوليو",
    "أغسطس",
    "اغسطس",
    "سبتمبر",
    "أكتوبر",
    "اكتوبر",
    "نوفمبر",
    "ديسمبر",
    "janvier",
    "février",
    "fevrier",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "aout",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
    "decembre",
  ].map((month) => month.toLowerCase()),
);

const monthsOf = (text: string): string[] =>
  wordsOf(text).filter((word) => MONTHS.has(word));

const ARABIC =
  /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u;
const LATIN = /[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/u;

type Script = "arabic" | "latin" | "other" | "none";

const dominantScript = (text: string): Script => {
  let arabic = 0;
  let latin = 0;
  let other = 0;
  for (const character of normalizeText(text)) {
    if (ARABIC.test(character)) arabic += 1;
    else if (LATIN.test(character)) latin += 1;
    else if (/\p{L}/u.test(character)) other += 1;
  }
  if (arabic === 0 && latin === 0 && other === 0) return "none";
  if (arabic >= latin && arabic >= other) return "arabic";
  if (latin >= other) return "latin";
  return "other";
};

const sentencesOf = (text: string): string[] =>
  normalizeText(text)
    .split(/(?<=[.!?؟۔۔。])\s+|\n+/u)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);

const LM = String.fromCharCode(0);
const trigrams = (tokens: string[]): Set<string> => {
  const set = new Set<string>();
  for (let index = 0; index + 2 < tokens.length; index += 1) {
    set.add(tokens.slice(index, index + 3).join(LM));
  }
  return set;
};

export type SummaryCheck = { ok: true } | { ok: false; reasons: string[] };

// Checks shared by every task: same script as the document, no number the document does
// not contain, no month name it does not contain. `quote` adds the three-word rule, which
// is what makes an invented job or degree stand out: any sentence that is not built from
// the document's own words is refused, so a claim the CV does not make cannot pass.
const sentenceReasons = (
  sentences: string[],
  source: string,
  { quote, months }: { quote: boolean; months: boolean },
): string[] => {
  const reasons: string[] = [];
  const sourceWords = wordsOf(source);
  const sourceTrigrams = trigrams(sourceWords);
  const sourceVocabulary = new Set(sourceWords);
  const sourceNumbers = new Set(numbersOf(source));
  const sourceMonths = new Set(monthsOf(source));
  const sourceScript = dominantScript(source);

  sentences.forEach((sentence, index) => {
    const position = `sentence ${index + 1}`;
    const script = dominantScript(sentence);
    if (
      sourceScript !== "none" &&
      script !== "none" &&
      script !== sourceScript
    ) {
      reasons.push(
        `${position} is in a different script (${script}) from the document (${sourceScript})`,
      );
    }
    const tokens = wordsOf(sentence);
    if (quote && tokens.length >= 3) {
      const quoted = [...trigrams(tokens)].some((run) =>
        sourceTrigrams.has(run),
      );
      if (!quoted)
        reasons.push(`${position} has no three-word quote from the document`);
    } else if (quote && !tokens.every((token) => sourceVocabulary.has(token))) {
      reasons.push(`${position} uses words the document does not contain`);
    }
    const invented = numbersOf(sentence).filter(
      (number) => !sourceNumbers.has(number),
    );
    if (invented.length > 0) {
      reasons.push(
        `${position} states ${invented.join(", ")}, which the document does not contain`,
      );
    }
    if (months) {
      const dated = monthsOf(sentence).filter(
        (month) => !sourceMonths.has(month),
      );
      if (dated.length > 0) {
        reasons.push(
          `${position} names ${dated.join(", ")}, a date the document does not contain`,
        );
      }
    }
  });

  return reasons;
};

// The only check that can be made without a second model: every sentence must be in the
// document's language, carry a three-word quote from it, and invent no number. It is a
// guard against fabrication, not a judgement of quality, and it is strict on purpose:
// a paraphrase with no verbatim run is refused rather than shipped.
export const verifySummary = (
  summary: string,
  source: string,
): SummaryCheck => {
  const reasons: string[] = [];
  const sentences = sentencesOf(summary);
  if (sentences.length === 0)
    return { ok: false, reasons: ["the model returned no sentences"] };
  if (sentences.length < MIN_SENTENCES) {
    reasons.push(
      `the summary has ${sentences.length} sentence${sentences.length === 1 ? "" : "s"}; ${MIN_SENTENCES} are required`,
    );
  }
  if (sentences.length > MAX_SENTENCES) {
    reasons.push(
      `the summary has ${sentences.length} sentences; at most ${MAX_SENTENCES} are allowed`,
    );
  }

  reasons.push(
    ...sentenceReasons(sentences, source, { quote: true, months: false }),
  );

  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
};

export const averageWords = (sentences: string[]): number =>
  Math.round(
    sentences.reduce((total, sentence) => total + wordsOf(sentence).length, 0) /
      sentences.length,
  );

// A simplification must be three to eight sentences, shorter than the document, at the
// reading level asked for, in the document's script, with no number or date it lacks, and
// not the document copied back.
export const verifySimplified = (
  answer: string,
  source: string,
  level: SimplifyLevel,
): SummaryCheck => {
  const reasons: string[] = [];
  const sentences = sentencesOf(answer);
  if (sentences.length === 0)
    return { ok: false, reasons: ["the model returned no sentences"] };
  if (sentences.length < MIN_SENTENCES) {
    reasons.push(
      `the simplification has ${sentences.length} sentence${sentences.length === 1 ? "" : "s"}; ${MIN_SENTENCES} are required`,
    );
  }
  if (sentences.length > MAX_SENTENCES) {
    reasons.push(
      `the simplification has ${sentences.length} sentences; at most ${MAX_SENTENCES} are allowed`,
    );
  }

  reasons.push(
    ...sentenceReasons(sentences, source, { quote: false, months: true }),
  );

  const answerChars = normalizeText(answer).length;
  const sourceChars = normalizeText(source).length;
  if (answerChars > sourceChars) {
    reasons.push(
      `the answer is ${answerChars} characters; the document is ${sourceChars}, and a simplification must not be longer`,
    );
  }
  const average = averageWords(sentences);
  const allowed = LEVEL_WORDS[level];
  if (average > allowed) {
    reasons.push(
      `the average sentence is ${average} words; the ${level} level allows at most ${allowed}`,
    );
  }
  if (
    normalizeText(answer).toLowerCase() === normalizeText(source).toLowerCase()
  ) {
    reasons.push("the answer copies the document instead of simplifying it");
  }

  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
};

// A tailored CV must name the role, invent no job, employer, degree, number or date, and
// be built from the CV's own words: the three-word rule is the definition of "no invented
// job or qualification" this build uses, because judging a paraphrase would need a second
// model.
export const verifyTailored = (
  answer: string,
  source: string,
  role: string,
): SummaryCheck => {
  const reasons: string[] = [];
  const sentences = sentencesOf(answer);
  if (sentences.length === 0)
    return { ok: false, reasons: ["the model returned no sentences"] };

  reasons.push(
    ...sentenceReasons(sentences, source, { quote: true, months: true }),
  );

  const wanted = normalizeText(role).toLowerCase();
  if (!normalizeText(answer).toLowerCase().includes(wanted)) {
    reasons.push(`the answer never names the role "${role}"`);
  }

  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
};

// --- findings on the record: risks and text inconsistencies ---------------

export type RiskFinding = { quote: string; page: number; why: string };
export type RiskReport = { risks: RiskFinding[] };

export type SignalKind = "date" | "amount" | "name";
export type ForgerySignal = {
  kind: SignalKind;
  quote: string;
  page: number;
  note: string;
};
export type SignalReport = { signals: ForgerySignal[]; disclaimer: string };

const parseJsonObject = (answer: string): unknown => {
  try {
    return JSON.parse(answer) as unknown;
  } catch {
    return undefined;
  }
};

// A quote is on the record only if its words, in order, are the document's own words.
const quoteIsVerbatim = (quote: string, source: string): boolean => {
  const wanted = normalizeText(quote).toLowerCase();
  const wantedWords = wordsOf(wanted);
  return (
    wantedWords.length >= 3 &&
    normalizeText(source).toLowerCase().includes(wanted)
  );
};

// The measurable checks, and only these: valid JSON, a verbatim three-word quote per
// finding, a page that exists, and no number, date or judgement word the document or the
// disclaimer does not carry. Whether a risk is material, and whether the document is
// forged, cannot be measured without a second model — the docs say so, and the
// forgery report must say so in its own disclaimer.
export const verifyContractRisks = (
  answer: string,
  source: string,
  pages: number,
): SummaryCheck => {
  const reasons: string[] = [];
  const parsed = parseJsonObject(answer);
  if (
    parsed === undefined ||
    typeof parsed !== "object" ||
    parsed === null ||
    !Array.isArray((parsed as RiskReport).risks)
  ) {
    return {
      ok: false,
      reasons: ["the answer is not a JSON object with a risks array"],
    };
  }
  const report = parsed as RiskReport;
  report.risks.forEach((finding, index) => {
    const position = `risk ${index + 1}`;
    if (
      typeof finding !== "object" ||
      finding === null ||
      typeof finding.quote !== "string"
    ) {
      reasons.push(`${position} has no quote`);
      return;
    }
    if (!quoteIsVerbatim(finding.quote, source)) {
      reasons.push(
        `${position} quotes "${finding.quote.slice(0, 60)}", which is not a verbatim quote of at least three words from the document`,
      );
    }
    if (
      !Number.isInteger(finding.page) ||
      finding.page < 1 ||
      finding.page > pages
    ) {
      reasons.push(
        `${position} names page ${JSON.stringify(finding.page)}, which is not a page of this ${pages}-page document`,
      );
    }
    if (typeof finding.why !== "string" || finding.why.trim().length === 0) {
      reasons.push(`${position} has no why`);
      return;
    }
    reasons.push(
      ...sentenceReasons([finding.why], source, { quote: false, months: true }),
    );
  });
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
};

const isSignalKind = (value: unknown): value is SignalKind =>
  value === "date" || value === "amount" || value === "name";

const saysForged = (text: string): boolean => {
  const words = wordsOf(text);
  return words.some((word) => FORGERY_JUDGEMENT_WORDS.includes(word));
};

export const verifyForgerySignals = (
  answer: string,
  source: string,
  pages: number,
): SummaryCheck => {
  const reasons: string[] = [];
  const parsed = parseJsonObject(answer);
  if (parsed === undefined || typeof parsed !== "object" || parsed === null) {
    return { ok: false, reasons: ["the answer is not a JSON object"] };
  }
  const report = parsed as Partial<SignalReport>;
  if (!Array.isArray(report.signals)) {
    return { ok: false, reasons: ["the answer has no signals array"] };
  }
  if (report.disclaimer !== FORGERY_DISCLAIMER) {
    reasons.push("the disclaimer is not the exact required text");
  }
  report.signals.forEach((signal, index) => {
    const position = `signal ${index + 1}`;
    if (typeof signal !== "object" || signal === null) {
      reasons.push(`${position} is not an object`);
      return;
    }
    if (!isSignalKind(signal.kind)) {
      reasons.push(`${position} has kind ${JSON.stringify(signal.kind)}`);
    }
    if (
      typeof signal.quote !== "string" ||
      !quoteIsVerbatim(signal.quote, source)
    ) {
      reasons.push(
        `${position} does not carry a verbatim quote of at least three words from the document`,
      );
    }
    if (
      !Number.isInteger(signal.page) ||
      signal.page < 1 ||
      signal.page > pages
    ) {
      reasons.push(
        `${position} names page ${JSON.stringify(signal.page)}, which is not a page of this ${pages}-page document`,
      );
    }
    if (typeof signal.note !== "string" || signal.note.trim().length === 0) {
      reasons.push(`${position} has no note`);
      return;
    }
    if (saysForged(signal.note)) {
      reasons.push(
        `${position} words its note as a forgery judgement, which a text scan cannot make`,
      );
    }
    reasons.push(
      ...sentenceReasons([signal.note], source, { quote: false, months: true }),
    );
  });
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
};

// --- local model ----------------------------------------------------------

const modelSize = `${Math.round(LIXY_MINI.approxBytes / 1e8) / 10} GB`;

const loadLocalGenerator = async (
  signal?: AbortSignal,
): Promise<
  { ok: true; generator: AiGenerator } | { ok: false; reason: string }
> => {
  if (!host.consent) {
    return {
      ok: false,
      reason:
        "this host has not asked for the one-time model download, so no model was loaded",
    };
  }
  if (signal?.aborted) {
    return {
      ok: false,
      reason: "the run was cancelled before the model was loaded",
    };
  }
  const accepted = await host.consent();
  if (!accepted) {
    return {
      ok: false,
      reason: "the one-time model download was not accepted",
    };
  }

  // A Node host (a test, a script) has no cache of its own; downloads stay explicit there.
  const proc = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  if (
    typeof window === "undefined" &&
    proc?.env?.LIXY_ALLOW_MODEL_DOWNLOAD !== "1"
  ) {
    return {
      ok: false,
      reason: `model downloads are off in this host (set LIXY_ALLOW_MODEL_DOWNLOAD=1 to allow the ${modelSize} download)`,
    };
  }

  try {
    const transformers = await import("@huggingface/transformers");
    transformers.env.allowLocalModels = false;
    transformers.env.allowRemoteModels = true;
    const pipe = await transformers.pipeline("text-generation", LIXY_MINI.id, {
      dtype: LIXY_MINI.dtype,
      progress_callback: (event: {
        status?: string;
        file?: string;
        progress?: number;
      }) => {
        host.onProgress?.({
          status: event.status ?? "progress",
          ...(event.file ? { file: event.file } : {}),
          ...(typeof event.progress === "number"
            ? { progress: event.progress }
            : {}),
        });
      },
    });

    const generator: AiGenerator = async (request, abort) => {
      if (abort?.aborted) throw new Error("aborted");
      const answer = await pipe(
        [
          { role: "system", content: request.system },
          { role: "user", content: request.user },
        ],
        {
          max_new_tokens: request.maxTokens,
          do_sample: false,
          return_full_text: false,
        },
      );
      const first = (Array.isArray(answer) ? answer[0] : answer) as
        { generated_text?: unknown } | undefined;
      const generated = first?.generated_text;
      if (typeof generated === "string") return generated;
      // A chat-templated pipeline answers with a message list; the last assistant turn wins.
      if (Array.isArray(generated)) {
        const last = generated[generated.length - 1] as
          { content?: unknown } | undefined;
        return typeof last?.content === "string" ? last.content : "";
      }
      return "";
    };
    return { ok: true, generator };
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause);
    return {
      ok: false,
      reason: `the local model could not be loaded (${detail})`,
    };
  }
};

// --- run ------------------------------------------------------------------

const fnv1a = (bytes: Uint8Array): number => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < bytes.length; index += 1) {
    hash ^= bytes[index];
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
};

type TaskSpec = {
  // Noun for messages: "so no summary was written".
  what: string;
  // Gerund for "summarising reads at most 20 pages".
  reads: string;
  // Participle for "while it was being summarised".
  being: string;
  // Imperative for "OCR it first, then summarise".
  again: string;
  maxTokens: number;
  build: (source: string) => { system: string; user: string };
  verify: (answer: string, source: string, pages: number) => SummaryCheck;
};

const summarizeTask: TaskSpec = {
  what: "summary",
  reads: "summarising",
  being: "summarised",
  again: "summarise",
  maxTokens: MAX_SUMMARY_TOKENS,
  build: (source) => ({ system: SUMMARY_SYSTEM, user: source }),
  verify: verifySummary,
};

const simplifyTask = (level: SimplifyLevel): TaskSpec => ({
  what: "simplification",
  reads: "simplifying",
  being: "simplified",
  again: "simplify",
  maxTokens: MAX_TASK_TOKENS,
  build: (source) => ({ system: simplifySystem(level), user: source }),
  verify: (answer, source) => verifySimplified(answer, source, level),
});

const tailorTask = (role: string): TaskSpec => ({
  what: "tailored CV",
  reads: "tailoring a CV",
  being: "tailored",
  again: "tailor the CV",
  maxTokens: MAX_TASK_TOKENS,
  build: (source) => ({
    system: tailorSystem(role),
    user: `The role is: ${role}.\n\nCV:\n${source}`,
  }),
  verify: (answer, source) => verifyTailored(answer, source, role),
});

// The JSON tasks share the same guards: same page cap, same character cap, same refusal
// to read part of a document. Only the shape of the answer and its verifier differ.
const risksTask: TaskSpec = {
  what: "risk report",
  reads: "screening a contract for risks",
  being: "screened",
  again: "screen the contract again",
  maxTokens: MAX_TASK_TOKENS,
  build: (source) => ({ system: risksSystem, user: source }),
  verify: verifyContractRisks,
};

const forgeryTask: TaskSpec = {
  what: "inconsistency report",
  reads: "scanning a document for text inconsistencies",
  being: "scanned",
  again: "scan the document again",
  maxTokens: MAX_TASK_TOKENS,
  build: (source) => ({ system: forgerySystem, user: source }),
  verify: verifyForgerySignals,
};

const runTask = async (
  bytes: Uint8Array,
  spec: TaskSpec,
  request: { signal?: AbortSignal; generator?: AiGenerator },
): Promise<SummarizeResult> => {
  const { signal } = request;
  const before = fnv1a(bytes);

  // Read from a copy. pdf.js may detach the buffer it is handed, and the caller's bytes
  // must come out of a run untouched whatever the reader does with them.
  const read = await readPdfText(bytes.slice(), {
    limit: MAX_PAGES,
    what: spec.what,
  });
  if (!read.ok) return { ok: false, code: read.code, message: read.message };
  if (signal?.aborted)
    return { ok: false, code: "aborted", message: "the run was cancelled" };

  if (read.truncated) {
    return {
      ok: false,
      code: "too_many_pages",
      message: `this PDF has ${read.total} pages; ${spec.reads} reads at most ${MAX_PAGES}, and a ${spec.what} of part of a document would be passed off as a ${spec.what} of the document`,
    };
  }

  const source = read.pages
    .map((page) => page.text)
    .filter((text) => text.length > 0)
    .join("\n")
    .trim();
  if (source.length === 0) {
    return {
      ok: false,
      code: "unreadable_pdf",
      message: `this ${read.total}-page PDF has no readable text layer (a scan has none); OCR it first, then ${spec.again}`,
    };
  }
  if (source.length > MAX_SOURCE_CHARS) {
    return {
      ok: false,
      code: "input_too_long",
      message: `the document's text is ${source.length} characters; this build accepts at most ${MAX_SOURCE_CHARS}, and it does not cut the document to fit`,
    };
  }

  const model =
    request.generator !== undefined
      ? ({ ok: true, generator: request.generator } as const)
      : await loadLocalGenerator(signal);
  if (!model.ok) {
    return {
      ok: false,
      code: "model_not_available",
      message: `${model.reason}. Lixy Mini is ${LIXY_MINI.id} (${LIXY_MINI.parameters}, ${LIXY_MINI.license}, about ${modelSize}), loaded once and then kept on this machine. The document is never uploaded`,
    };
  }

  const prompt = spec.build(source);
  let raw: string;
  try {
    raw = await model.generator(
      {
        model: { id: LIXY_MINI.id },
        system: prompt.system,
        user: prompt.user,
        maxTokens: spec.maxTokens,
      },
      signal,
    );
  } catch (cause) {
    if (signal?.aborted)
      return { ok: false, code: "aborted", message: "the run was cancelled" };
    const detail = cause instanceof Error ? cause.message : String(cause);
    return {
      ok: false,
      code: "model_not_available",
      message: `the local model stopped before it answered (${detail}), so no ${spec.what} was written`,
    };
  }

  // The original is opened read-only; if anything wrote to the buffer while the model
  // was working, the text it saw is not the file the caller will compare against.
  if (fnv1a(bytes) !== before) {
    return {
      ok: false,
      code: "input_mutated",
      message: `the input file changed while it was being ${spec.being}, so the ${spec.what} was thrown away`,
    };
  }

  const answer = normalizeText(raw);
  const check = spec.verify(answer, source, read.total);
  if (!check.ok) {
    return {
      ok: false,
      code: "unverified_output",
      message: `the ${spec.what} failed verification: ${check.reasons.join("; ")}`,
    };
  }

  return {
    ok: true,
    text: answer,
    pages: read.total,
    characters: source.length,
    model: LIXY_MINI.id,
  };
};

export const summarizeDocument = async (
  request: SummarizeRequest,
): Promise<SummarizeResult> => runTask(request.bytes, summarizeTask, request);

export const simplifyDocument = async (
  request: SimplifyRequest,
): Promise<SummarizeResult> => {
  if (request.level !== undefined && !isSimplifyLevel(request.level)) {
    return {
      ok: false,
      code: "invalid_param",
      message: "level must be kid, teen or adult",
    };
  }
  const level = isSimplifyLevel(request.level) ? request.level : DEFAULT_LEVEL;
  return runTask(request.bytes, simplifyTask(level), request);
};

export const tailorCvDocument = async (
  request: TailorRequest,
): Promise<SummarizeResult> =>
  runTask(request.bytes, tailorTask(request.role), request);

export type JsonReportRequest = {
  bytes: Uint8Array;
  signal?: AbortSignal;
};

export const contractRisksDocument = async (
  request: JsonReportRequest,
): Promise<SummarizeResult> => runTask(request.bytes, risksTask, request);

export const forgerySignalsDocument = async (
  request: JsonReportRequest,
): Promise<SummarizeResult> => runTask(request.bytes, forgeryTask, request);

const singleInput = (
  order: Order,
  capabilityId: string,
): { name: string; bytes: Uint8Array } | EngineResult => {
  const raw = order.params?.files;
  const files = Array.isArray(raw) ? raw : [];
  const [file] = files as { name?: string; bytes?: Uint8Array }[];
  if (!file || !(file.bytes instanceof Uint8Array)) {
    return {
      ok: false,
      verified: false,
      outputs: [],
      error: {
        code: "invalid_files",
        message: `${capabilityId} needs one PDF`,
      },
    };
  }
  return { name: file.name ?? "document.pdf", bytes: file.bytes };
};

const SUPPORTED_OPS = new Set([
  "summarize",
  "simplifyText",
  "tailorCv",
  "contractRisks",
  "forgerySignals",
]);

// The report wording for every implemented op, checked at load: adding an op without
// naming it fails the suite instead of shipping a mislabelled report.
const WARNINGS: Record<string, string> = {
  summarize: "summarised",
  simplifyText: "simplified",
  tailorCv: "tailored to the role",
  contractRisks: "screened for risks",
  forgerySignals: "scanned for text inconsistencies",
};

for (const op of SUPPORTED_OPS) {
  if (!(op in WARNINGS)) {
    throw new Error(`the ai engine has no report wording for the op ${op}`);
  }
}

const warningFor = (op: string): string => WARNINGS[op] ?? op;

export const aiEngine: Engine = {
  id: "ai",
  // Only the operations this file implements. The other AI capabilities stay bound to
  // this engine id but are not answered by it: runTicket reports them unavailable.
  supports: (capability) =>
    capability.engine === "ai" &&
    capability.op !== null &&
    SUPPORTED_OPS.has(capability.op),
  execute: async ({ capability, order, signal }): Promise<EngineResult> => {
    const op = capability.op ?? "";
    if (!SUPPORTED_OPS.has(op)) {
      return {
        ok: false,
        verified: false,
        outputs: [],
        error: {
          code: "unsupported_op",
          message: `the ai engine does not implement ${op}`,
        },
      };
    }
    const input = singleInput(order, capability.id);
    if ("ok" in input) return input;

    let result: SummarizeResult;
    if (op === "simplifyText") {
      const level = order.params?.level;
      if (level !== undefined && !isSimplifyLevel(level)) {
        return {
          ok: false,
          verified: false,
          outputs: [],
          error: {
            code: "invalid_param",
            message: "level must be kid, teen or adult",
          },
        };
      }
      result = await simplifyDocument({
        bytes: input.bytes,
        level: isSimplifyLevel(level) ? level : undefined,
        signal,
      });
    } else if (op === "tailorCv") {
      const role = order.params?.role;
      if (typeof role !== "string" || role.trim().length < 3) {
        return {
          ok: false,
          verified: false,
          outputs: [],
          error: {
            code: "invalid_param",
            message: "tailoring a CV needs a role of 3 to 200 characters",
          },
        };
      }
      result = await tailorCvDocument({
        bytes: input.bytes,
        role: role.trim(),
        signal,
      });
    } else if (op === "contractRisks") {
      result = await contractRisksDocument({ bytes: input.bytes, signal });
    } else if (op === "forgerySignals") {
      result = await forgerySignalsDocument({ bytes: input.bytes, signal });
    } else {
      result = await summarizeDocument({ bytes: input.bytes, signal });
    }

    if (!result.ok) {
      return {
        ok: false,
        verified: false,
        outputs: [],
        error: { code: result.code, message: result.message },
      };
    }
    return {
      ok: true,
      verified: true,
      outputs: [result.text],
      warnings: [
        `${warningFor(op)} on this machine by ${result.model}; ${result.pages} pages and ${result.characters} characters were read`,
      ],
    };
  },
};

export default aiEngine;
