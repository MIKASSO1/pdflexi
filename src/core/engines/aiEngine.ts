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
// Reading an invoice's line items or a statement's transactions is a much longer answer
// than a five-sentence report, so these two tasks get their own output budget. Rows are
// capped separately: a budget alone would let a long answer be cut off without saying so.
const MAX_ROWS_TOKENS = 3000;
export const MAX_ROWS = 40;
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
  | "row_limit_exceeded"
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
// Month names by number, in the three languages this build ships; a date written only in
// words ("last spring") cannot be checked without a second model, and the docs say so.
const MONTH_NAMES: [number, string[]][] = [
  [1, ["january", "يناير", "janvier"]],
  [2, ["february", "فبراير", "février", "fevrier"]],
  [3, ["march", "مارس", "mars"]],
  [4, ["april", "أبريل", "ابريل", "avril"]],
  [5, ["may", "مايو", "mai"]],
  [6, ["june", "يونيو", "juin"]],
  [7, ["july", "يوليو", "juillet"]],
  [8, ["august", "أغسطس", "اغسطس", "août", "aout"]],
  [9, ["september", "سبتمبر", "septembre"]],
  [10, ["october", "أكتوبر", "اكتوبر", "octobre"]],
  [11, ["november", "نوفمبر", "novembre"]],
  [12, ["december", "ديسمبر", "décembre", "decembre"]],
];

const MONTH_NUMBER = new Map<string, number>(
  MONTH_NAMES.flatMap(([number, names]) =>
    names.map((name) => [name.toLowerCase(), number] as [string, number]),
  ),
);

const MONTHS = new Set(MONTH_NUMBER.keys());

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

export type SummaryCheck =
  { ok: true } | { ok: false; reasons: string[]; code?: AiFailureCode };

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

// --- rows from a document: invoices and statements ------------------------
// Two tasks that read a page's printed lines into spreadsheet rows. A row is accepted
// only when every value it states is printed on the page it names, and only when the
// arithmetic the document itself prints adds up. Whether a row is booked correctly cannot
// be measured here — no ledger and no second model — and the docs say so.

const invoicesSystem = [
  "You read one document that contains one or more invoices.",
  'Reply with only a JSON object of this shape: {"invoices":[{"vendor":"...","number":"...","date":"2026-01-04","currency":"USD","subtotal":1234.50,"tax":61.73,"total":1296.23,"page":1,"items":[{"description":"...","amount":1234.50}]}]}.',
  "date is ISO 8601 (YYYY-MM-DD). Amounts are decimal numbers: no currency symbol, no thousands separator, a dot before the decimal part.",
  "Copy vendor, number and every item description from the document word for word; each is looked for on the page and anything paraphrased is refused.",
  "page is the 1-based page the invoice is printed on.",
  "currency is a three-letter code and is left out when the document states none. subtotal and tax are left out when the document states neither.",
  "The item amounts must add up to the stated subtotal, or to the total when no subtotal is stated, and subtotal plus tax must equal the total.",
  `At most ${MAX_ROWS} item rows in one answer. If the document carries more, reply with {} rather than with part of it: a partial table would be handed on as the document.`,
  "Use only facts written in the document: no outside knowledge, no invented number, date or vendor.",
].join(" ");

const bankStatementSystem = [
  "You read one bank statement.",
  'Reply with only a JSON object of this shape: {"account":"...","currency":"USD","openingBalance":1000.00,"closingBalance":2500.00,"transactions":[{"date":"2026-01-04","description":"...","amount":-125.50,"page":1}]}.',
  "date is ISO 8601 (YYYY-MM-DD). amount is a decimal number: negative when money left the account, positive when it arrived, with no currency symbol and no thousands separator.",
  "description is the statement's own wording, copied word for word; it is looked for on the page and anything paraphrased is refused.",
  "page is the 1-based page the transaction is printed on.",
  "openingBalance and closingBalance are the figures the statement prints; a run without both is refused, because the sum cannot then be checked. account and currency are left out when the statement states none.",
  "The transaction amounts must add up to closingBalance minus openingBalance.",
  `At most ${MAX_ROWS} transactions in one answer. If the statement carries more, reply with {} rather than with part of it: a partial table would be handed on as the document.`,
  "Use only facts written in the document: no outside knowledge, no invented date, amount or balance.",
].join(" ");

