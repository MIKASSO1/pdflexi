// The state the router needs, kept in one place so no run path has to guess it.
// The UI writes the mode and the measured device; the account writes the plan.
// Everything defaults to the least privileged truth: free plan, Server mode,
// unmeasured device, no credits checked.
import type {
  DeviceTier,
  LexiMode,
  PlanTier,
  ProServerState,
} from "./lexiRouter";

export type RouteContext = {
  plan: PlanTier;
  mode: LexiMode;
  device: DeviceTier;
  credits?: number;
  proServer: ProServerState;
};

const initial: RouteContext = {
  plan: "free",
  mode: "server",
  device: "unknown",
  proServer: "awake",
};

let current: RouteContext = { ...initial };

export function getRouteContext(): RouteContext {
  return current;
}

export function setRouteContext(patch: Partial<RouteContext>): RouteContext {
  current = { ...current, ...patch };
  return current;
}

export function resetRouteContext(): void {
  current = { ...initial };
}
