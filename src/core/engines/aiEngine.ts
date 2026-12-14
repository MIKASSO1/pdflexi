// Document tasks that run on this machine: summarising, simplifying, and tailoring a CV
// to a role. Each reads the PDF's text layer with the pdf engine, hands the text to a
// local model, and refuses the answer unless it passes the checks written for that task.
// Nothing is uploaded: the only network use is the one-time download of the model
// weights, and only after the host asks the user and gets a yes.

import type { Engine, EngineResult, Order } from "../capabilities/contract.mjs";
import { readPdfText, redactPhrasesInPdf } from "./pdfEngine.ts";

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
// Table extraction prints the cells it read; redaction prints the phrases it found. Each
// gets its own output budget and its own per-run cap, and neither writes part of a result.
const MAX_TABLES_TOKENS = 4000;
export const MAX_TABLE_ROWS = 25;
export const MAX_TABLE_COLUMNS = 8;
const MAX_REDACTIONS_TOKENS = 800;
export const MAX_REDACTIONS = 100;
export const MIN_REDACTION_CHARS = 3;
// A chat answer is short by contract, and a quiz is one card per fact: both get their own
// output budget, and both are capped so a cut-off answer is refused rather than shipped.
const MAX_ANSWER_TOKENS = 400;
export const MAX_ANSWER_SENTENCES = 6;
const MAX_QUIZ_TOKENS = 6000;
export const MIN_QUIZ_CARDS = 3;
export const MAX_QUIZ_CARDS = 50;
export const DEFAULT_QUIZ_CARDS = 10;
// What the model is told to reply when the document does not answer the question. A
// refusal is a valid answer: it invents nothing, so it passes verification as it stands.
export const NOT_IN_DOCUMENT = "The document does not say.";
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
  | "column_limit_exceeded"
  | "input_mutated"
  | "input_too_long"
  | "invalid_files"
  | "invalid_pages"
  | "invalid_param"
  | "model_not_available"
  | "redact_limit_exceeded"
  | "redaction_failed"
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

const tablesSystem = [
  "You read one document and copy out the tables it prints.",
  'Reply with only a JSON object of this shape: {"tables":[{"page":1,"title":"...","columns":["Description","Qty","Amount"],"rows":[["Widget","2","25.00"]],"totals":[null,null,"25.00"]}]}.',
  "A cell is the text printed in it, copied as printed: keep the document's own thousands separator and decimal mark, and add no currency symbol.",
  "Every cell is looked for on the page the table names, and a cell that is not printed there is refused, so nothing may be paraphrased, rounded or re-typed in another notation.",
  "page is the 1-based page the table is printed on.",
  "columns are the printed headings, left to right. Do not merge cells, reorder columns, or join a value that is printed apart from the rest of the table.",
  "totals is left out, or is one entry per column: the printed total, or null for a column with no printed total. When a column's cells are all numbers they must add up to its printed total.",
  `At most ${MAX_TABLE_COLUMNS} columns and ${MAX_TABLE_ROWS} rows in one answer. If the document carries more, reply with {} rather than with part of it: a partial table would be handed on as the document.`,
  "Use only facts written in the document: no outside knowledge, no invented cell.",
].join(" ");

const redactSystem = (instructions: string) =>
  [
    "You find the phrases an owner wants blacked out in one document, following the owner's instruction.",
    `The instruction: ${instructions}`,
    'Reply with only a JSON object of this shape: {"redactions":[{"text":"...","page":1}]}.',
    "text is one phrase copied exactly as it is printed, at least three characters long, and it must be printed on the page it names; anything not printed there is refused.",
    "page is the 1-based page the phrase is printed on. Name a phrase once per page even when it is printed there more than once: the run removes every occurrence it finds.",
    "Name each phrase as one printed run. A phrase that is only part of a longer printed line is refused, because removing it would remove that line too: name the whole printed run, or leave the phrase out.",
    `At most ${MAX_REDACTIONS} phrases in one answer. If more are needed, reply with {} rather than with part of the list.`,
    "Use only text written in the document: no invented phrase, and no page that does not carry it.",
  ].join(" ");

const chatSystem = (question: string) =>
  [
    "You answer one question about one document for the person whose document it is.",
    `The question: ${question}`,
    `Reply with one answer of at most ${MAX_ANSWER_SENTENCES} sentences, in the same language as the document.`,
    "Answer only from the text printed in the document: no outside knowledge, no invented name, number or date.",
    "Quote the passage you answer from, word for word between double quotes; a passage that is not printed in the document is refused, and an answer that quotes nothing is refused.",
    `If the document does not answer the question, reply with exactly: ${NOT_IN_DOCUMENT}`,
  ].join(" ");

const quizSystem = (count: number) =>
  [
    "You turn one document into study cards for the person whose document it is.",
    `Write up to ${count} cards, and no fewer than ${MIN_QUIZ_CARDS}.`,
    'Reply with only a JSON object of this shape: {"cards":[{"question":"...","answer":"...","page":1,"quote":"..."}]}.',
    "question is one question the document answers, ending in a question mark, and no two cards ask the same question.",
    "answer is the short answer the document gives, in the same language as the document, and it states no number or date the document does not contain.",
    "quote is the run of words the card is built on, copied exactly as printed, at least three words long, and page is the 1-based page that run is printed on; a quote not printed on the page it names is refused.",
    `At most ${MAX_QUIZ_CARDS} cards in one answer. If fewer facts are printed, reply with fewer cards rather than with cards the document does not support.`,
    "Use only text written in the document: no invented card, no outside knowledge.",
  ].join(" ");

// --- comparing contracts and splitting by content (batch 6) ----------------

export const MIN_COMPARE_DIFFERENCES = 1;
export const MAX_COMPARE_DIFFERENCES = 40;
export const MIN_SPLIT_PARTS = 2;
export const MAX_SPLIT_PARTS = 20;
// One comparison prompt carries up to five documents, so the cap is on the text
// taken together; a document is never cut to fit, the run is refused instead.
export const MAX_COMPARE_CHARS = 24_000;
const MAX_COMPARE_TOKENS = 6000;
const MAX_SPLIT_TOKENS = 4000;

const compareSystem = (count: number) =>
  [
    "You compare the printed terms of two to five documents for the person whose documents they are.",
    `Name at least one difference, and at most ${count}: a clause one document has and another does not, or a term the documents print differently.`,
    'Reply with only a JSON object of this shape: {"differences":[{"document":1,"quote":"...","topic":"..."}]}.',
    "document is the 1-based number of the file the quote is printed in, under the labels the request gives.",
    "quote is the clause copied word for word from that file, at least three words long; a quote not printed in the file it names is refused.",
    "topic is one short sentence naming what differs, and it states no number or date the documents do not contain.",
    "Use only facts written in the documents: no outside knowledge, no invented clause.",
  ].join(" ");

const splitSystem = (count: number) =>
  [
    "You mark out where one document should be split so that each part holds one topic.",
    `Name ${MIN_SPLIT_PARTS} to ${count} parts, in the order the document prints them.`,
    'Reply with only a JSON object of this shape: {"parts":[{"title":"...","from":1,"to":3,"quote":"..."}]}.',
    "from and to are the 1-based first and last page of the part; the parts must cover the document from its first page to its last, with no page in two parts and no page skipped.",
    "quote is a run of words printed on the part's first page that shows what the part is about, copied word for word and at least three words long; a quote not printed on that page is refused.",
    "title is one short sentence naming the part's topic, and it states no number or date the document does not contain.",
    "Use only facts written in the document: no outside knowledge, no invented part.",
  ].join(" ");

// --- filling a form and translating with layout (batch 7) -------------------

export const MIN_FORM_FIELDS = 1;
export const MAX_FORM_FIELDS = 40;
export const MAX_FIELD_NAME_CHARS = 100;
export const MAX_FIELD_VALUE_CHARS = 200;
export const MAX_TRANSLATION_BLOCKS = 200;
const MAX_FORM_TOKENS = 2000;
const MAX_TRANSLATE_TOKENS = 6000;

// The model never writes a field value: the person supplies values, and the model
// only finds where each named field is printed. A name it cannot place is refused,
// because a value written against a guessed field is worse than no form at all.
const formSystem = (count: number) =>
  [
    "You find where the named fields are printed on one form so they can be filled.",
    `The request names ${count} field${count === 1 ? "" : "s"}; every one must be placed.`,
    'Reply with only a JSON object of this shape: {"fields":[{"name":"...","page":1,"label":"..."}]}.',
    "name is copied exactly from the request.",
    "page is the 1-based number of the page the field is printed on.",
    "label is the words printed next to that field, copied word for word from that page and at least one word long; a label not printed there is refused.",
    "If a named field is not printed anywhere in the form, leave it out rather than guessing; the run will say it could not be placed.",
    "You never write a value into the form and you invent nothing.",
  ].join(" ");