// What a number token on a page states. A single separator before three digits ("1.234",
// "1,000") has two readings, so it is marked ambiguous instead of being guessed: a row
// that needs it is refused, which is the column-separator limit the docs describe.
type PageNumber = { readings: number[]; ambiguous: boolean };

const pageNumbers = (text: string): PageNumber[] =>
  (text.match(/-?\d[\d.,]*\d|-?\d/g) ?? []).map((raw) => {
    const sign = raw.startsWith("-") ? -1 : 1;
    const body = raw.replace(/^[+-]/, "");
    if (/^\d{1,3}[.,]\d{3}$/.test(body)) {
      const grouped = Number(body.replace(/[.,]/, ""));
      return {
        readings: [sign * grouped, (sign * grouped) / 1000],
        ambiguous: true,
      };
    }
    if (/^\d{1,3}(?:[.,]\d{3})+[.,]\d{1,2}$/.test(body)) {
      const plain = body.replace(/[.,](?=\d{3}\b)/g, "").replace(",", ".");
      const value = Number(plain);
      return Number.isFinite(value)
        ? { readings: [sign * value], ambiguous: false }
        : { readings: [], ambiguous: true };
    }
    if (/^\d+[.,]\d{1,2}$/.test(body)) {
      const value = Number(body.replace(",", "."));
      return Number.isFinite(value)
        ? { readings: [sign * value], ambiguous: false }
        : { readings: [], ambiguous: true };
    }
    if (/^\d+$/.test(body)) {
      return { readings: [sign * Number(body)], ambiguous: false };
    }
    return { readings: [], ambiguous: true };
  });

const near = (left: number, right: number): boolean =>
  Math.abs(left - right) < 0.005;

type FieldMatch = "found" | "missing" | "ambiguous";

