import registryJson from "../../data/capabilities.json" with { type: "json" };
import { CONTRACT_VERSION, buildMenu, runTicket } from "../capabilities/contract.mjs";
import type { Capability, Engine, RunStatus } from "../capabilities/contract.mjs";
import { getRouteContext } from "../router/routeContext.ts";
import { beginRequest, endRequest, gate, splitMixed } from "../router/runGate.ts";
import type { GateRefusalReason } from "../router/runGate.ts";
import { listEngines, registerEngine, resolveEngine } from "./registry.ts";
import { proOwnerTestActive, proStream } from "./proEngine.ts";
import type {
  ChatErrorCode,
  ProDocument,
  ProHistoryTurn,
  ProRequest,
} from "./proEngine.ts";
import { LEXI_SMALL_UNAVAILABLE, classifyChatIntent } from "../router/chatIntent.ts";

export const capabilityMenu = buildMenu(registryJson).menu;

/** Local mode never calls the server; the Local Large chat runtime is not built yet. */
export const LOCAL_LARGE_UNAVAILABLE_MESSAGE =
  "Local mode runs Large on your device and never calls Lexi Big on the server. The Local Large chat runtime is not available in this build yet.";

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
// the same gate as any run (plan, mode, duplicates), then streams the message
// text to the Lexi Big server through the platform proxy — text only, never a
// file; prompts live on the server.
export type ChatTurnOutcome = {
  ok: boolean;
  text: string;
  code?: ChatErrorCode;
  cancelled?: boolean;
};

export type ChatTurnOptions = {
  onToken?: (text: string) => void;
  onEvent?: (event: { type: "start" | "token" | "done" | "error" }) => void;
  history?: ProHistoryTurn[];
  /** A document task (summarize / extract_tables / document_qa) with its document. */
  task?: "summarize" | "extract_tables" | "document_qa";
  document?: ProDocument;
  instruction?: string;
  maxTokens?: number;
};

export async function runChatTurn(
  userText: string,
  capabilityId = "chat-pdf",
  signal?: AbortSignal,
  options: ChatTurnOptions = {},
): Promise<ChatTurnOutcome> {
  // Greeting and ordinary conversation belong to Lexi Small in Local mode: no
  // Pro gate, no endpoint call, and no canned reply. Small browser chat is not
  // ready, so it answers with an honest unavailable message. Owner-unlocked
  // Server mode is the exception: the owner test unlock (validated server-side)
  // routes all chat, including greetings and identity questions, to Lexi Big.
  const ownerServerChat =
    getRouteContext().mode === "server" && proOwnerTestActive();
  if (
    !options.task &&
    classifyChatIntent(userText) === "smalltalk" &&
    !ownerServerChat
  ) {
    return { ok: false, text: LEXI_SMALL_UNAVAILABLE, code: "small_unavailable" };
  }
  if (options.task && !options.document) {
    return {
      ok: false,
      text: "Attach or open a document first, then ask me to summarize it, answer a question about it, or extract its tables.",
    };
  }
  // Document work goes through the gate and then to the Lexi Big proxy.
  const allowed = gate(capabilityId, getRouteContext());
  if (allowed.action === "refuse") {
    const code: ChatErrorCode | undefined =
      allowed.reason === "upgrade_required" ? "owner_locked" : undefined;
    return { ok: false, text: allowed.message, ...(code ? { code } : {}) };
  }
  // Local mode must never call Lexi Big on the server. When the gate chose the
  // device path, no server request is made; the Local Large runtime is not wired
  // into chat yet, so the answer says so instead of falling back to the proxy.
  if (allowed.decision.location !== "cloud") {
    return { ok: false, text: LOCAL_LARGE_UNAVAILABLE_MESSAGE };
  }
  if (signal?.aborted) return { ok: false, text: "" };
  if (!beginRequest(capabilityId)) {
    return { ok: false, text: "That request is already running." };
  }
  try {
    const request: ProRequest = options.task
      ? {
          task: options.task,
          user: userText,
          ...(options.document ? { document: options.document } : {}),
          ...(options.instruction ? { instruction: options.instruction } : {}),
        }
      : {
          task: "chat",
          user: userText,
          ...(options.history && options.history.length > 0 ? { history: options.history } : {}),
        };
    if (options.maxTokens !== undefined) request.maxTokens = options.maxTokens;
    const answer = await proStream(request, {
      signal,
      onToken: options.onToken,
      onEvent: options.onEvent,
    });
    if (answer.ok) return { ok: true, text: answer.text };
    return {
      ok: false,
      text: answer.text && answer.cancelled ? answer.text : answer.error,
      ...(answer.cancelled
        ? { cancelled: true }
        : answer.code && answer.code !== "cancelled"
          ? { code: answer.code }
          : {}),
    };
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