const translateSystem = (language: string) =>
  [
    `You translate the printed text of one document into the language with the tag ${language}, keeping its layout.`,
    'Reply with only a JSON object of this shape: {"blocks":[{"page":1,"quote":"...","translation":"..."}]}.',
    "quote is a run of words copied word for word from the page it names, at least three words long; a quote not printed on that page is refused.",
    "translation is that run in the target language, with the layout's line breaks kept.",
    "Every number, date, amount, name and reference in the translation is the same one the source run prints; translating a number is refused.",
    "Name at least one block on every page that has text, so no page is dropped from the translation.",
    "Use only what the document prints: no outside knowledge, no added sentence.",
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

// A table answer is proved cell by cell: each cell must be printed on the page its table
// names, and a printed total must be the sum of the numeric cells above it. The order of the
// columns and whether two cells were printed as one are not proved: the reader hands back
// text without its column lines, so neither claim is made by this build.
const TABLE_KEYS = new Set(["page", "title", "columns", "rows", "totals"]);

export const verifyTableReport = (
  answer: string,
  _source: string,
  pages: number,
  texts: string[],
): SummaryCheck => {
  const parsed = parseJsonObject(answer);
  if (parsed === undefined || typeof parsed !== "object" || parsed === null) {
    return { ok: false, reasons: ["the answer is not one JSON object"] };
  }
  const tables = (parsed as Record<string, unknown>).tables;
  if (!Array.isArray(tables) || tables.length === 0) {
    return {
      ok: false,
      reasons: ["the answer carries no tables array with at least one table"],
    };
  }
  if (texts.length === 0) {
    return {
      ok: false,
      reasons: [
        "the pages were not handed to the verifier, so no cell could be checked",
      ],
    };
  }

  const reasons: string[] = [];
  let rowsRead = 0;
  let columnsRead = 0;

  tables.forEach((value, index) => {
    const where = `table ${index + 1}`;
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      reasons.push(`${where} is not an object`);
      return;
    }
    const table = value as Record<string, unknown>;
    for (const key of Object.keys(table)) {
      if (!TABLE_KEYS.has(key)) {
        reasons.push(`${where} has a key this schema does not define: ${key}`);
      }
    }
    for (const key of ["page", "columns", "rows"]) {
      if (!(key in table)) reasons.push(`${where} is missing ${key}`);
    }
    const page = table.page;
    const pageIsNumber =
      typeof page === "number" && Number.isInteger(page) && page >= 1;
    if (!pageIsNumber || (pageIsNumber && page > pages)) {
      reasons.push(
        `${where} page must be a whole page number from 1 to ${pages}`,
      );
    }
    const onPage = pageIsNumber ? (page as number) : 0;
    if (onPage > 0 && texts[onPage - 1] === undefined) {
      reasons.push(
        `${where} names page ${onPage}, which was not read in this run`,
      );
      return;
    }

    const columns = table.columns;
    if (!Array.isArray(columns) || columns.length === 0) {
      reasons.push(`${where} columns must be a non-empty array`);
      return;
    }
    columnsRead = Math.max(columnsRead, columns.length);
    if (columns.length > MAX_TABLE_COLUMNS) {
      reasons.push(
        `${where} carries ${columns.length} columns; one run accepts at most ${MAX_TABLE_COLUMNS}`,
      );
      return;
    }
    const headings: string[] = [];
    columns.forEach((column, at) => {
      const heading = `column ${at + 1} of ${where}`;
      if (typeof column !== "string" || column.trim().length === 0) {
        reasons.push(`${heading} must be a non-empty string`);
        return;
      }
      headings.push(column);
      if (onPage > 0) {
        reasons.push(
          ...fieldReasons(
            heading,
            "heading",
            fieldOnPage(column, onPage, texts),
          ),
        );
      }
    });

    const rows = table.rows;
    if (!Array.isArray(rows) || rows.length === 0) {
      reasons.push(`${where} rows must be a non-empty array`);
      return;
    }
    rowsRead += rows.length;
    if (rowsRead > MAX_TABLE_ROWS) return;

    const sums: number[][] = headings.map(() => []);
    rows.forEach((row, at) => {
      const rowWhere = `row ${at + 1} of ${where}`;
      if (!Array.isArray(row)) {
        reasons.push(`${rowWhere} is not an array of cells`);
        return;
      }
      if (row.length !== headings.length) {
        reasons.push(
          `${rowWhere} carries ${row.length} cells for ${headings.length} columns`,
        );
        return;
      }
      row.forEach((cell, column) => {
        const cellWhere = `cell ${column + 1} of ${rowWhere}`;
        if (typeof cell !== "string" && typeof cell !== "number") {
          reasons.push(`${cellWhere} must be text or a number`);
          return;
        }
        const printed = typeof cell === "number" ? String(cell) : cell;
        if (printed.trim().length === 0) {
          reasons.push(
            `${cellWhere} is empty; this schema has no empty cell, so an empty one is refused rather than guessed`,
          );
          return;
        }
        if (onPage > 0) {
          reasons.push(
            ...fieldReasons(
              cellWhere,
              "cell",
              fieldOnPage(printed, onPage, texts),
            ),
          );
        }
        if (typeof cell === "number" && Number.isFinite(cell)) {
          sums[column].push(cell);
        }
      });
    });

    const totals = table.totals;
    if (totals === undefined) return;
    if (!Array.isArray(totals) || totals.length !== headings.length) {
      reasons.push(`${where} totals must carry one entry per column`);
      return;
    }
    totals.forEach((total, column) => {
      if (total === null) return;
      if (typeof total !== "number" || !Number.isFinite(total)) {
        reasons.push(
          `total ${column + 1} of ${where} must be a number or null`,
        );
        return;
      }
      if (onPage > 0) {
        reasons.push(
          ...fieldReasons(
            where,
            `total ${column + 1}`,
            fieldOnPage(String(total), onPage, texts),
          ),
        );
      }
      const cells = sums[column];
      if (cells.length !== rows.length) return;
      const sum = cells.reduce((left, right) => left + right, 0);
      if (!near(sum, total)) {
        reasons.push(
          `${where} column ${column + 1} adds up to ${sum.toFixed(2)}, but the table prints a total of ${total.toFixed(2)}`,
        );
      }
    });
  });

  if (columnsRead > MAX_TABLE_COLUMNS) {
    return {
      ok: false,
      code: "column_limit_exceeded",
      reasons: [
        `the answer carries ${columnsRead} columns in one table; one run accepts at most ${MAX_TABLE_COLUMNS}`,
      ],
    };
  }
  if (rowsRead > MAX_TABLE_ROWS) {
    return {
      ok: false,
      code: "row_limit_exceeded",
      reasons: [
        `the answer carries ${rowsRead} rows; one run accepts at most ${MAX_TABLE_ROWS}`,
      ],
    };
  }
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
};

// A redaction answer is proved phrase by phrase: every phrase is printed on the page it
// names, it is long enough to be a phrase, and the list is short enough to bind. The
// rectangles, the cut-out and the read-back check happen in the pdf engine afterwards.
const REDACTION_KEYS = new Set(["text", "page"]);

