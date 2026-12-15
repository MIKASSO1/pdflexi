import registryJson from "../../data/capabilities.json" with { type: "json" };
import { CONTRACT_VERSION, buildMenu, runTicket } from "../capabilities/contract.mjs";
import type { Capability, Engine, RunStatus } from "../capabilities/contract.mjs";
import { getRouteContext } from "../router/routeContext.ts";
import { beginRequest, endRequest, gate, splitMixed } from "../router/runGate.ts";
import type { GateRefusalReason } from "../router/runGate.ts";
import { listEngines, registerEngine, resolveEngine } from "./registry.ts";
import { proRun } from "./proEngine.ts";
import type { ProHistoryTurn } from "./proEngine.ts";
import { classifyChatIntent } from "../router/chatIntent.ts";

export const capabilityMenu = buildMenu(registryJson).menu;

// PERF: pdf-lib is heavy and only needed when a capability actually runs, so the
// engine is loaded on first use instead of at page load (keeps pdf-lib out of
// the initial bundle).
let engineReady: Promise<void> | null = null;
export const ensureEngine = (): Promise<void> =>
  engineReady ??= Promise.all([
    import("./pdfEngine.ts").then(({ pdfEngine }) => {
      if (!listEngines().includes(pdfEngine.id)) registerEngine(pdfEngine);
    }),
    import("./convertEngine.ts").then(({ default: convertEngine }) => {
      if (!listEngines().includes(convertEngine.id)) registerEngine(convertEngine);
    }),
    import("./ocrEngine.ts").then(({ ocrEngine }) => {
      if (!listEngines().includes(ocrEngine.id)) registerEngine(ocrEngine);
    }),
    // The local model runtime is a further lazy chunk inside aiEngine, so this import
    // adds the summariser's own code only, never the model or its runtime.
    import("./aiEngine.ts").then(({ aiEngine }) => {
      if (!listEngines().includes(aiEngine.id)) registerEngine(aiEngine);
    }),
  ]).then(() => undefined);

/**
 * The resolver the browser run path uses. Paid capabilities belong to the Pro
 * pool, so the local engines never claim one: even if a caller reached a run
 * without the gate, a paid service ends as unavailable instead of being
 * answered by Mini.
 */
export const localResolveEngine = (
  capability: Capability,
): Engine | undefined =>
  capability.tier === "pro" ? undefined : resolveEngine(capability);

export type CapabilityOutcome = {
  status: RunStatus;
  ok: boolean;
  outputs: Uint8Array[];
  message?: string;
};

const refusalStatus = (reason: GateRefusalReason): RunStatus => {
  if (reason === "duplicate_request") return "aborted";
  if (reason === "unknown_capability") return "invalid";
  return "unavailable";
};

export async function runCapability(
  capabilityId: string,
  params: Record<string, unknown>,
  provenance: string,
  signal?: AbortSignal,
): Promise<CapabilityOutcome> {
  // The router is consulted before any work, with the plan and mode the app
  // holds. A refusal starts nothing and charges nothing.
  const allowed = gate(capabilityId, getRouteContext());
  if (allowed.action === "refuse") {
    return {
      status: refusalStatus(allowed.reason),
      ok: false,
      outputs: [],
      message: allowed.message,
    };
  }

  // Closing the request before the engine was even loaded means no work at all:
  // nothing delivered, nothing charged.
  if (signal?.aborted) {
    return { status: "aborted", ok: false, outputs: [] };
  }

  beginRequest(capabilityId);
  try {
    await ensureEngine();
    const ticket = {
      schemaVersion: CONTRACT_VERSION,
      goal: provenance,
      steps: [{ id: "s1", capabilityId, params, provenance }],
    };
    const run = await runTicket(ticket, {
      menu: capabilityMenu,
      resolveEngine: localResolveEngine,
      signal,
    });
    // A run that failed, was cancelled or did not verify delivers nothing: the
    // engine may still have produced bytes, and they are dropped here.
    const first = run.results[0]?.result;
    const outputs = run.ok
      ? (first?.outputs ?? []).filter(
          (item: unknown): item is Uint8Array => item instanceof Uint8Array,
        )
      : [];
    const message =
      run.issues.length > 0
        ? run.issues.map((item: { message: string }) => item.message).join("; ")
        : first?.error?.message;
    return { status: run.status, ok: run.ok, outputs, message };
  } finally {
    endRequest(capabilityId);
  }
}

// The chat turn: the one Pro capability the composer runs directly. It passes
// the same gate as any run (plan, mode, duplicates), then sends the message
// text to the Pro pool — modal_app.py takes text only, never a file.
const CHAT_SYSTEM_PROMPT =
  "You are Lexi, a careful assistant inside a PDF workspace. Answer clearly and briefly, in the language the user wrote in.";

// Lexi Small talks through the same Modal model as Pro, on a free path: the
// classifier (chatIntent.ts) sends conversation here instead of through the
// gate. The prompt is the standing behaviour, word for word.
const LEXI_SMALL_SYSTEM_PROMPT =
  "You are Lexi, the agent inside PdfLexi for documents. " +
  "Answer in the user's language, Arabic Fusha on Arabic, French on French, English on English. " +
  "Answer the user's question first, then ask ONE clear question about their document. " +
  "Do not dump all capabilities at once. Do not claim to be human. " +
  "Do not claim to be another assistant. Files stay local by default. " +
  "If a Pro tool is needed, explain why and ask permission.";

// How much of the conversation the model sees: the last turns, oldest first,
// so a follow-up ("وماذا عن ملف PDF عندي؟") keeps its context.
const LEXI_SMALL_HISTORY_TURNS = 8;