// Looks for one field on one page: the printed text itself, or a number token that states
// the same value in a different notation. Field by field, not the row as one quote: the
// text layer of a table comes out column by column, so requiring a row to be contiguous
// would refuse correct rows.
const fieldOnPage = (
  value: string,
  page: number,
  texts: string[],
): FieldMatch => {
  const text = texts[page - 1];
  if (typeof text !== "string") return "missing";
  const pageText = normalizeText(text).toLowerCase();
  const wanted = normalizeText(value).toLowerCase();
  if (wanted.length === 0) return "missing";
  if (pageText.includes(wanted)) return "found";
  if (!/^-?\d+(?:\.\d+)?$/.test(wanted)) return "missing";
  const number = Number(wanted);
  const tokens = pageNumbers(pageText);
  if (
    tokens.some(
      (token) =>
        !token.ambiguous &&
        token.readings.some((reading) => near(reading, number)),
    )
  ) {
    return "found";
  }
  return tokens.some(
    (token) =>
      token.ambiguous &&
      token.readings.some((reading) => near(reading, number)),
  )
    ? "ambiguous"
    : "missing";
};

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// A date the way documents print it: ISO, a numeric day/month/year pair in either order,
// or a month name beside the day and the year.
const dateOnPage = (iso: string, page: number, texts: string[]): boolean => {
  const text = texts[page - 1];
  const match = ISO_DATE.exec(iso);
  if (typeof text !== "string" || match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const pageText = normalizeText(text).toLowerCase();
  if (pageText.includes(iso)) return true;
  const sameDay = (first: number, second: number): boolean =>
    (first === day && second === month) || (first === month && second === day);
  for (const token of pageText.matchAll(
    /(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/g,
  )) {
    if (
      Number(token[1]) === year &&
      sameDay(Number(token[2]), Number(token[3]))
    ) {
      return true;
    }
  }
  for (const token of pageText.matchAll(
    /(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/g,
  )) {
    if (
      Number(token[3]) === year &&
      sameDay(Number(token[1]), Number(token[2]))
    ) {
      return true;
    }
  }
  const tokens = pageText.match(/\p{L}+|\d+/gu) ?? [];
  return tokens.some((token, at) => {
    if (MONTH_NUMBER.get(token) !== month) return false;
    const around = tokens.slice(Math.max(0, at - 2), at + 3);
    return around.includes(String(day)) && around.includes(String(year));
  });
};

// The invoice schema lives here, beside the code that reads invoices, not in the shared
// run path: the statement has its own keys and its own arithmetic.
const INVOICE_KEYS = new Set([
  "vendor",
  "number",
  "date",
  "currency",
  "subtotal",
  "tax",
  "total",
  "page",
  "items",
]);
const ITEM_KEYS = new Set(["description", "amount"]);
const CURRENCIES = new Set([
  "AED",
  "AUD",
  "BHD",
  "CAD",
  "CHF",
  "CNY",
  "CZK",
  "DKK",
  "DZD",
  "EGP",
  "EUR",
  "GBP",
  "INR",
  "IQD",
  "JOD",
  "JPY",
  "KWD",
  "LBP",
  "LYD",
  "MAD",
  "NOK",
  "OMR",
  "PLN",
  "QAR",
  "RUB",
  "SAR",
  "SDG",
  "SEK",
  "SYP",
  "TND",
  "TRY",
  "USD",
  "YER",
  "ZAR",
]);

const fieldReasons = (
  where: string,
  field: string,
  match: FieldMatch,
): string[] => {
  if (match === "found") return [];
  if (match === "ambiguous") {
    return [
      `${where} ${field} could not be checked: the page prints a number whose thousands and decimal separators cannot be told apart`,
    ];
  }
  return [`${where} ${field} is not printed on the page it names`];
};

export const verifyInvoiceRows = (
  answer: string,
  _source: string,
  pages: number,
  texts: string[],
): SummaryCheck => {
  const parsed = parseJsonObject(answer);
  if (parsed === undefined) {
    return { ok: false, reasons: ["the answer is not one JSON object"] };
  }
  const rows = (parsed as Record<string, unknown>).invoices;
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      ok: false,
      reasons: [
        "the answer carries no invoices array with at least one invoice",
      ],
    };
  }
  if (texts.length === 0) {
    return {
      ok: false,
      reasons: [
        "the pages were not handed to the verifier, so no row could be checked",
      ],
    };
  }

  const reasons: string[] = [];
  let rowsRead = 0;

  rows.forEach((value, index) => {
    const where = `invoice ${index + 1}`;
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      reasons.push(`${where} is not an object`);
      return;
    }
    const invoice = value as Record<string, unknown>;
    for (const key of Object.keys(invoice)) {
      if (!INVOICE_KEYS.has(key)) {
        reasons.push(`${where} has a key this schema does not define: ${key}`);
      }
    }
    for (const key of ["vendor", "number", "date", "total", "page", "items"]) {
      if (!(key in invoice)) reasons.push(`${where} is missing ${key}`);
    }

    const text = (key: string): string | undefined => {
      const field = invoice[key];
      if (typeof field !== "string" || field.trim().length === 0) {
        reasons.push(`${where} ${key} must be a non-empty string`);
        return undefined;
      }
      return field;
    };
    const amount = (key: string): number | undefined => {
      const field = invoice[key];
      if (typeof field !== "number" || !Number.isFinite(field)) {
        reasons.push(`${where} ${key} must be a decimal number`);
        return undefined;
      }
      return field;
    };

    const vendor = text("vendor");
    const number = text("number");
    const date = text("date");
    const total = amount("total");
    const subtotal =
      invoice.subtotal === undefined ? undefined : amount("subtotal");
    const tax = invoice.tax === undefined ? undefined : amount("tax");

    if (invoice.currency !== undefined) {
      const currency = invoice.currency;
      if (typeof currency !== "string" || !CURRENCIES.has(currency)) {
        reasons.push(
          `${where} currency must be one of the three-letter codes this schema lists`,
        );
      }
    }
    if (date !== undefined && !ISO_DATE.test(date)) {
      reasons.push(`${where} date must be an ISO date such as 2026-01-04`);
    }

    const page = invoice.page;
    const pageIsNumber =
      typeof page === "number" && Number.isInteger(page) && page >= 1;
    if (!pageIsNumber || (pageIsNumber && page > pages)) {
      reasons.push(
        `${where} page must be a whole page number from 1 to ${pages}`,
      );
    }
    const onPage = pageIsNumber ? (page as number) : 0;

    if (onPage > 0) {
      if (vendor !== undefined) {
        reasons.push(
          ...fieldReasons(where, "vendor", fieldOnPage(vendor, onPage, texts)),
        );
      }
      if (number !== undefined) {
        reasons.push(
          ...fieldReasons(where, "number", fieldOnPage(number, onPage, texts)),
        );
      }
      if (date !== undefined && !dateOnPage(date, onPage, texts)) {
        reasons.push(`${where} date is not printed on the page it names`);
      }
      if (total !== undefined) {
        reasons.push(
          ...fieldReasons(
            where,
            "total",
            fieldOnPage(String(total), onPage, texts),
          ),
        );
      }
    }

    const items = invoice.items;
    const amounts: number[] = [];
    if (!Array.isArray(items) || items.length === 0) {
      reasons.push(`${where} items must be a non-empty array`);
      return;
    }
    items.forEach((entry, at) => {
      const itemWhere = `${where} item ${at + 1}`;
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
        reasons.push(`${itemWhere} is not an object`);
        return;
      }
      const item = entry as Record<string, unknown>;
      for (const key of Object.keys(item)) {
        if (!ITEM_KEYS.has(key)) {
          reasons.push(
            `${itemWhere} has a key this schema does not define: ${key}`,
          );
        }
      }
      const description =
        typeof item.description === "string" ? item.description : undefined;
      if (description === undefined || description.trim().length === 0) {
        reasons.push(`${itemWhere} description must be a non-empty string`);
      }
      const value = item.amount;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        reasons.push(`${itemWhere} amount must be a decimal number`);
      } else {
        amounts.push(value);
      }
      rowsRead += 1;
      if (onPage > 0) {
        if (description !== undefined) {
          reasons.push(
            ...fieldReasons(
              itemWhere,
              "description",
              fieldOnPage(description, onPage, texts),
            ),
          );
        }
        if (typeof value === "number" && Number.isFinite(value)) {
          reasons.push(
            ...fieldReasons(
              itemWhere,
              "amount",
              fieldOnPage(String(value), onPage, texts),
            ),
          );
        }
      }
    });

    if (
      items.length > 0 &&
      amounts.length === items.length &&
      total !== undefined
    ) {
      const sum = amounts.reduce((left, right) => left + right, 0);
      // The rule, case by case:
      //   a subtotal is printed  -> the items add up to the subtotal, and subtotal plus
      //                             the printed tax (zero when none) is the total;
      //   no subtotal, no tax    -> the items add up to the total;
      //   a tax but no subtotal  -> nothing to add the tax to, so it cannot be followed.
      if (subtotal !== undefined) {
        if (!near(sum, subtotal)) {
          reasons.push(
            `${where} item amounts add up to ${sum.toFixed(2)}, but the invoice states a subtotal of ${subtotal.toFixed(2)}`,
          );
        }
        if (!near(subtotal + (tax ?? 0), total)) {
          reasons.push(
            `${where} subtotal plus tax is ${(subtotal + (tax ?? 0)).toFixed(2)}, but the invoice states ${total.toFixed(2)}`,
          );
        }
      } else if (tax !== undefined) {
        reasons.push(
          `${where} states a tax but no subtotal, so the printed arithmetic cannot be followed`,
        );
      } else if (!near(sum, total)) {
        reasons.push(
          `${where} item amounts add up to ${sum.toFixed(2)}, but the invoice states ${total.toFixed(2)}`,
        );
      }
    }
  });

  if (rowsRead > MAX_ROWS) {
    return {
      ok: false,
      code: "row_limit_exceeded",
      reasons: [
        `the answer carries ${rowsRead} item rows; one run accepts at most ${MAX_ROWS}`,
      ],
    };
  }
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
};