export const verifyRedactionPlan = (
  answer: string,
  _source: string,
  pages: number,
  texts: string[],
): SummaryCheck => {
  const parsed = parseJsonObject(answer);
  if (parsed === undefined || typeof parsed !== "object" || parsed === null) {
    return { ok: false, reasons: ["the answer is not one JSON object"] };
  }
  const redactions = (parsed as Record<string, unknown>).redactions;
  if (!Array.isArray(redactions) || redactions.length === 0) {
    return {
      ok: false,
      reasons: [
        "the answer carries no redactions array with at least one phrase, so nothing can be blacked out",
      ],
    };
  }
  if (redactions.length > MAX_REDACTIONS) {
    return {
      ok: false,
      code: "redact_limit_exceeded",
      reasons: [
        `the answer carries ${redactions.length} phrases; one run accepts at most ${MAX_REDACTIONS}`,
      ],
    };
  }
  const reasons: string[] = [];
  const seen = new Set<string>();
  redactions.forEach((value, index) => {
    const where = `phrase ${index + 1}`;
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      reasons.push(`${where} is not an object`);
      return;
    }
    const entry = value as Record<string, unknown>;
    for (const key of Object.keys(entry)) {
      if (!REDACTION_KEYS.has(key)) {
        reasons.push(`${where} has a key this schema does not define: ${key}`);
      }
    }
    if (typeof entry.text !== "string") {
      reasons.push(`${where} text must be a string`);
      return;
    }
    const text = entry.text.replace(/\s+/g, " ").trim();
    if (text.length < MIN_REDACTION_CHARS) {
      reasons.push(
        `${where} "${text}" is shorter than the ${MIN_REDACTION_CHARS} characters a phrase needs`,
      );
      return;
    }
    const page = entry.page;
    if (
      typeof page !== "number" ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > pages
    ) {
      reasons.push(
        `${where} page must be a whole page number from 1 to ${pages}`,
      );
      return;
    }
    if (texts[page - 1] === undefined) {
      reasons.push(
        `${where} names page ${page}, which was not read in this run`,
      );
      return;
    }
    const match = fieldOnPage(text, page, texts);
    if (match === "missing") {
      reasons.push(
        `${where} "${text.slice(0, 60)}" is not printed on page ${page}`,
      );
    } else if (match === "ambiguous") {
      reasons.push(
        `${where} "${text.slice(0, 60)}" matches a number whose separators read two ways, so it cannot be told apart from another text`,
      );
    }
    const key = `${page}\u0000${text}`;
    if (seen.has(key)) {
      reasons.push(`${where} repeats a phrase already named on page ${page}`);
    }
    seen.add(key);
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

// One answer to one question, checked the only way a single model can be checked: it
// must quote the document, and the quote must be printed there. The sentences around the
// quote may paraphrase — a question "how much?" needs "the rent is 1,200" — so the
// paraphrase is held to the document's vocabulary and numbers rather than to a run of
// three words. A refusal, and only the exact refusal the prompt asks for, invents
// nothing and passes as it stands.
export const verifyChatAnswer = (
  answer: string,
  source: string,
  pages: number,
  texts?: string[],
): SummaryCheck => {
  if (pages < 1) return { ok: false, reasons: ["the document has no pages"] };
  const text = normalizeText(answer);
  if (text.length === 0)
    return { ok: false, reasons: ["the model returned no answer"] };
  if (text.toLowerCase() === NOT_IN_DOCUMENT.toLowerCase()) return { ok: true };

  const reasons: string[] = [];
  const sentences = sentencesOf(text);
  if (sentences.length > MAX_ANSWER_SENTENCES) {
    reasons.push(
      `the answer has ${sentences.length} sentences; one answer is at most ${MAX_ANSWER_SENTENCES}`,
    );
  }
  reasons.push(
    ...sentenceReasons(sentences, source, { quote: false, months: true }),
  );

  const quotes = [...text.matchAll(/"([^"]+)"|“([^”]+)”/g)].map(
    (match) => match[1] ?? match[2],
  );
  if (quotes.length === 0) {
    reasons.push(
      "the answer quotes no passage, so it cannot be tied to the document",
    );
  }
  for (const quote of quotes) {
    const printedSomewhere =
      quoteIsVerbatim(quote, source) ||
      (texts ?? []).some(
        (page) => page !== undefined && quoteIsVerbatim(quote, page),
      );
    if (!printedSomewhere) {
      reasons.push(
        `the quoted passage "${quote}" is not printed in the document`,
      );
    }
  }

  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
};

const QUIZ_CARD_KEYS = ["answer", "page", "question", "quote"] as const;

// A card is a claim about one printed page: the question must end in a question mark, the
// answer must invent no number or date, and the quote must be printed on the page the card
// names. The quote is compared against that page alone, so a card that lifts a run from
// page 4 and calls it page 1 is refused even though the run exists in the file.
export const verifyQuizReport = (
  answer: string,
  source: string,
  pages: number,
  texts?: string[],
  count: number = DEFAULT_QUIZ_CARDS,
): SummaryCheck => {
  if (pages < 1) return { ok: false, reasons: ["the document has no pages"] };
  if (texts === undefined) {
    return {
      ok: false,
      reasons: [
        "the pages were not handed over, so no card can be tied to one",
      ],
    };
  }
  const parsed = parseJsonObject(answer);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reasons: ["the answer is not a JSON object"] };
  }
  const cards = (parsed as { cards?: unknown }).cards;
  if (!Array.isArray(cards)) {
    return { ok: false, reasons: ["the answer has no cards list"] };
  }

  const reasons: string[] = [];
  const wanted = Math.min(count, MAX_QUIZ_CARDS);
  if (cards.length < MIN_QUIZ_CARDS) {
    reasons.push(
      `the quiz has ${cards.length} card${cards.length === 1 ? "" : "s"}; ${MIN_QUIZ_CARDS} are required`,
    );
  }
  if (cards.length > wanted) {
    reasons.push(
      `the quiz has ${cards.length} cards; at most ${wanted} were asked for`,
    );
  }

  const seen = new Set<string>();
  cards.forEach((raw, index) => {
    const position = `card ${index + 1}`;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      reasons.push(`${position} is not an object`);
      return;
    }
    const card = raw as Record<string, unknown>;
    const keys = Object.keys(card).sort();
    if (keys.join(",") !== QUIZ_CARD_KEYS.join(",")) {
      reasons.push(
        `${position} has the fields ${keys.join(", ")}; a card has exactly ${QUIZ_CARD_KEYS.join(", ")}`,
      );
      return;
    }

    const question =
      typeof card.question === "string" ? normalizeText(card.question) : "";
    if (!/[?؟]$/.test(question)) {
      reasons.push(
        `${position} is not a question: it does not end in a question mark`,
      );
    }
    const questionKey = question.toLowerCase();
    if (questionKey.length > 0) {
      if (seen.has(questionKey))
        reasons.push(`${position} repeats an earlier question`);
      seen.add(questionKey);
    }

    const cardAnswer =
      typeof card.answer === "string" ? normalizeText(card.answer) : "";
    if (cardAnswer.length === 0) {
      reasons.push(`${position} has no answer`);
    } else {
      reasons.push(
        ...sentenceReasons([cardAnswer], source, {
          quote: false,
          months: true,
        }).map((reason) => `${position}: ${reason}`),
      );
    }

    const page = card.page;
    if (
      typeof page !== "number" ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > pages
    ) {
      reasons.push(
        `${position} names page ${String(page)}, which is not a page of this document`,
      );
    } else {
      const printed = texts[page - 1];
      const quote = typeof card.quote === "string" ? card.quote : "";
      if (printed === undefined) {
        reasons.push(`${position} names page ${page}, which was not read`);
      } else if (!quoteIsVerbatim(quote, printed)) {
        reasons.push(
          `${position} quotes "${quote}", which is not printed on page ${page}`,
        );
      }
    }
  });

  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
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
  pages?: number[];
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

// Tables and redaction name pages in their answers, so they can be asked to read a chosen
// set of pages. Reading a chosen set is not reading part of a document: the answer is only
// about those pages, and every page it names must be one of them.
const tablesTask = (pages?: number[]): TaskSpec => ({
  what: "table report",
  reads: "reading tables",
  being: "read into tables",
  again: "read the tables",
  maxTokens: MAX_TABLES_TOKENS,
  pages,
  build: (source) => ({ system: tablesSystem, user: source }),
  verify: verifyTableReport,
});

const redactionTask = (instructions: string, pages?: number[]): TaskSpec => ({
  what: "redaction plan",
  reads: "finding phrases to redact",
  being: "searched for phrases to redact",
  again: "look for the phrases to redact",
  maxTokens: MAX_REDACTIONS_TOKENS,
  pages,
  build: (source) => ({
    system: redactSystem(instructions),
    user: `Document text:\n${source}`,
  }),
  verify: verifyRedactionPlan,
});

const chatTask = (question: string): TaskSpec => ({
  what: "answer",
  reads: "answering questions from",
  being: "read for an answer",
  again: "ask the question again",
  maxTokens: MAX_ANSWER_TOKENS,
  build: (source) => ({
    system: chatSystem(question),
    user: `Document text:\n${source}`,
  }),
  verify: verifyChatAnswer,
});

