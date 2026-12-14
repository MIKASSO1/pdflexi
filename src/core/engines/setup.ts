import registryJson from "../../data/capabilities.json" with { type: "json" };
import { CONTRACT_VERSION, buildMenu, runTicket } from "../capabilities/contract.mjs";
import type { RunStatus } from "../capabilities/contract.mjs";
import { getRouteContext } from "../router/routeContext.ts";
import { beginRequest, endRequest, gate, splitMixed } from "../router/runGate.ts";
import type { GateRefusalReason } from "../router/runGate.ts";
import { listEngines, registerEngine, resolveEngine } from "./registry.ts";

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

  beginRequest(capabilityId);
  try {
    await ensureEngine();
    const ticket = {
      schemaVersion: CONTRACT_VERSION,
      goal: provenance,
      steps: [{ id: "s1", capabilityId, params, provenance }],
    };
    const run = await runTicket(ticket, { menu: capabilityMenu, resolveEngine });
    const first = run.results[0]?.result;
    const outputs = (first?.outputs ?? []).filter(
      (item: unknown): item is Uint8Array => item instanceof Uint8Array,
    );
    const message =
      run.issues.length > 0
        ? run.issues.map((item: { message: string }) => item.message).join("; ")
        : first?.error?.message;
    return { status: run.status, ok: run.ok, outputs, message };
  } finally {
    endRequest(capabilityId);
  }
}

export type MixedOutcome = {
  outcomes: { capabilityId: string; outcome: CapabilityOutcome }[];
  /** The free work ran; the paid work was refused and nothing was charged. */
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
        ran.set(part.capabilityId, await runCapability(step.capabilityId, step.params, provenance));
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

  const refusedPaid = plan.paid.filter((part) => part.decision.action === "refuse");
  const message =
    refusedPaid.length > 0
      ? `The paid part was not delivered and not charged: ${refusedPaid
          .map((part) => part.capabilityId)
          .join(", ")}.`
      : undefined;

  return { outcomes, message };
}