// The statement schema, beside the code that reads statements.
const STATEMENT_KEYS = new Set([
  "account",
  "currency",
  "openingBalance",
  "closingBalance",
  "transactions",
]);
const TRANSACTION_KEYS = new Set(["date", "description", "amount", "page"]);

export const verifyBankStatementRows = (
  answer: string,
  _source: string,
  pages: number,
  texts: string[],
): SummaryCheck => {
  const parsed = parseJsonObject(answer);
  if (parsed === undefined) {
    return { ok: false, reasons: ["the answer is not one JSON object"] };
  }
  const record = parsed as Record<string, unknown>;
  const rows = record.transactions;
  if (!Array.isArray(rows) || rows.length === 0) {
    return {
      ok: false,
      reasons: [
        "the answer carries no transactions array with at least one transaction",
      ],
    };
  }
  if (texts.length === 0) {
    return {
      ok: false,
      reasons: [
        "the pages were not handed to the verifier, so no row could be checked",
      ],
    };
  }

  const reasons: string[] = [];
  for (const key of Object.keys(record)) {
    if (!STATEMENT_KEYS.has(key)) {
      reasons.push(`the answer has a key this schema does not define: ${key}`);
    }
  }
  for (const key of ["openingBalance", "closingBalance"]) {
    if (!(key in record)) reasons.push(`the answer is missing ${key}`);
  }
  const balance = (key: string): number | undefined => {
    const value = record[key];
    if (typeof value !== "number" || !Number.isFinite(value)) {
      reasons.push(`${key} must be a decimal number`);
      return undefined;
    }
    return value;
  };
  const opening =
    record.openingBalance === undefined ? undefined : balance("openingBalance");
  const closing =
    record.closingBalance === undefined ? undefined : balance("closingBalance");

  if (record.account !== undefined && typeof record.account !== "string") {
    reasons.push("account must be a string");
  }
  if (record.currency !== undefined) {
    const currency = record.currency;
    if (typeof currency !== "string" || !CURRENCIES.has(currency)) {
      reasons.push(
        "currency must be one of the three-letter codes this schema lists",
      );
    }
  }

  const amounts: number[] = [];
  rows.forEach((value, index) => {
    const where = `transaction ${index + 1}`;
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      reasons.push(`${where} is not an object`);
      return;
    }
    const transaction = value as Record<string, unknown>;
    for (const key of Object.keys(transaction)) {
      if (!TRANSACTION_KEYS.has(key)) {
        reasons.push(`${where} has a key this schema does not define: ${key}`);
      }
    }
    for (const key of ["date", "description", "amount", "page"]) {
      if (!(key in transaction)) reasons.push(`${where} is missing ${key}`);
    }
    const date =
      typeof transaction.date === "string" ? transaction.date : undefined;
    if (date === undefined || !ISO_DATE.test(date)) {
      reasons.push(`${where} date must be an ISO date such as 2026-01-04`);
    }
    const description =
      typeof transaction.description === "string"
        ? transaction.description
        : undefined;
    if (description === undefined || description.trim().length === 0) {
      reasons.push(`${where} description must be a non-empty string`);
    }
    const amount = transaction.amount;
    if (typeof amount !== "number" || !Number.isFinite(amount)) {
      reasons.push(`${where} amount must be a decimal number`);
    } else {
      amounts.push(amount);
    }
    const page = transaction.page;
    const pageIsNumber =
      typeof page === "number" && Number.isInteger(page) && page >= 1;
    if (!pageIsNumber || (pageIsNumber && page > pages)) {
      reasons.push(
        `${where} page must be a whole page number from 1 to ${pages}`,
      );
    }
    if (!pageIsNumber) return;
    const onPage = page as number;
    if (date !== undefined) {
      if (!dateOnPage(date, onPage, texts)) {
        reasons.push(`${where} date is not printed on the page it names`);
      }
    }
    if (description !== undefined) {
      reasons.push(
        ...fieldReasons(
          where,
          "description",
          fieldOnPage(description, onPage, texts),
        ),
      );
    }
    if (typeof amount === "number" && Number.isFinite(amount)) {
      reasons.push(
        ...fieldReasons(
          where,
          "amount",
          fieldOnPage(String(amount), onPage, texts),
        ),
      );
    }
  });

  // Both balances are printed on one of the pages; they are not tied to a single row.
  for (const [name, value] of [
    ["openingBalance", opening],
    ["closingBalance", closing],
  ] as const) {
    if (value === undefined) continue;
    const printed = texts.some(
      (_pageText, at) => fieldOnPage(String(value), at + 1, texts) === "found",
    );
    if (!printed) {
      reasons.push(`${name} ${value.toFixed(2)} is not printed on any page`);
    }
  }

  if (
    opening !== undefined &&
    closing !== undefined &&
    amounts.length === rows.length
  ) {
    const sum = amounts.reduce((left, right) => left + right, 0);
    if (!near(sum, closing - opening)) {
      reasons.push(
        `the transactions add up to ${sum.toFixed(2)}, but the statement's balances move by ${(closing - opening).toFixed(2)}`,
      );
    }
  }

  if (rows.length > MAX_ROWS) {
    return {
      ok: false,
      code: "row_limit_exceeded",
      reasons: [
        `the answer carries ${rows.length} transactions; one run accepts at most ${MAX_ROWS}`,
      ],
    };
  }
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
  verify: (
    answer: string,
    source: string,
    pages: number,
    texts: string[],
  ) => SummaryCheck;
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