const quizTask = (count: number): TaskSpec => ({
  what: "quiz",
  reads: "writing study cards from",
  being: "turned into study cards",
  again: "write study cards from it",
  maxTokens: MAX_QUIZ_TOKENS,
  build: (source) => ({
    system: quizSystem(count),
    user: `Document text:\n${source}`,
  }),
  verify: (answer, source, pages, texts) =>
    verifyQuizReport(answer, source, pages, texts, count),
});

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
    pages: spec.pages,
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
  // The verifier indexes by page number, so a chosen page set is handed over page-aligned:
  // a page that was not read stays undefined and a phrase that names it is refused.
  const textByPage: string[] = new Array(read.total).fill(undefined);
  for (const page of read.pages) textByPage[page.number - 1] = page.text;
  const check = spec.verify(answer, source, read.total, textByPage);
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

export type ChatRequest = {
  bytes: Uint8Array;
  question: string;
  signal?: AbortSignal;
  generator?: AiGenerator;
};

export type QuizRequest = {
  bytes: Uint8Array;
  count?: number;
  signal?: AbortSignal;
  generator?: AiGenerator;
};

// Both of these run the same path as every other ai task: read the pages, ask once, verify
// the answer against those pages, and deliver nothing unless it passes. The question and
// the card count are validated here as well as in the contract, because a caller can reach
// the engine without going through the menu.
export const chatPdfDocument = async (
  request: ChatRequest,
): Promise<SummarizeResult> => {
  const question = request.question.trim();
  if (question.length < 2 || question.length > 500) {
    return {
      ok: false,
      code: "invalid_param",
      message: "a question must be 2 to 500 characters",
    };
  }
  return runTask(request.bytes, chatTask(question), request);
};

export const generateQuizDocument = async (
  request: QuizRequest,
): Promise<SummarizeResult> => {
  const count = request.count ?? DEFAULT_QUIZ_CARDS;
  if (
    !Number.isInteger(count) ||
    count < MIN_QUIZ_CARDS ||
    count > MAX_QUIZ_CARDS
  ) {
    return {
      ok: false,
      code: "invalid_param",
      message: `count must be a whole number from ${MIN_QUIZ_CARDS} to ${MAX_QUIZ_CARDS}`,
    };
  }
  return runTask(request.bytes, quizTask(count), request);
};

// --- Batch 6: comparing contracts and splitting by content -----------------

export type CompareDifference = {
  document: number;
  quote: string;
  topic: string;
};
export type CompareReport = { differences: CompareDifference[] };
export type SplitPart = {
  title: string;
  from: number;
  to: number;
  quote: string;
};
export type SplitPlan = { parts: SplitPart[] };

// One place for the two facts every local run shares: the model comes from the
// host's consent hook or from this machine, and the refusal message names it once.
const modelForRun = async (request: {
  signal?: AbortSignal;
  generator?: AiGenerator;
}) =>
  request.generator !== undefined
    ? ({ ok: true, generator: request.generator } as const)
    : await loadLocalGenerator(request.signal);

const modelUnavailable = (reason: string): string =>
  `${reason}. Lixy Mini is ${LIXY_MINI.id} (${LIXY_MINI.parameters}, ${LIXY_MINI.license}, about ${modelSize}), loaded once and then kept on this machine. The documents are never uploaded`;

export type CompareRequest = {
  files: { name?: string; bytes: Uint8Array }[];
  signal?: AbortSignal;
  generator?: AiGenerator;
};

const hasExactKeys = (
  entry: Record<string, unknown>,
  keys: string[],
): boolean => {
  const present = Object.keys(entry).sort();
  const wanted = [...keys].sort();
  return (
    present.length === wanted.length &&
    wanted.every((key, index) => present[index] === key)
  );
};

// Every difference must quote the document it names, the quote must be printed
// there, and the topic must be built from the documents' own words. A report the
// documents do not support is refused whole, not trimmed.
export const verifyCompareDifferences = (
  answer: string,
  sources: string[],
): SummaryCheck => {
  const parsed = parseJsonObject(answer);
  if (
    parsed === undefined ||
    typeof parsed !== "object" ||
    parsed === null ||
    !Array.isArray((parsed as CompareReport).differences)
  ) {
    return { ok: false, reasons: ["the answer is not a differences report"] };
  }
  const differences = (parsed as CompareReport).differences;
  const reasons: string[] = [];
  if (differences.length < MIN_COMPARE_DIFFERENCES) {
    reasons.push(
      `the report names no difference, and at least ${MIN_COMPARE_DIFFERENCES} ${MIN_COMPARE_DIFFERENCES === 1 ? "is" : "are"} required`,
    );
  }
  if (differences.length > MAX_COMPARE_DIFFERENCES) {
    reasons.push(
      `the report names ${differences.length} differences; at most ${MAX_COMPARE_DIFFERENCES} are allowed`,
    );
  }
  const combined = sources.join("\n");
  const seen = new Set<string>();
  differences.forEach((entry, index) => {
    const position = `difference ${index + 1}`;
    if (
      typeof entry !== "object" ||
      entry === null ||
      !hasExactKeys(entry as Record<string, unknown>, [
        "document",
        "quote",
        "topic",
      ])
    ) {
      reasons.push(
        `${position} carries fields other than document, quote and topic`,
      );
      return;
    }
    const { document, quote, topic } = entry as CompareDifference;
    if (
      typeof document !== "number" ||
      !Number.isInteger(document) ||
      document < 1 ||
      document > sources.length
    ) {
      reasons.push(
        `${position} names document ${String(document)}, and the run compared ${sources.length}`,
      );
      return;
    }
    if (
      typeof quote !== "string" ||
      !quoteIsVerbatim(quote, sources[document - 1])
    ) {
      reasons.push(
        `${position} quotes words document ${document} does not print`,
      );
    }
    if (typeof topic !== "string" || topic.trim().length === 0) {
      reasons.push(`${position} has no topic`);
    } else {
      for (const reason of sentenceReasons([topic], combined, {
        quote: false,
        months: true,
      })) {
        reasons.push(`${position}: ${reason}`);
      }
      const key = `${document}|${normalizeText(topic).toLowerCase()}`;
      if (seen.has(key)) {
        reasons.push(`${position} repeats a difference already named`);
      }
      seen.add(key);
    }
  });
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
};

export const verifySplitPlan = (
  answer: string,
  source: string,
  pages: number,
  textByPage: string[],
): SummaryCheck => {
  const parsed = parseJsonObject(answer);
  if (
    parsed === undefined ||
    typeof parsed !== "object" ||
    parsed === null ||
    !Array.isArray((parsed as SplitPlan).parts)
  ) {
    return { ok: false, reasons: ["the answer is not a split plan"] };
  }
  const parts = (parsed as SplitPlan).parts;
  const reasons: string[] = [];
  if (parts.length < MIN_SPLIT_PARTS) {
    reasons.push(
      `the plan names ${parts.length} part${parts.length === 1 ? "" : "s"}; at least ${MIN_SPLIT_PARTS} are required`,
    );
  }
  if (parts.length > MAX_SPLIT_PARTS) {
    reasons.push(
      `the plan names ${parts.length} parts; at most ${MAX_SPLIT_PARTS} are allowed`,
    );
  }
  let previousTo = 0;
  parts.forEach((entry, index) => {
    const position = `part ${index + 1}`;
    if (
      typeof entry !== "object" ||
      entry === null ||
      !hasExactKeys(entry as Record<string, unknown>, [
        "from",
        "quote",
        "title",
        "to",
      ])
    ) {
      reasons.push(
        `${position} carries fields other than title, from, to and quote`,
      );
      return;
    }
    const { from, to, quote, title } = entry as SplitPart;
    let pagesValid = true;
    for (const [name, value] of [
      ["from", from],
      ["to", to],
    ] as const) {
      if (typeof value !== "number" || !Number.isInteger(value)) {
        reasons.push(
          `${position} has a ${name} that is not a whole page number`,
        );
        pagesValid = false;
      }
    }
    if (!pagesValid) {
      return;
    }
    if (
      typeof from !== "number" ||
      typeof to !== "number" ||
      from < 1 ||
      to > pages ||
      from > to
    ) {
      reasons.push(
        `${position} runs from ${String(from)} to ${String(to)}, and the document has ${pages} pages`,
      );
      return;
    }
    if (from <= previousTo) {
      reasons.push(
        `${position} starts on page ${from}, which an earlier part already covers`,
      );
    } else if (from !== previousTo + 1) {
      reasons.push(`${position} skips page ${previousTo + 1}`);
    }
    previousTo = to;
    const pageText = textByPage[from - 1];
    if (pageText === undefined) {
      reasons.push(`${position} names page ${from}, which was not read`);
    } else if (typeof quote !== "string" || !quoteIsVerbatim(quote, pageText)) {
      reasons.push(`${position} quotes words page ${from} does not print`);
    }
    if (typeof title !== "string" || title.trim().length === 0) {
      reasons.push(`${position} has no title`);
    } else {
      for (const reason of sentenceReasons([title], source, {
        quote: false,
        months: true,
      })) {
        reasons.push(`${position}: ${reason}`);
      }
    }
  });
  if (previousTo !== pages && previousTo > 0) {
    reasons.push(
      `the plan stops on page ${previousTo}; the document has ${pages} pages, and a split that drops pages would pass off part of the document as the whole`,
    );
  }
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
};

