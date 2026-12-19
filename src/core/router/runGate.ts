// Every run passes through here. The router decides; this module adds the two
// facts the router cannot know on its own — whether the Pro pool exists at all,
// and whether the same request is already in flight.
import {
  PRO_UNAVAILABLE_MESSAGE,
  proAvailable,
  proOwnerTestActive,
} from "../engines/proEngine.ts";
import { route, tierOf } from "./lexiRouter.ts";
import type { RefusalReason, RunDecision } from "./lexiRouter.ts";
import type { RouteContext } from "./routeContext.ts";

export type GateRefusalReason =
  RefusalReason | "pro_unavailable" | "duplicate_request";

export type GateDecision =
  | { action: "run"; decision: RunDecision }
  | {
      action: "refuse";
      reason: GateRefusalReason;
      message: string;
      charge: false;
    };

export const DUPLICATE_MESSAGE =
  "That request is already running. Wait for it to finish instead of starting it twice.";

const inFlight = new Set<string>();

export function inFlightIds(): string[] {
  return [...inFlight];
}

export function isInFlight(capabilityId: string): boolean {
  return inFlight.has(capabilityId);
}

export function endRequest(capabilityId: string): void {
  inFlight.delete(capabilityId);
}

export function resetInFlight(): void {
  inFlight.clear();
}

export type CancelOutcome = {
  /** True when a request was actually running and is now cancelled. */
  cancelled: boolean;
  /** A cancelled request is never billed. */
  charge: false;
};

/**
 * Cancelling happens before delivery, so it is the same as never starting: the
 * request stops being in flight and nothing is charged. Callers also abort the
 * signal they handed to `runCapability`; this clears the duplicate guard even
 * when the run path has already unwound.
 */
export function cancelRequest(capabilityId: string): CancelOutcome {
  return { cancelled: inFlight.delete(capabilityId), charge: false };
}

/**
 * The single door to a run. A paid service is never answered by Mini: when the
 * Pro pool is not configured, the refusal says so and nothing is delivered.
 */
export function gate(
  capabilityId: string,
  context: RouteContext,
): GateDecision {
  // Owner test mode is unlocked only after the proxy validated the token
  // server-side on this page load; it bypasses plan and credit refusals for
  // testing, never Pro availability, device or duplicate checks.
  const ownerTest = proOwnerTestActive();
  const decision = route({
    capabilityId,
    plan: ownerTest ? "pro" : context.plan,
    mode: context.mode,
    device: context.device,
    credits: ownerTest ? undefined : context.credits,
    proServer: context.proServer,
  });

  if (decision.action === "refuse") {
    return {
      action: "refuse",
      reason: decision.reason,
      message: decision.message,
      charge: false,
    };
  }

  if (decision.engine === "pro" && !proAvailable()) {
    return {
      action: "refuse",
      reason: "pro_unavailable",
      message: PRO_UNAVAILABLE_MESSAGE,
      charge: false,
    };
  }

  if (inFlight.has(capabilityId)) {
    return {
      action: "refuse",
      reason: "duplicate_request",
      message: DUPLICATE_MESSAGE,
      charge: false,
    };
  }

  return { action: "run", decision };
}

/** Marks a request as running; returns false when it already was. */
export function beginRequest(capabilityId: string): boolean {
  if (inFlight.has(capabilityId)) return false;
  inFlight.add(capabilityId);
  return true;
}

export type MixedPart = {
  capabilityId: string;
  paid: boolean;
  decision: GateDecision;
};

export type MixedPlan = {
  free: MixedPart[];
  paid: MixedPart[];
  /** How many billable parts the run would charge for, before delivery. */
  chargeable: number;
};

/**
 * One message can carry free and paid work. They are separated before anything
 * runs, so the free part is never held hostage by the paid one and the paid part
 * is never answered by Mini.
 */
export function splitMixed(
  capabilityIds: readonly string[],
  context: RouteContext,
): MixedPlan {
  const plan: MixedPlan = { free: [], paid: [], chargeable: 0 };
  for (const capabilityId of capabilityIds) {
    const decision = gate(capabilityId, context);
    // A paid service stays paid even when it is refused: the message must still
    // say which part of the work was not delivered.
    const paid = tierOf(capabilityId) === "pro";
    const part: MixedPart = { capabilityId, paid, decision };
    if (paid) plan.paid.push(part);
    else plan.free.push(part);
    if (paid && decision.action === "run" && decision.decision.charge)
      plan.chargeable += 1;
  }
  return plan;
}
