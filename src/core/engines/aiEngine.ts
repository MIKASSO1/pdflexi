// A document summariser that runs on this machine. It reads the PDF's text layer with
// the pdf engine, hands the text to a local model, and refuses the answer unless every
// sentence it produced is backed by a quote from the document. Nothing is uploaded: the
// only network use is the one-time download of the model weights, and only after the
// host asks the user and gets a yes.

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
const MIN_SENTENCES = 3;
const MAX_SENTENCES = 8;

export type AiFailureCode =
  | "aborted"
  | "input_mutated"
  | "input_too_long"
  | "invalid_files"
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

export type SummarizeResult =
  | { ok: true; text: string; pages: number; characters: number; model: string }
  | { ok: false; code: AiFailureCode; message: string };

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

  const sourceWords = wordsOf(source);
  const sourceTrigrams = trigrams(sourceWords);
  const sourceVocabulary = new Set(sourceWords);
  const sourceNumbers = new Set(numbersOf(source));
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
    if (tokens.length >= 3) {
      const quoted = [...trigrams(tokens)].some((run) =>
        sourceTrigrams.has(run),
      );
      if (!quoted)
        reasons.push(`${position} has no three-word quote from the document`);
    } else if (!tokens.every((token) => sourceVocabulary.has(token))) {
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

export const summarizeDocument = async (
  request: SummarizeRequest,
): Promise<SummarizeResult> => {
  const { bytes, signal } = request;
  const before = fnv1a(bytes);

  const read = await readPdfText(bytes, { limit: MAX_PAGES });
  if (!read.ok) return { ok: false, code: read.code, message: read.message };
  if (signal?.aborted)
    return { ok: false, code: "aborted", message: "the run was cancelled" };

  if (read.truncated) {
    return {
      ok: false,
      code: "too_many_pages",
      message: `this PDF has ${read.total} pages; summarising reads at most ${MAX_PAGES}, and a summary of part of a document would be passed off as a summary of the document`,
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
      message: `this ${read.total}-page PDF has no readable text layer (a scan has none); OCR it first, then summarise`,
    };
  }
  if (source.length > MAX_SOURCE_CHARS) {
    return {
      ok: false,
      code: "input_too_long",
      message: `the document's text is ${source.length} characters; this build summarises at most ${MAX_SOURCE_CHARS}, and it does not cut the document to fit`,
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

  let raw: string;
  try {
    raw = await model.generator(
      {
        model: { id: LIXY_MINI.id },
        system: SUMMARY_SYSTEM,
        user: source,
        maxTokens: MAX_SUMMARY_TOKENS,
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
      message: `the local model stopped before it answered (${detail}), so no summary was written`,
    };
  }

  // The original is opened read-only; if anything wrote to the buffer while the model
  // was working, the text it saw is not the file the caller will compare against.
  if (fnv1a(bytes) !== before) {
    return {
      ok: false,
      code: "input_mutated",
      message:
        "the input file changed while it was being summarised, so the summary was thrown away",
    };
  }

  const summary = normalizeText(raw);
  const check = verifySummary(summary, source);
  if (!check.ok) {
    return {
      ok: false,
      code: "unverified_output",
      message: `the summary failed verification: ${check.reasons.join("; ")}`,
    };
  }

  return {
    ok: true,
    text: summary,
    pages: read.total,
    characters: source.length,
    model: LIXY_MINI.id,
  };
};

const singleInput = (
  order: Order,
): { name: string; bytes: Uint8Array } | EngineResult => {
  const raw = order.params?.files;
  const files = Array.isArray(raw) ? raw : [];
  const [file] = files as { name?: string; bytes?: Uint8Array }[];
  if (!file || !(file.bytes instanceof Uint8Array)) {
    return {
      ok: false,
      verified: false,
      outputs: [],
      error: { code: "invalid_files", message: "summarising needs one PDF" },
    };
  }
  return { name: file.name ?? "document.pdf", bytes: file.bytes };
};

export const aiEngine: Engine = {
  id: "ai",
  // Only the operation this file implements. The other AI capabilities stay bound to
  // this engine id but are not answered by it: runTicket reports them unavailable.
  supports: (capability) =>
    capability.engine === "ai" && capability.op === "summarize",
  execute: async ({ capability, order, signal }): Promise<EngineResult> => {
    if (capability.op !== "summarize") {
      return {
        ok: false,
        verified: false,
        outputs: [],
        error: {
          code: "unsupported_op",
          message: `the ai engine does not implement ${capability.op}`,
        },
      };
    }
    const input = singleInput(order);
    if ("ok" in input) return input;

    const result = await summarizeDocument({ bytes: input.bytes, signal });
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
        `summarised on this machine by ${result.model}; ${result.pages} pages and ${result.characters} characters were read`,
      ],
    };
  },
};

export default aiEngine;