const splitTask = (count: number): TaskSpec => ({
  what: "split plan",
  reads: "splitting",
  being: "split",
  again: "split it",
  maxTokens: MAX_SPLIT_TOKENS,
  build: (source) => ({ system: splitSystem(count), user: source }),
  verify: (answer, source, pages, textByPage) =>
    verifySplitPlan(answer, source, pages, textByPage),
});

export const smartSplitDocument = async (
  request: JsonReportRequest,
): Promise<SummarizeResult> =>
  runTask(request.bytes, splitTask(MAX_SPLIT_PARTS), request);

// One prompt carries every document, labelled Document 1..N, and one answer is
// verified against each named file. The per-file checks mirror runTask: read from
// a copy, refuse a truncated read, refuse an empty text layer, and refuse any
// document whose text would not fit.
export const compareContractsDocument = async (
  request: CompareRequest,
): Promise<SummarizeResult> => {
  const { signal } = request;
  const files = request.files;
  const parts: { name: string; text: string; pages: number }[] = [];
  const before = files.map((file) => fnv1a(file.bytes));
  for (const file of files) {
    const read = await readPdfText(file.bytes.slice(), {
      limit: MAX_PAGES,
      what: "comparison",
    });
    if (!read.ok) return { ok: false, code: read.code, message: read.message };
    if (read.truncated) {
      return {
        ok: false,
        code: "too_many_pages",
        message: `${file.name ?? "a document"} has ${read.total} pages; a comparison reads at most ${MAX_PAGES}, and a comparison of part of a document would be passed off as a comparison of the document`,
      };
    }
    const text = read.pages
      .map((page) => page.text)
      .filter((pageText) => pageText.length > 0)
      .join("\n")
      .trim();
    if (text.length === 0) {
      return {
        ok: false,
        code: "unreadable_pdf",
        message: `${file.name ?? "one document"} has no readable text layer (a scan has none); OCR it first, then compare again`,
      };
    }
    if (text.length > MAX_SOURCE_CHARS) {
      return {
        ok: false,
        code: "input_too_long",
        message: `the text of ${file.name ?? "one document"} is ${text.length} characters; this build accepts at most ${MAX_SOURCE_CHARS} per document, and it does not cut a document to fit`,
      };
    }
    parts.push({ name: file.name ?? "document.pdf", text, pages: read.total });
  }
  const combined = parts.reduce((total, part) => total + part.text.length, 0);
  if (combined > MAX_COMPARE_CHARS) {
    return {
      ok: false,
      code: "input_too_long",
      message: `the documents' text together is ${combined} characters; a comparison carries at most ${MAX_COMPARE_CHARS} in one prompt, and it does not cut a document to fit`,
    };
  }
  if (signal?.aborted) {
    return { ok: false, code: "aborted", message: "the run was cancelled" };
  }
  const model = await modelForRun(request);
  if (!model.ok) {
    return {
      ok: false,
      code: "model_not_available",
      message: modelUnavailable(model.reason),
    };
  }
  const user = parts
    .map((part, index) => `Document ${index + 1} — ${part.name}:\n${part.text}`)
    .join("\n\n");
  let raw: string;
  try {
    raw = await model.generator(
      {
        model: { id: LIXY_MINI.id },
        system: compareSystem(MAX_COMPARE_DIFFERENCES),
        user,
        maxTokens: MAX_COMPARE_TOKENS,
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
      message: `the local model stopped before it answered (${detail}), so no comparison was written`,
    };
  }
  for (const [index, file] of files.entries()) {
    if (fnv1a(file.bytes) !== before[index]) {
      return {
        ok: false,
        code: "input_mutated",
        message: `an input file changed while it was being compared, so the comparison was thrown away`,
      };
    }
  }
  const answer = normalizeText(raw);
  const check = verifyCompareDifferences(
    answer,
    parts.map((part) => part.text),
  );
  if (!check.ok) {
    return {
      ok: false,
      code: check.code ?? "unverified_output",
      message: `the comparison failed verification: ${check.reasons.join("; ")}`,
    };
  }
  return {
    ok: true,
    text: answer,
    pages: parts.reduce((total, part) => total + part.pages, 0),
    characters: combined,
    model: LIXY_MINI.id,
  };
};

// --- batch 7: filling a form and translating with layout --------------------

export type FormPlacement = { name: string; page: number; label: string };
export type FormPlan = { fields: FormPlacement[] };
export type FilledField = {
  name: string;
  value: string;
  page: number;
  label: string;
};
export type FillFormReport = { fields: FilledField[] };
export type TranslationBlock = {
  page: number;
  quote: string;
  translation: string;
};
export type TranslationPlan = { blocks: TranslationBlock[] };

export type FormRequest = {
  bytes: Uint8Array;
  fields: { name: string; value: string }[];
  signal?: AbortSignal;
  generator?: AiGenerator;
};

export type TranslateRequest = {
  bytes: Uint8Array;
  targetLanguage: string;
  signal?: AbortSignal;
  generator?: AiGenerator;
};

export const LANGUAGE_TAG = /^[a-z]{2}(-[A-Za-z]{2,4})?$/;

// The requested fields, read the same way the engine will hand them to the model:
// plain names of bounded length and values the person supplied, never the model's.
export const readFieldValues = (
  value: unknown,
):
  | { ok: true; fields: { name: string; value: string }[] }
  | { ok: false; message: string } => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {
      ok: false,
      message: "fields must be an object of field names and values",
    };
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length < MIN_FORM_FIELDS || entries.length > MAX_FORM_FIELDS) {
    return {
      ok: false,
      message: `fields must carry ${MIN_FORM_FIELDS}-${MAX_FORM_FIELDS} entries`,
    };
  }
  const fields: { name: string; value: string }[] = [];
  for (const [name, raw] of entries) {
    const trimmed = name.trim();
    if (trimmed.length === 0 || name.length > MAX_FIELD_NAME_CHARS) {
      return {
        ok: false,
        message: `a field name must be 1-${MAX_FIELD_NAME_CHARS} characters`,
      };
    }
    if (typeof raw !== "string" && typeof raw !== "number") {
      return {
        ok: false,
        message: `the value of ${trimmed} must be text or a number`,
      };
    }
    const text = String(raw);
    if (text.length > MAX_FIELD_VALUE_CHARS) {
      return {
        ok: false,
        message: `the value of ${trimmed} is ${text.length} characters; at most ${MAX_FIELD_VALUE_CHARS} are accepted`,
      };
    }
    fields.push({ name: trimmed, value: text });
  }
  return { ok: true, fields };
};

// A form label is one or two printed words, so it is checked with its own rule
// rather than the three-word quote rule the report tasks use.
const labelIsPrinted = (label: string, source: string): boolean => {
  const wanted = normalizeText(label).toLowerCase();
  return (
    wordsOf(wanted).length >= 1 &&
    normalizeText(source).toLowerCase().includes(wanted)
  );
};