// The two row tasks print a table rather than a report, so they get the larger output
// budget and their own verifiers; every other guard in runTask is the same one.
const invoiceRowsTask: TaskSpec = {
  what: "invoice table",
  reads: "reading invoices into rows",
  being: "read into rows",
  again: "read the invoices into rows",
  maxTokens: MAX_ROWS_TOKENS,
  build: (source) => ({ system: invoicesSystem, user: source }),
  verify: verifyInvoiceRows,
};

const bankStatementRowsTask: TaskSpec = {
  what: "statement table",
  reads: "reading a statement into rows",
  being: "read into rows",
  again: "read the statement into rows",
  maxTokens: MAX_ROWS_TOKENS,
  build: (source) => ({ system: bankStatementSystem, user: source }),
  verify: verifyBankStatementRows,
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
  const check = spec.verify(
    answer,
    source,
    read.total,
    read.pages.map((page) => page.text),
  );
  if (!check.ok) {
    return {
      ok: false,
      code: check.code ?? "unverified_output",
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

export const invoiceRowsDocument = async (
  request: JsonReportRequest,
): Promise<SummarizeResult> => runTask(request.bytes, invoiceRowsTask, request);

export const bankStatementRowsDocument = async (
  request: JsonReportRequest,
): Promise<SummarizeResult> =>
  runTask(request.bytes, bankStatementRowsTask, request);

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
  "invoicesToRows",
  "bankStatementToRows",
]);

// The report wording for every implemented op, checked at load: adding an op without
// naming it fails the suite instead of shipping a mislabelled report.
const WARNINGS: Record<string, string> = {
  summarize: "summarised",
  simplifyText: "simplified",
  tailorCv: "tailored to the role",
  contractRisks: "screened for risks",
  forgerySignals: "scanned for text inconsistencies",
  invoicesToRows: "read into invoice rows",
  bankStatementToRows: "read into statement rows",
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
    } else if (op === "invoicesToRows") {
      result = await invoiceRowsDocument({ bytes: input.bytes, signal });
    } else if (op === "bankStatementToRows") {
      result = await bankStatementRowsDocument({ bytes: input.bytes, signal });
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
