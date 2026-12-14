// The single place that decides which model answers a request, and whether that
// request is billable. Lexi (Mini) is the permanent greeter on the 25 free
// services; Pro is only ever reached for a paid service, on a Pro account, with
// credits left, and never when a result failed verification.
//
// The decision is pure: callers pass the state they already hold (plan, credits,
// chosen mode, device tier, server state, verification outcome) and get back a
// decision plus the sentence to show the user. Nothing here calls a model, a
// server or a payment provider.
import registryJson from "../../data/capabilities.json" with { type: "json" };

/** Where the picker points: the serverless Pro pool, or the user's own device. */
export type LexiMode = "server" | "local";

/**
 * "strong" is measured, never assumed: 16 GB and 8 cores. "borderline" is the
 * 8-16 GB band that may run Qwen 7B but slowly. "unknown" is a browser that does
 * not report `deviceMemory` — it is not strong, so the picker starts on Server.
 */
export type DeviceTier = "strong" | "borderline" | "weak" | "unknown";

/** Pro is serverless, so it is either warm or asleep. */
export type ProServerState = "awake" | "sleeping";

/** A result is delivered only after its own verifier has looked at it. */
export type Verification = "pending" | "passed" | "failed";

export type PlanTier = "free" | "pro";

export type RouterRequest = {
  capabilityId: string;
  plan: PlanTier;
  mode: LexiMode;
  /** Default "awake": an unknown server state must not change the routing. */
  proServer?: ProServerState;
  /** Default "unknown": a device that was not measured is not called strong. */
  device?: DeviceTier;
  /** Default "pending": the verifier runs after the model, not before it. */
  verification?: Verification;
  /** Remaining credits. `undefined` means the caller did not check. */
  credits?: number;
};

export type RunDecision = {
  action: "run";
  engine: "mini" | "pro";
  location: "browser" | "device" | "cloud";
  /** True only for a paid service on a Pro account; the charge lands on delivery. */
  charge: boolean;
  /** True when Pro must be woken first, so the UI can show the wait. */
  wake: boolean;
  /** True when the device is in the borderline band and may be slow. */
  slow: boolean;
  message: string | null;
};

export type RefusalReason =
  | "unknown_capability"
  | "upgrade_required"
  | "out_of_credits"
  | "device_too_weak"
  | "verification_failed";

export type RefusalDecision = {
  action: "refuse";
  reason: RefusalReason;
  engine: null;
  location: null;
  charge: false;
  message: string;
};

export type RouterDecision = RunDecision | RefusalDecision;

export const WAKE_MESSAGE = "Pro is waking up — 20-30 seconds.";
export const UPGRADE_MESSAGE =
  "This is a Pro service. Upgrade to Pro to run it.";
export const NO_CREDITS_MESSAGE =
  "You have no credits left for this request. Nothing was charged.";
export const WEAK_DEVICE_MESSAGE =
  "This device cannot run Local mode. Switch to Server to run it there.";
export const SLOW_DEVICE_MESSAGE =
  "This device is in the 8-16 GB band, so Local mode may be slow. Switch to Server if it drags.";
export const VERIFICATION_FAILED_MESSAGE =
  "Verification failed, so the result was not delivered and nothing was charged.";
export const UNKNOWN_CAPABILITY_MESSAGE =
  "This tool is not in the catalogue, so no work was started.";

// Strong means measured at 16 GB of memory and 8 cores. 8 GB is the floor at
// which Qwen 7B quantised can start at all, and that band is only borderline.
export const STRONG_MEMORY_GB = 16;
export const MIN_MEMORY_GB = 8;
export const STRONG_CORES = 8;

type RegistryEntry = { id: string; tier: string };

const tierById = new Map<string, PlanTier>(
  (registryJson as readonly RegistryEntry[]).map((capability) => [
    capability.id,
    capability.tier === "pro" ? "pro" : "free",
  ]),
);

/** Every service the greeter answers for free; the tier comes from the catalogue. */
export const freeServiceIds: readonly string[] = (
  registryJson as readonly RegistryEntry[]
)
  .filter((capability) => capability.tier !== "pro")
  .map((capability) => capability.id);

/** Every service that needs Pro: 16 of them today. */
export const proServiceIds: readonly string[] = (
  registryJson as readonly RegistryEntry[]
)
  .filter((capability) => capability.tier === "pro")
  .map((capability) => capability.id);

export function tierOf(capabilityId: string): PlanTier | null {
  return tierById.get(capabilityId) ?? null;
}

/**
 * Measures a device from `navigator.deviceMemory` / `hardwareConcurrency`.
 * A browser that hides either one has not been measured, and an unmeasured
 * device is never treated as strong.
 */
export function deviceTierOf(measured: {
  memoryGB?: number;
  cores?: number;
}): DeviceTier {
  const { memoryGB, cores } = measured;
  if (memoryGB === undefined || cores === undefined) return "unknown";
  if (memoryGB < MIN_MEMORY_GB || cores < STRONG_CORES) return "weak";
  if (memoryGB < STRONG_MEMORY_GB) return "borderline";
  return "strong";
}

const refuse = (reason: RefusalReason, message: string): RefusalDecision => ({
  action: "refuse",
  reason,
  engine: null,
  location: null,
  charge: false,
  message,
});

const run = (
  engine: "mini" | "pro",
  location: "browser" | "device" | "cloud",
  charge: boolean,
  options: { wake?: boolean; slow?: boolean; message?: string | null } = {},
): RunDecision => ({
  action: "run",
  engine,
  location,
  charge,
  wake: options.wake ?? false,
  slow: options.slow ?? false,
  message:
    options.message === undefined
      ? options.wake
        ? WAKE_MESSAGE
        : null
      : options.message,
});

/**
 * Decides what answers `request.capabilityId`. Refusals always carry
 * `charge: false`; only a Pro run on a Pro account is billable, and only once a
 * verified result is delivered.
 */
export function route(request: RouterRequest): RouterDecision {
  const tier = tierOf(request.capabilityId);
  if (tier === null)
    return refuse("unknown_capability", UNKNOWN_CAPABILITY_MESSAGE);

  // A result that failed its own check is never delivered, and never billed —
  // whoever paid for the attempt.
  if (request.verification === "failed") {
    return refuse("verification_failed", VERIFICATION_FAILED_MESSAGE);
  }

  // The greeter answers every free service for everyone, on every device, in the
  // browser: no plan, no mode, no charge.
  if (tier === "free") return run("mini", "browser", false);

  if (request.plan !== "pro")
    return refuse("upgrade_required", UPGRADE_MESSAGE);

  // A Pro account with nothing left is told so before any work starts, so the
  // refusal cannot be mistaken for a failed run.
  if (request.credits !== undefined && request.credits <= 0) {
    return refuse("out_of_credits", NO_CREDITS_MESSAGE);
  }

  if (request.mode === "local") {
    const device = request.device ?? "unknown";
    if (device === "weak")
      return refuse("device_too_weak", WEAK_DEVICE_MESSAGE);
    // Borderline and unmeasured devices may still run Local, but they are told
    // it can be slow and offered the one-click switch to Server.
    const slow = device !== "strong";
    return run("pro", "device", true, {
      slow,
      message: slow ? SLOW_DEVICE_MESSAGE : null,
    });
  }

  return run("pro", "cloud", true, {
    wake: (request.proServer ?? "awake") === "sleeping",
  });
}