// Every named field must be placed exactly once, and the label it points at must
// be printed on the page it names. The values in the report are the caller's own.
export const verifyFormPlan = (
  answer: string,
  names: string[],
  textByPage: string[],
): SummaryCheck => {
  const parsed = parseJsonObject(answer);
  if (
    parsed === undefined ||
    typeof parsed !== "object" ||
    parsed === null ||
    !Array.isArray((parsed as FormPlan).fields)
  ) {
    return { ok: false, reasons: ["the answer is not a form plan"] };
  }
  const placements = (parsed as FormPlan).fields;
  const reasons: string[] = [];
  if (placements.length > MAX_FORM_FIELDS) {
    reasons.push(
      `the plan places ${placements.length} fields; at most ${MAX_FORM_FIELDS} are allowed`,
    );
  }
  const wanted = new Map(
    names.map((name) => [normalizeText(name).toLowerCase(), name]),
  );
  const placed = new Map<string, number>();
  placements.forEach((entry, index) => {
    const position = `placement ${index + 1}`;
    if (
      typeof entry !== "object" ||
      entry === null ||
      !hasExactKeys(entry as Record<string, unknown>, ["name", "page", "label"])
    ) {
      reasons.push(
        `${position} carries fields other than name, page and label`,
      );
      return;
    }
    const { name, page, label } = entry as FormPlacement;
    if (
      typeof name !== "string" ||
      !wanted.has(normalizeText(name).toLowerCase())
    ) {
      reasons.push(
        `${position} places ${String(name)}, which was not a requested field`,
      );
      return;
    }
    const key = normalizeText(name).toLowerCase();
    placed.set(key, (placed.get(key) ?? 0) + 1);
    if (
      typeof page !== "number" ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > textByPage.length
    ) {
      reasons.push(
        `${position} names page ${String(page)}, and the form has ${textByPage.length} page${textByPage.length === 1 ? "" : "s"}`,
      );
      return;
    }
    if (
      typeof label !== "string" ||
      !labelIsPrinted(label, textByPage[page - 1])
    ) {
      reasons.push(
        `${position} labels ${wanted.get(key)} with words page ${page} does not print`,
      );
    }
  });
  for (const [key, name] of wanted) {
    const count = placed.get(key) ?? 0;
    if (count === 0) reasons.push(`${name} is printed nowhere the plan found`);
    if (count > 1) reasons.push(`${name} is placed ${count} times`);
  }
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
};

// Every block must quote the page it names, the translation must keep every
// number the page prints, and every page with text must appear: a translation
// that quietly drops a page is refused.
const numberTokens = (text: string): string[] =>
  text.match(/\d[\d.,]*\d|\d/g) ?? [];
export const verifyTranslationPlan = (
  answer: string,
  textByPage: string[],
): SummaryCheck => {
  const parsed = parseJsonObject(answer);
  if (
    parsed === undefined ||
    typeof parsed !== "object" ||
    parsed === null ||
    !Array.isArray((parsed as TranslationPlan).blocks)
  ) {
    return { ok: false, reasons: ["the answer is not a translation plan"] };
  }
  const blocks = (parsed as TranslationPlan).blocks;
  const reasons: string[] = [];
  if (blocks.length === 0) {
    reasons.push("the plan translates nothing");
  }
  if (blocks.length > MAX_TRANSLATION_BLOCKS) {
    reasons.push(
      `the plan carries ${blocks.length} blocks; at most ${MAX_TRANSLATION_BLOCKS} are allowed`,
    );
  }
  const seenPages = new Set<number>();
  blocks.forEach((entry, index) => {
    const position = `block ${index + 1}`;
    if (
      typeof entry !== "object" ||
      entry === null ||
      !hasExactKeys(entry as Record<string, unknown>, [
        "page",
        "quote",
        "translation",
      ])
    ) {
      reasons.push(
        `${position} carries fields other than page, quote and translation`,
      );
      return;
    }
    const { page, quote, translation } = entry as TranslationBlock;
    if (
      typeof page !== "number" ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > textByPage.length
    ) {
      reasons.push(
        `${position} names page ${String(page)}, and the document has ${textByPage.length} pages`,
      );
      return;
    }
    const pageText = textByPage[page - 1];
    if (typeof quote !== "string" || !quoteIsVerbatim(quote, pageText)) {
      reasons.push(`${position} quotes words page ${page} does not print`);
    }
    seenPages.add(page);
    if (typeof translation !== "string" || translation.trim().length === 0) {
      reasons.push(`${position} has no translation`);
      return;
    }
    // A translation changes the language, so the sentence checks that guard a
    // summary do not fit; what must survive is every number and amount.
    const printed = new Set(numberTokens(pageText));
    for (const number of numberTokens(translation)) {
      if (!printed.has(number)) {
        reasons.push(
          `${position}: the translation states ${number}, which page ${page} does not print`,
        );
      }
    }
  });
  textByPage.forEach((pageText, index) => {
    if (pageText.trim().length > 0 && !seenPages.has(index + 1)) {
      reasons.push(`page ${index + 1} is printed and left untranslated`);
    }
  });
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
};