// Conversation is free, so a chat turn that cannot reach the model must not
// answer with the paid-path refusal ("Pro is unavailable… nothing was
// charged") — the guest never asked for Pro and is owed a plain sentence.
export const LEXI_SMALL_UNAVAILABLE_MESSAGE =
  "Lexi's chat service is not answering right now. Nothing was sent or saved — please try again in a moment.";

/** A past chat turn as the composer holds it. */
export type ChatHistoryTurn = { role: "user" | "lexi"; text: string };

const toProHistory = (history: ChatHistoryTurn[]): ProHistoryTurn[] =>
  history
    .slice(-LEXI_SMALL_HISTORY_TURNS)
    .filter((turn) => typeof turn?.text === "string" && turn.text.trim().length > 0)
    .map((turn) => ({
      role: turn.role === "lexi" ? ("assistant" as const) : ("user" as const),
      content: turn.text,
    }));

export type ChatTurnOutcome = {
  ok: boolean;
  text: string;
};

export async function runChatTurn(
  userText: string,
  history: ChatHistoryTurn[] = [],
  capabilityId = "chat-pdf",
  signal?: AbortSignal,
): Promise<ChatTurnOutcome> {
  // The classifier splits conversation from tool work before anything runs. A
  // request passes the gate as always; everything else — a greeting, a
  // "who are you", small talk, a general question with no file and no action —
  // goes to the model on the free Small path: no gate, no run count, the
  // conversation history so the model remembers its last turns. The
  // workspace's placeholder says nothing about the message, so a greeting
  // typed under "Ask Lexi to sign…" stays a greeting.
  const intent = classifyChatIntent(userText);
  if (intent === "chat") {
    const answer = await proRun(
      {
        system: LEXI_SMALL_SYSTEM_PROMPT,
        user: userText,
        history: toProHistory(history),
      },
      signal,
    );
    return answer.ok
      ? { ok: true, text: answer.text }
      : { ok: false, text: LEXI_SMALL_UNAVAILABLE_MESSAGE };
  }

  const allowed = gate(capabilityId, getRouteContext());
  if (allowed.action === "refuse") {
    return { ok: false, text: allowed.message };
  }
  if (signal?.aborted) return { ok: false, text: "" };
  if (!beginRequest(capabilityId)) {
    return { ok: false, text: "That request is already running." };
  }
  try {
    const answer = await proRun(
      { system: CHAT_SYSTEM_PROMPT, user: userText },
      signal,
    );
    return answer.ok
      ? { ok: true, text: answer.text }
      : { ok: false, text: answer.error };
  } finally {
    endRequest(capabilityId);
  }
}

export type MixedOutcome = {

  outcomes: { capabilityId: string; outcome: CapabilityOutcome }[];
  /** The free work ran; any paid part that did not verify is named. */
  message?: string;
};

/**
 * A message can mix free and paid work. The free part runs whatever the paid
 * part does; a refused paid part is reported and never charged, and the free
 * outputs are still delivered.
 */
export async function runMixedCapabilities(
  steps: { capabilityId: string; params: Record<string, unknown> }[],
  provenance: string,
  signal?: AbortSignal,
): Promise<MixedOutcome> {
  const plan = splitMixed(
    steps.map((step) => step.capabilityId),
    getRouteContext(),
  );
  const ran = new Map<string, CapabilityOutcome>();
  await Promise.all(
    plan.free
      .filter((part) => part.decision.action === "run")
      .map(async (part) => {
        const step = steps.find((item) => item.capabilityId === part.capabilityId);
        if (!step) return;
        ran.set(
          part.capabilityId,
          await runCapability(step.capabilityId, step.params, provenance, signal),
        );
      }),
  );

  const outcomes = steps.map((step) => {
    const outcome = ran.get(step.capabilityId);
    if (outcome) return { capabilityId: step.capabilityId, outcome };
    const part = [...plan.free, ...plan.paid].find(
      (item) => item.capabilityId === step.capabilityId,
    );
    if (part && part.decision.action === "refuse") {
      return {
        capabilityId: step.capabilityId,
        outcome: {
          status: refusalStatus(part.decision.reason),
          ok: false,
          outputs: [],
          message: part.decision.message,
        } satisfies CapabilityOutcome,
      };
    }
    return {
      capabilityId: step.capabilityId,
      outcome: {
        status: "unavailable" as RunStatus,
        ok: false,
        outputs: [],
        message: "That part of the request could not be started.",
      },
    };
  });

  // Every paid part that did not come back verified is named, whether it was
  // refused before it started or failed after: the free part is still delivered
  // and the paid part is not charged.
  const undeliveredPaid = plan.paid.filter((part) => {
    const outcome = outcomes.find(
      (item) => item.capabilityId === part.capabilityId,
    )?.outcome;
    return !outcome?.ok;
  });
  const freeDelivered = outcomes.filter(
    (item) =>
      item.outcome.ok &&
      plan.free.some((part) => part.capabilityId === item.capabilityId),
  ).length;
  const message =
    undeliveredPaid.length > 0
      ? `The free part was delivered (${freeDelivered} of ${plan.free.length}). The paid part was not delivered and not charged: ${undeliveredPaid
          .map((part) => {
            const outcome = outcomes.find(
              (item) => item.capabilityId === part.capabilityId,
            )?.outcome;
            const reason =
              part.decision.action === "refuse"
                ? part.decision.reason
                : (outcome?.message ?? "no verified result");
            return `${part.capabilityId} (${reason})`;
          })
          .join(", ")}.`
      : undefined;

  return { outcomes, message };
}
