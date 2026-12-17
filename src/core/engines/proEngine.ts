// The seam between the browser and the serverless Pro pool.
//
// No endpoint is configured in this build, and none is invented here: with
// `PRO_ENDPOINT` null every paid request is refused as unavailable rather than
// run on Mini. Two rules this module exists to keep:
//
// - Only metadata may leave the machine or be logged: service id, page count,
//   time. Never file content, never extracted text.
// - The caller hands over a copy of the file; the original is never modified.

export type ProAvailability = "awake" | "sleeping" | "unavailable";

export const PRO_UNAVAILABLE_MESSAGE =
  "Pro is unavailable right now. Nothing was delivered and nothing was charged.";

// The Modal Starter deployment. The URL is not a secret (a Modal web endpoint is
// public by design and the app must be able to call it); the Modal *token* is the
// secret, and it lives only on the server side of that endpoint, never here. The
// value is injected at build time from the environment: set
// VITE_MODAL_ENDPOINT_URL (or MODAL_ENDPOINT_URL for a non-Vite runner) when
// building, or call configurePro() at runtime. An unset or placeholder value
// keeps Pro refused as unavailable.
export const MODAL_ENDPOINT_ENV_VARS = [
  "VITE_MODAL_ENDPOINT_URL",
  "MODAL_ENDPOINT_URL",
] as const;

// What a runner hands over when it could not resolve the secret ("{{vault.NAME}}"):
// pointing the app at a host that cannot exist is worse than refusing.
const isPlaceholder = (value: string): boolean =>
  value.trim().startsWith("{{") || value.trim().length === 0;

const fromEnv = (): string | null => {
  // Node's test runner has no import.meta.env; Vite always does.
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  if (env === undefined) return null;
  for (const name of MODAL_ENDPOINT_ENV_VARS) {
    const value = env[name];
    if (typeof value === "string" && !isPlaceholder(value)) {
      try {
        const parsed = new URL(value);
        if (parsed.protocol === "https:")
          return parsed.toString().replace(/\/+$/, "");
      } catch {
        // Not a URL: treat as unset rather than aiming the app nowhere.
      }
    }
  }
  return null;
};

let endpoint: string | null = fromEnv();

/** Stores the Pro endpoint once the pool exists. Unset in this build. */
export function configurePro(next: string | null): void {
  endpoint = next && !isPlaceholder(next) ? normalizeEndpoint(next) : null;
}

function normalizeEndpoint(next: string): string | null {
  try {
    const parsed = new URL(next);
    if (parsed.protocol !== "https:") return null;
    return parsed.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function proEndpoint(): string | null {
  return endpoint;
}

/** The env var names the build reads the Modal Starter URL from, for the setup docs. */
export function modalEnvVarNames(): readonly string[] {
  return MODAL_ENDPOINT_ENV_VARS;
}

/**
 * What the pool can do right now. A configured endpoint is reported awake: the
 * router decides the cold start from the server's own state, and this build has
 * no server to ask.
 */
export function proAvailability(): ProAvailability {
  return endpoint ? "awake" : "unavailable";
}

export function proAvailable(): boolean {
  return proAvailability() !== "unavailable";
}

/** The only fields allowed in a Pro request's metadata or logs. */
export type ProRunMetadata = {
  capabilityId: string;
  pageCount: number;
  startedAt: number;
};

export type ProRunResult =
  { ok: true; text: string } | { ok: false; error: string };

/** One earlier turn, in the modal_app.py /run `history` shape. */
export type ProHistoryTurn = { role: "user" | "assistant"; content: string };

/**
 * One Pro request: the exact shape modal_app.py answers — POST /run with
 * {model, system, user, maxTokens, history?}, back {"text"} or {"error"}. A
 * failure is returned as a clean sentence, never a stack trace, and nothing
 * here sends file content: the caller passes text only.
 */
export async function proRun(
  input: {
    system: string;
    user: string;
    model?: string;
    maxTokens?: number;
    history?: ProHistoryTurn[];
  },
  signal?: AbortSignal,
): Promise<ProRunResult> {
  if (!endpoint) return { ok: false, error: PRO_UNAVAILABLE_MESSAGE };
  try {
    const res = await fetch(`${endpoint}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: { id: input.model ?? PRO_DEFAULT_MODEL },
        system: input.system,
        user: input.user,
        maxTokens: input.maxTokens ?? PRO_DEFAULT_MAX_TOKENS,
        ...(input.history && input.history.length > 0
          ? { history: input.history }
          : {}),
      }),
      signal,
    });
    const data = (await res.json().catch(() => null)) as {
      text?: unknown;
      error?: unknown;
    } | null;
    if (!res.ok) {
      const serverError =
        typeof data?.error === "string" && data.error.trim().length > 0
          ? data.error
          : `The Pro server answered ${res.status}.`;
      return { ok: false, error: serverError };
    }
    if (typeof data?.text === "string" && data.text.length > 0)
      return { ok: true, text: data.text };
    return { ok: false, error: "The Pro server answered without a message." };
  } catch {
    return {
      ok: false,
      error: "Could not reach the Pro server. Try again in a moment.",
    };
  }
}

export type ProHealth = "unconfigured" | "unreachable" | "ok";

/** GET /healthz on the pool: reads the server's own state, wakes nothing. */
export async function proHealth(): Promise<ProHealth> {
  if (!endpoint) return "unconfigured";
  try {
    const res = await fetch(`${endpoint}/healthz`);
    if (!res.ok) return "unreachable";
    const data = (await res.json().catch(() => null)) as {
      ok?: unknown;
    } | null;
    return data?.ok === true ? "ok" : "unreachable";
  } catch {
    return "unreachable";
  }
}

const PRO_DEFAULT_MODEL = "qwen2.5-7b-instruct";
const PRO_DEFAULT_MAX_TOKENS = 1024;

export function proRunMetadata(
  capabilityId: string,
  pageCount: number,
  startedAt = Date.now(),
): ProRunMetadata {
  return { capabilityId, pageCount, startedAt };
}