export const fillFormDocument = async (
  request: FormRequest,
): Promise<SummarizeResult> => {
  const { signal } = request;
  const read = await readPdfText(request.bytes.slice(), {
    limit: MAX_PAGES,
    what: "a form",
  });
  if (!read.ok) return { ok: false, code: read.code, message: read.message };
  if (read.truncated) {
    return {
      ok: false,
      code: "too_many_pages",
      message: `the form has ${read.total} pages; this build reads at most ${MAX_PAGES}, and filling part of a form would be passed off as the whole form`,
    };
  }
  const texts = read.pages.map((page) => page.text);
  const joined = texts.join("\n").trim();
  if (joined.length === 0) {
    return {
      ok: false,
      code: "unreadable_pdf",
      message:
        "the form has no readable text layer (a scan has none); OCR it first, then fill it",
    };
  }
  if (joined.length > MAX_SOURCE_CHARS) {
    return {
      ok: false,
      code: "input_too_long",
      message: `the form's text is ${joined.length} characters; this build accepts at most ${MAX_SOURCE_CHARS}, and it does not cut a form to fit`,
    };
  }
  if (signal?.aborted) {
    return { ok: false, code: "aborted", message: "the run was cancelled" };
  }
  const model = await modelForRun(request);
  if (!model.ok) {
    return {
      ok: false,
      code: "model_not_available",
      message: modelUnavailable(model.reason),
    };
  }
  const source = texts
    .map((text, index) => `Page ${index + 1}:\n${text}`)
    .join("\n\n");
  const requested = request.fields
    .map((field) => `- ${field.name}: ${field.value}`)
    .join("\n");
  let raw: string;
  try {
    raw = await model.generator(
      {
        model: { id: LIXY_MINI.id },
        system: formSystem(request.fields.length),
        user: `${source}\n\nFields to fill (values supplied by the person):\n${requested}`,
        maxTokens: MAX_FORM_TOKENS,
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
      message: `the local model stopped before it answered (${detail}), so no form was filled`,
    };
  }
  const answer = normalizeText(raw);
  const check = verifyFormPlan(
    answer,
    request.fields.map((field) => field.name),
    texts,
  );
  if (!check.ok) {
    return {
      ok: false,
      code: check.code ?? "unverified_output",
      message: `the form was not filled: ${check.reasons.join("; ")}`,
    };
  }
  const placements = JSON.parse(answer) as FormPlan;
  const byName = new Map(
    request.fields.map((field) => [
      normalizeText(field.name).toLowerCase(),
      field.value,
    ]),
  );
  const report: FillFormReport = {
    fields: placements.fields.map((placement) => ({
      name: placement.name,
      value: byName.get(normalizeText(placement.name).toLowerCase()) ?? "",
      page: placement.page,
      label: placement.label,
    })),
  };
  return {
    ok: true,
    text: JSON.stringify(report),
    pages: read.total,
    characters: joined.length,
    model: LIXY_MINI.id,
  };
};

export const translateLayoutDocument = async (
  request: TranslateRequest,
): Promise<SummarizeResult> => {
  const { signal } = request;
  if (!LANGUAGE_TAG.test(request.targetLanguage)) {
    return {
      ok: false,
      code: "invalid_param",
      message: "targetLanguage must be a language tag such as ar or en-GB",
    };
  }
  const read = await readPdfText(request.bytes.slice(), {
    limit: MAX_PAGES,
    what: "a translation",
  });
  if (!read.ok) return { ok: false, code: read.code, message: read.message };
  if (read.truncated) {
    return {
      ok: false,
      code: "too_many_pages",
      message: `the document has ${read.total} pages; this build translates at most ${MAX_PAGES}, and a translation of part of a document would be passed off as a translation of the document`,
    };
  }
  const texts = read.pages.map((page) => page.text);
  const joined = texts.join("\n").trim();
  if (joined.length === 0) {
    return {
      ok: false,
      code: "unreadable_pdf",
      message:
        "the document has no readable text layer (a scan has none); OCR it first, then translate",
    };
  }
  if (joined.length > MAX_SOURCE_CHARS) {
    return {
      ok: false,
      code: "input_too_long",
      message: `the document's text is ${joined.length} characters; this build accepts at most ${MAX_SOURCE_CHARS}, and it does not cut a document to fit`,
    };
  }
  if (signal?.aborted) {
    return { ok: false, code: "aborted", message: "the run was cancelled" };
  }
  const model = await modelForRun(request);
  if (!model.ok) {
    return {
      ok: false,
      code: "model_not_available",
      message: modelUnavailable(model.reason),
    };
  }
  const source = texts
    .map((text, index) => `Page ${index + 1}:\n${text}`)
    .join("\n\n");
  let raw: string;
  try {
    raw = await model.generator(
      {
        model: { id: LIXY_MINI.id },
        system: translateSystem(request.targetLanguage),
        user: source,
        maxTokens: MAX_TRANSLATE_TOKENS,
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
      message: `the local model stopped before it answered (${detail}), so no translation was written`,
    };
  }
  const answer = normalizeText(raw);
  const check = verifyTranslationPlan(answer, texts);
  if (!check.ok) {
    return {
      ok: false,
      code: check.code ?? "unverified_output",
      message: `the translation failed verification: ${check.reasons.join("; ")}`,
    };
  }
  return {
    ok: true,
    text: answer,
    pages: read.total,
    characters: joined.length,
    model: LIXY_MINI.id,
  };
};

// --- batch 8: editing text from a sentence ---------------------------------

export const MIN_EDITS = 1;
export const MAX_EDITS = 40;
export const MIN_INSTRUCTIONS = 3;
export const MAX_INSTRUCTIONS = 500;
export const MAX_REPLACEMENT_CHARS = 200;
const MAX_EDIT_TOKENS = 4000;

// The instruction is the person's own sentence, and the only thing the model may
// do with it is name the printed runs it would change and what they become. A run
// not printed on the page it names is not an edit, it is a guess.
const editSystem = (instructions: string) =>
  [
    "You turn one person's instruction into text edits on one document.",
    `The instruction is: "${instructions}".`,
    'Reply with only a JSON object of this shape: {"edits":[{"page":1,"quote":"...","replacement":"..."}]}.',
    "page is the 1-based page the edit lands on.",
    "quote is the run the instruction points at, copied word for word from that page, at least three words long; a quote not printed there is refused.",
    "replacement is what that run becomes, and it must differ from the quote.",
    "Change only what the instruction asks for: no extra edit, no rewritten sentence, no fact the instruction does not supply.",
  ].join(" ");

export type EditPlanEntry = {
  page: number;
  quote: string;
  replacement: string;
};
export type EditPlan = { edits: EditPlanEntry[] };
export type EditRequest = {
  bytes: Uint8Array;
  instructions: string;
  signal?: AbortSignal;
  generator?: AiGenerator;
};

// Every edit must quote its page, say what the quote becomes, and change
// something. An edit that quotes words the page does not print, or that replaces
// a run with itself, is refused rather than passed on as a change.
export const verifyEditPlan = (
  answer: string,
  textByPage: string[],
): SummaryCheck => {
  const parsed = parseJsonObject(answer);
  if (
    parsed === undefined ||
    typeof parsed !== "object" ||
    parsed === null ||
    !Array.isArray((parsed as EditPlan).edits)
  ) {
    return { ok: false, reasons: ["the answer is not an edit plan"] };
  }
  const edits = (parsed as EditPlan).edits;
  const reasons: string[] = [];
  if (edits.length < MIN_EDITS) {
    reasons.push(
      "the plan makes no edit, so the instruction was not carried out",
    );
  }
  if (edits.length > MAX_EDITS) {
    reasons.push(
      `the plan makes ${edits.length} edits; at most ${MAX_EDITS} are allowed`,
    );
  }
  const seen = new Set<string>();
  edits.forEach((entry, index) => {
    const position = `edit ${index + 1}`;
    if (
      typeof entry !== "object" ||
      entry === null ||
      !hasExactKeys(entry as Record<string, unknown>, [
        "page",
        "quote",
        "replacement",
      ])
    ) {
      reasons.push(
        `${position} carries fields other than page, quote and replacement`,
      );
      return;
    }
    const { page, quote, replacement } = entry as EditPlanEntry;
    if (
      typeof page !== "number" ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > textByPage.length
    ) {
      reasons.push(
        `${position} names page ${String(page)}, and the document has ${textByPage.length} page${textByPage.length === 1 ? "" : "s"}`,
      );
      return;
    }
    if (
      typeof quote !== "string" ||
      !quoteIsVerbatim(quote, textByPage[page - 1])
    ) {
      reasons.push(`${position} quotes words page ${page} does not print`);
    }
    if (typeof replacement !== "string" || replacement.trim().length === 0) {
      reasons.push(`${position} has no replacement`);
    } else if (replacement.length > MAX_REPLACEMENT_CHARS) {
      reasons.push(
        `${position} replaces with ${replacement.length} characters; at most ${MAX_REPLACEMENT_CHARS} are accepted`,
      );
    } else if (
      normalizeText(replacement).toLowerCase() ===
      normalizeText(quote).toLowerCase()
    ) {
      reasons.push(
        `${position} replaces the run with itself, which changes nothing`,
      );
    }
    const key = `${page}|${normalizeText(quote).toLowerCase()}`;
    if (seen.has(key)) {
      reasons.push(`${position} edits the same run on the same page twice`);
    }
    seen.add(key);
  });
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons };
};

export const editTextDocument = async (
  request: EditRequest,
): Promise<SummarizeResult> => {
  const { signal } = request;
  const instructions = request.instructions.trim();
  if (
    instructions.length < MIN_INSTRUCTIONS ||
    instructions.length > MAX_INSTRUCTIONS
  ) {
    return {
      ok: false,
      code: "invalid_param",
      message: `instructions must be ${MIN_INSTRUCTIONS}-${MAX_INSTRUCTIONS} characters`,
    };
  }
  const read = await readPdfText(request.bytes.slice(), {
    limit: MAX_PAGES,
    what: "a text edit",
  });
  if (!read.ok) return { ok: false, code: read.code, message: read.message };
  if (read.truncated) {
    return {
      ok: false,
      code: "too_many_pages",
      message: `the document has ${read.total} pages; this build edits at most ${MAX_PAGES}, and an edit of part of a document would be passed off as an edit of the document`,
    };
  }
  const texts = read.pages.map((page) => page.text);
  const joined = texts.join("\n").trim();
  if (joined.length === 0) {
    return {
      ok: false,
      code: "unreadable_pdf",
      message:
        "the document has no readable text layer (a scan has none); OCR it first, then edit",
    };
  }
  if (joined.length > MAX_SOURCE_CHARS) {
    return {
      ok: false,
      code: "input_too_long",
      message: `the document's text is ${joined.length} characters; this build accepts at most ${MAX_SOURCE_CHARS}, and it does not cut a document to fit`,
    };
  }
  if (signal?.aborted) {
    return { ok: false, code: "aborted", message: "the run was cancelled" };
  }
  const model = await modelForRun(request);
  if (!model.ok) {
    return {
      ok: false,
      code: "model_not_available",
      message: modelUnavailable(model.reason),
    };
  }
  const source = texts
    .map((text, index) => `Page ${index + 1}:\n${text}`)
    .join("\n\n");
  let raw: string;
  try {
    raw = await model.generator(
      {
        model: { id: LIXY_MINI.id },
        system: editSystem(instructions),
        user: source,
        maxTokens: MAX_EDIT_TOKENS,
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
      message: `the local model stopped before it answered (${detail}), so no edit was made`,
    };
  }
  const answer = normalizeText(raw);
  const check = verifyEditPlan(answer, texts);
  if (!check.ok) {
    return {
      ok: false,
      code: check.code ?? "unverified_output",
      message: `the text was not edited: ${check.reasons.join("; ")}`,
    };
  }
  return {
    ok: true,
    text: answer,
    pages: read.total,
    characters: joined.length,
    model: LIXY_MINI.id,
  };
};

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

// A chosen page set is resolved before anything is read: a list, or a closed {from,to}
// range. An open range would need the page count first, so it is refused instead of being
// guessed at.
export const resolvePageChoice = (
  value: unknown,
): { ok: true; pages?: number[] } | { ok: false; message: string } => {
  if (value === undefined) return { ok: true };
  if (Array.isArray(value)) {
    if (
      value.length === 0 ||
      !value.every((number) => Number.isInteger(number) && number > 0)
    ) {
      return {
        ok: false,
        message:
          "pages must be a non-empty list of whole page numbers, or a {from,to} range",
      };
    }
    return { ok: true, pages: value as number[] };
  }
  if (typeof value === "object" && value !== null) {
    const { from, to } = value as { from?: unknown; to?: unknown };
    if (typeof from !== "number" || !Number.isInteger(from) || from < 1) {
      return {
        ok: false,
        message: "a page range needs a whole first page, from 1",
      };
    }
    if (to === undefined) {
      return {
        ok: false,
        message:
          "a page range needs its last page: pass {from,to}, or a list of the pages to read",
      };
    }
    if (typeof to !== "number" || !Number.isInteger(to) || to < from) {
      return {
        ok: false,
        message:
          "a page range needs a whole last page that is not before its first",
      };
    }
    return {
      ok: true,
      pages: Array.from({ length: to - from + 1 }, (_, index) => from + index),
    };
  }
  return {
    ok: false,
    message: "pages must be a list of page numbers or a {from,to} range",
  };
};

export type TablesRequest = JsonReportRequest & { pages?: unknown };

export const tablesDocument = async (
  request: TablesRequest,
): Promise<SummarizeResult> => {
  const choice = resolvePageChoice(request.pages);
  if (!choice.ok) {
    return { ok: false, code: "invalid_param", message: choice.message };
  }
  return runTask(request.bytes, tablesTask(choice.pages), request);
};

export type RedactRequest = {
  bytes: Uint8Array;
  instructions: string;
  signal?: AbortSignal;
};

// Redaction is two runs with one proof between them: the model names phrases, those names
// are checked against the pages, and only then does the pdf engine bind each phrase to its
// printed runs, cut it out and read the page back. If either half refuses, no PDF is written.
export const redactDocument = async (
  request: RedactRequest,
): Promise<EngineResult> => {
  const plan = await runTask(
    request.bytes,
    redactionTask(request.instructions),
    request,
  );
  if (!plan.ok) {
    return {
      ok: false,
      verified: false,
      outputs: [],
      error: { code: plan.code, message: plan.message },
    };
  }
  const parsed = parseJsonObject(plan.text) as
    { redactions?: { text?: unknown; page?: unknown }[] } | undefined;
  const spans = (parsed?.redactions ?? [])
    .filter(
      (entry): entry is { text: string; page: number } =>
        typeof entry.text === "string" && typeof entry.page === "number",
    )
    .map((entry) => ({
      text: entry.text.replace(/\s+/g, " ").trim(),
      page: entry.page,
    }));
  if (spans.length === 0) {
    return {
      ok: false,
      verified: false,
      outputs: [],
      error: {
        code: "unverified_output",
        message:
          "the answer passed its checks but named no phrase that could be bound, so nothing was written",
      },
    };
  }
  const applied = await redactPhrasesInPdf({ bytes: request.bytes, spans });
  if (!applied.ok) return applied;
  return {
    ...applied,
    warnings: [
      `${spans.length} phrase${spans.length === 1 ? "" : "s"} named by ${plan.model} were checked on their pages before anything was cut`,
      ...(applied.warnings ?? []),
    ],
  };
};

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

const multiInput = (
  order: Order,
  capabilityId: string,
): { name: string; bytes: Uint8Array }[] | EngineResult => {
  const raw = order.params?.files;
  const files = Array.isArray(raw) ? raw : [];
  const picked: { name: string; bytes: Uint8Array }[] = [];
  for (const file of Array.isArray(raw) ? raw : []) {
    if (file && file.bytes instanceof Uint8Array) {
      picked.push({ name: file.name ?? "document.pdf", bytes: file.bytes });
    }
  }
  if (
    picked.length !== files.length ||
    picked.length < 2 ||
    picked.length > 5
  ) {
    return {
      ok: false,
      verified: false,
      outputs: [],
      error: {
        code: "invalid_files",
        message: `${capabilityId} needs two to five PDFs`,
      },
    };
  }
  return picked.map((file) => ({
    name: file.name ?? "document.pdf",
    bytes: file.bytes,
  }));
};

const SUPPORTED_OPS = new Set([
  "summarize",
  "simplifyText",
  "tailorCv",
  "contractRisks",
  "forgerySignals",
  "invoicesToRows",
  "bankStatementToRows",
  "extractTablesAi",
  "redactAi",
  "chat",
  "generateQuiz",
  "compareContracts",
  "smartSplitContent",
  "fillForm",
  "translateLayout",
  "editTextAi",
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
  extractTablesAi: "read into tables",
  redactAi: "searched for the phrases to redact, then redacted them",
  chat: "answered from",
  generateQuiz: "read into a quiz",
  compareContracts: "compared document against document",
  smartSplitContent: "read into a split plan",
  fillForm: "placed on the form",
  translateLayout: "translated layout run against run",
  editTextAi: "edited run against run",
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
    if (op === "compareContracts") {
      const files = multiInput(order, capability.id);
      if ("ok" in files) return files;
      const compared = await compareContractsDocument({ files, signal });
      if (!compared.ok) {
        return {
          ok: false,
          verified: false,
          outputs: [],
          error: { code: compared.code, message: compared.message },
        };
      }
      return {
        ok: true,
        verified: true,
        outputs: [compared.text],
        warnings: [
          `${warningFor(op)} by ${compared.model}; every quote was checked against the document it names`,
        ],
      };
    }

    const input = singleInput(order, capability.id);
    if ("ok" in input) return input;

    // Redaction ends in a PDF, not a report: its result is the pdf engine's, with the
    // phrases the model named added to its wording.
    if (op === "redactAi") {
      const instructions = order.params?.instructions;
      if (typeof instructions !== "string" || instructions.trim().length < 3) {
        return {
          ok: false,
          verified: false,
          outputs: [],
          error: {
            code: "invalid_param",
            message: "redacting needs an instruction of 3 to 500 characters",
          },
        };
      }
      return redactDocument({
        bytes: input.bytes,
        instructions: instructions.trim(),
        signal,
      });
    }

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
    } else if (op === "extractTablesAi") {
      result = await tablesDocument({
        bytes: input.bytes,
        pages: order.params?.pages,
        signal,
      });
    } else if (op === "chat") {
      const question = order.params?.question;
      if (typeof question !== "string") {
        return {
          ok: false,
          verified: false,
          outputs: [],
          error: {
            code: "invalid_param",
            message:
              "asking about a document needs a question of 2 to 500 characters",
          },
        };
      }
      result = await chatPdfDocument({
        bytes: input.bytes,
        question,
        signal,
      });
    } else if (op === "generateQuiz") {
      const count = order.params?.count;
      if (
        count !== undefined &&
        (typeof count !== "number" ||
          !Number.isInteger(count) ||
          count < MIN_QUIZ_CARDS ||
          count > MAX_QUIZ_CARDS)
      ) {
        return {
          ok: false,
          verified: false,
          outputs: [],
          error: {
            code: "invalid_param",
            message: `count must be a whole number from ${MIN_QUIZ_CARDS} to ${MAX_QUIZ_CARDS}`,
          },
        };
      }
      result = await generateQuizDocument({
        bytes: input.bytes,
        count: count as number | undefined,
        signal,
      });
    } else if (op === "smartSplitContent") {
      result = await smartSplitDocument({ bytes: input.bytes, signal });
    } else if (op === "fillForm") {
      const fields = readFieldValues(order.params?.fields);
      if (!fields.ok) {
        return {
          ok: false,
          verified: false,
          outputs: [],
          error: { code: "invalid_param", message: fields.message },
        };
      }
      result = await fillFormDocument({
        bytes: input.bytes,
        fields: fields.fields,
        signal,
      });
    } else if (op === "translateLayout") {
      const targetLanguage = order.params?.targetLanguage;
      if (typeof targetLanguage !== "string") {
        return {
          ok: false,
          verified: false,
          outputs: [],
          error: {
            code: "invalid_param",
            message:
              "targetLanguage must be a language tag such as ar or en-GB",
          },
        };
      }
      result = await translateLayoutDocument({
        bytes: input.bytes,
        targetLanguage,
        signal,
      });
    } else if (op === "editTextAi") {
      const instructions = order.params?.instructions;
      if (typeof instructions !== "string") {
        return {
          ok: false,
          verified: false,
          outputs: [],
          error: {
            code: "invalid_param",
            message: `instructions must be ${MIN_INSTRUCTIONS}-${MAX_INSTRUCTIONS} characters`,
          },
        };
      }
      result = await editTextDocument({
        bytes: input.bytes,
        instructions,
        signal,
      });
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
