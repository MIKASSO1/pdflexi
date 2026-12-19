// The seam between the browser and Lexi Big.
//
// The browser never holds a Lexi Big URL or bearer token. It calls the
// platform's own server-side proxy (same origin, /api/lexi-big/*); the proxy
// reads the Lexi Big endpoint and token from the server environment, adds the
// token, forwards /run and the /stream SSE stream, and cancels upstream when the
// browser aborts. A request that cannot reach the proxy fails with a clean
// sentence; nothing is invented or run on a stand-in.

export const PLATFORM_PROXY_ROUTE = "/api/lexi-big";

export type ProTask = "chat" | "summarize" | "extract_tables" | "document_qa";
export type ProDocument =
  { text: string } | { pages: { page: number; text: string }[] };
export type ProHistoryTurn = { role: "user" | "assistant"; content: string };
export type ProRequest = {
  task: ProTask;
  user: string;
  instruction?: string;
  document?: ProDocument;
  history?: ProHistoryTurn[];
  maxTokens?: number;
};

export type ProRunResult =
  | { ok: true; text: string; data?: unknown; markdown?: string }
  | {
      ok: false;
      error: string;
      code?: ChatErrorCode | "cancelled";
      cancelled?: boolean;
      text?: string;
    };

export type ProAvailability = "awake" | "sleeping" | "unavailable";
export type ProHealth = "unconfigured" | "unreachable" | "ok";
export type ProModelStatus =
  "ready" | "loading" | "busy" | "unknown" | "unavailable";

export const PRO_UNAVAILABLE_MESSAGE =
  "Pro is unavailable right now. Nothing was delivered and nothing was charged.";
export const PRO_STOPPED_MESSAGE = "Stopped.";

export const PROXY_NOT_CONNECTED_MESSAGE =
  "Lexi Big is not connected to this platform yet. Nothing was delivered and nothing was charged.";
export const OWNER_TEST_UNAVAILABLE_MESSAGE =
  "Owner test mode is not enabled on this server.";
export const OWNER_TEST_REJECTED_MESSAGE = "Owner test token was not accepted.";

// Owner test unlock: the owner types the token configured on the server.
// The browser sends it in this dedicated header on healthz, /run
// and /stream; the server proxy validates it and is the only place that can
// unlock the Pro gate. The token stays in this tab's sessionStorage only and is
// never bundled, logged or shown after the field is cleared.
export const OWNER_TEST_HEADER = "X-Lexi-Big-Owner-Test";
const OWNER_TEST_STORAGE_KEY = "pdflexi-owner-test-token";
let ownerTestToken = "";
let ownerTestAvailable = false;
let ownerTestUnlocked = false;

function readStoredOwnerToken(): string {
  try {
    return typeof sessionStorage === "undefined"
      ? ""
      : (sessionStorage.getItem(OWNER_TEST_STORAGE_KEY) ?? "");
  } catch {
    return "";
  }
}

function writeStoredOwnerToken(token: string): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    if (token) sessionStorage.setItem(OWNER_TEST_STORAGE_KEY, token);
    else sessionStorage.removeItem(OWNER_TEST_STORAGE_KEY);
  } catch {
    // storage unavailable: unlock still works for this page in memory
  }
}

ownerTestToken = readStoredOwnerToken();

export function ownerTestStatus(): { available: boolean; unlocked: boolean } {
  return { available: ownerTestAvailable, unlocked: ownerTestUnlocked };
}

/** True only after the proxy validated the token on this page load. */
export function proOwnerTestActive(): boolean {
  return ownerTestUnlocked;
}

export function ownerTestHeaders(
  base: Record<string, string> = {},
): Record<string, string> {
  return ownerTestToken
    ? { ...base, [OWNER_TEST_HEADER]: ownerTestToken }
    : base;
}

export function clearOwnerTest(): void {
  ownerTestToken = "";
  ownerTestUnlocked = false;
  writeStoredOwnerToken("");
}

/** Asks the proxy to validate the typed token; unlocks only on a server yes. */
export async function unlockOwnerTest(
  token: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const value = token.trim();
  if (value.length === 0)
    return { ok: false, error: "Enter the owner test token." };
  let res: Response;
  try {
    res = await fetch(`${PLATFORM_PROXY_ROUTE}/healthz`, {
      headers: { [OWNER_TEST_HEADER]: value },
    });
  } catch {
    return { ok: false, error: PROXY_UNREACHABLE_MESSAGE };
  }
  const data = (await res.json().catch(() => null)) as {
    ownerTestAvailable?: unknown;
    ownerTestUnlocked?: unknown;
  } | null;
  ownerTestAvailable = data?.ownerTestAvailable === true;
  if (ownerTestAvailable && data?.ownerTestUnlocked === true) {
    ownerTestToken = value;
    ownerTestUnlocked = true;
    writeStoredOwnerToken(value);
    return { ok: true };
  }
  ownerTestToken = "";
  ownerTestUnlocked = false;
  writeStoredOwnerToken("");
  return {
    ok: false,
    error: ownerTestAvailable
      ? OWNER_TEST_REJECTED_MESSAGE
      : OWNER_TEST_UNAVAILABLE_MESSAGE,
  };
}
export const PROXY_UNREACHABLE_MESSAGE =
  "Could not reach Lexi Big. Try again in a moment.";
export const PROXY_BUSY_MESSAGE =
  "Lexi Big is busy answering another request. Try again in a moment.";
export const PROXY_LOADING_MESSAGE =
  "Lexi Big is still loading its model. Try again in a moment.";

// The UI-facing error taxonomy. Every chat failure carries one of these codes;
// messages never include an endpoint URL, token or header value.
export const CHAT_ERROR_CODES = [
  "small_unavailable",
  "owner_locked",
  "proxy_unconfigured",
  "upstream_unreachable",
  "upstream_rejected",
  "upstream_timeout",
] as const;
export type ChatErrorCode = (typeof CHAT_ERROR_CODES)[number];

/** Maps a proxy/server error code (including retired wire codes) to the taxonomy. */
export function taxonomyCode(
  code: string | undefined,
): ChatErrorCode | undefined {
  if (!code) return undefined;
  if (code === "cancelled" || code === "small_unavailable") return undefined;
  if ((CHAT_ERROR_CODES as readonly string[]).includes(code))
    return code as ChatErrorCode;
  if (
    code === "owner_test_rejected" ||
    code === "owner_test_unavailable" ||
    code === "upgrade_required"
  )
    return "owner_locked";
  if (
    code === "pro_unavailable" ||
    code === "proxy_unconfigured" ||
    code === "not_found"
  )
    return "proxy_unconfigured";
  if (code === "upstream_unreachable") return "upstream_unreachable";
  if (code === "upstream_timeout") return "upstream_timeout";
  return "upstream_rejected";
}

// Clean sentences for the contract error codes; an unknown code keeps the
// server's own sentence when it has one.
const FRIENDLY_ERRORS: Record<string, string> = {
  proxy_unconfigured: PROXY_NOT_CONNECTED_MESSAGE,
  pro_unavailable: PROXY_NOT_CONNECTED_MESSAGE,
  unauthorized: PROXY_NOT_CONNECTED_MESSAGE,
  upstream_unreachable: PROXY_UNREACHABLE_MESSAGE,
  upstream_timeout: "Lexi Big took too long to answer. Try again in a moment.",
  upstream_rejected:
    "Lexi Big did not accept the request. Nothing was delivered and nothing was charged.",
  model_loading: PROXY_LOADING_MESSAGE,
  model_busy: PROXY_BUSY_MESSAGE,
  model_unavailable:
    "Lexi Big is not available right now. Nothing was delivered and nothing was charged.",
  document_too_large: "That document is too large for Lexi Big in one request.",
  unsupported_task: "That Pro task is not supported by this server.",
  invalid_request: "That request could not be sent to Lexi Big.",
  not_found: PROXY_NOT_CONNECTED_MESSAGE,
  owner_locked: OWNER_TEST_UNAVAILABLE_MESSAGE,
  owner_test_rejected: OWNER_TEST_REJECTED_MESSAGE,
  owner_test_unavailable: OWNER_TEST_UNAVAILABLE_MESSAGE,
};

export function friendlyProError(
  code: string | undefined,
  message?: string,
  upstreamCode?: string,
): string {
  if (upstreamCode && FRIENDLY_ERRORS[upstreamCode])
    return FRIENDLY_ERRORS[upstreamCode];
  if (code && FRIENDLY_ERRORS[code]) return FRIENDLY_ERRORS[code];
  const clean = (message ?? "").trim();
  return clean.length > 0 ? clean : PROXY_UNREACHABLE_MESSAGE;
}

let serverState: "unknown" | "ok" | "loading" | "unconfigured" | "unreachable" =
  "unknown";

/** Resets the remembered server state (tests and mode switches). */
export function resetProState(): void {
  serverState = "unknown";
  ownerTestToken = "";
  ownerTestAvailable = false;
  ownerTestUnlocked = false;
  writeStoredOwnerToken("");
}

export function proProxyBase(): string {
  return PLATFORM_PROXY_ROUTE;
}

/** The proxy route the browser calls, for the setup docs. */
export function proProxyRoute(): string {
  return PLATFORM_PROXY_ROUTE;
}

function stateAvailability(): ProAvailability {
  if (serverState === "ok") return "awake";
  if (serverState === "loading") return "sleeping";
  return "unavailable";
}

/**
 * What the pool can do right now. Nothing is assumed before the platform
 * proxy answers its health check (the composer asks once on mount): until
 * then, and whenever the proxy reports it is not configured or unreachable,
 * Pro work is refused as unavailable — no charge, no delivery.
 */
export function proAvailability(): ProAvailability {
  return stateAvailability();
}

export function proAvailable(): boolean {
  return proAvailability() !== "unavailable";
}

/** Model state the proxy last reported: ready, loading, or not known yet. */
export function proModelStatus(): ProModelStatus {
  if (serverState === "ok") return "ready";
  if (serverState === "loading") return "loading";
  if (serverState === "unknown") return "unknown";
  return "unavailable";
}

export type ProHealthDetail = {
  health: ProHealth;
  configured: boolean;
  status: ProModelStatus;
  ownerTestAvailable: boolean;
  ownerTestUnlocked: boolean;
};

function applyOwnerFlags(data: {
  ownerTestAvailable?: unknown;
  ownerTestUnlocked?: unknown;
}): void {
  ownerTestAvailable = data.ownerTestAvailable === true;
  ownerTestUnlocked = ownerTestAvailable && data.ownerTestUnlocked === true;
  if (ownerTestToken && !ownerTestUnlocked) {
    // restored or stale token was not accepted by the server: drop it
    ownerTestToken = "";
    writeStoredOwnerToken("");
  }
}

/** GET /api/lexi-big/healthz: asks the platform proxy, which asks the server. */
export async function proHealthDetailed(
  signal?: AbortSignal,
): Promise<ProHealthDetail> {
  try {
    const res = await fetch(`${PLATFORM_PROXY_ROUTE}/healthz`, {
      signal,
      headers: ownerTestHeaders(),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: unknown;
      configured?: unknown;
      status?: unknown;
      ownerTestAvailable?: unknown;
      ownerTestUnlocked?: unknown;
    } | null;
    if (!res.ok || data === null) {
      serverState = "unreachable";
      return {
        health: "unreachable",
        configured: false,
        status: "unknown",
        ownerTestAvailable,
        ownerTestUnlocked,
      };
    }
    applyOwnerFlags(data);
    if (data.configured === false || data.ok !== true) {
      const configured = data.configured === true;
      serverState = configured ? "unreachable" : "unconfigured";
      return {
        health: configured ? "unreachable" : "unconfigured",
        configured,
        status: "unavailable",
        ownerTestAvailable,
        ownerTestUnlocked,
      };
    }
    serverState = data.status === "loading" ? "loading" : "ok";
    return {
      health: "ok",
      configured: true,
      status: serverState === "loading" ? "loading" : "ready",
      ownerTestAvailable,
      ownerTestUnlocked,
    };
  } catch {
    serverState = "unreachable";
    return {
      health: "unreachable",
      configured: false,
      status: "unknown",
      ownerTestAvailable,
      ownerTestUnlocked,
    };
  }
}

export async function proHealth(signal?: AbortSignal): Promise<ProHealth> {
  return (await proHealthDetailed(signal)).health;
}

type ErrorEnvelope = {
  ok?: unknown;
  error?: unknown;
  text?: unknown;
  data?: unknown;
  markdown?: unknown;
};

function readEnvelopeError(data: unknown): {
  code?: string;
  message?: string;
  upstreamCode?: string;
} {
  if (data && typeof data === "object" && "error" in data) {
    const error = (data as { error?: unknown }).error;
    if (typeof error === "string") return { message: error };
    if (error && typeof error === "object") {
      const { code, message, upstreamCode } = error as {
        code?: unknown;
        message?: unknown;
        upstreamCode?: unknown;
      };
      return {
        code: typeof code === "string" ? code : undefined,
        message: typeof message === "string" ? message : undefined,
        upstreamCode:
          typeof upstreamCode === "string" ? upstreamCode : undefined,
      };
    }
  }
  return {};
}

function failureFromEnvelope(
  data: unknown,
  status: number,
): { ok: false; error: string; code?: ChatErrorCode } {
  const { code, message, upstreamCode } = readEnvelopeError(data);
  const mapped = taxonomyCode(code ?? upstreamCode);
  if (code || message) {
    return {
      ok: false,
      error: friendlyProError(code ?? upstreamCode, message, upstreamCode),
      code: mapped,
    };
  }
  return {
    ok: false,
    error: `The Pro server answered ${status}.`,
    code: status === 504 ? "upstream_timeout" : "upstream_rejected",
  };
}

function successFromEnvelope(data: unknown): ProRunResult {
  const envelope = data as ErrorEnvelope | null;
  if (
    envelope &&
    typeof envelope.text === "string" &&
    envelope.text.length > 0
  ) {
    const result: {
      ok: true;
      text: string;
      data?: unknown;
      markdown?: string;
    } = {
      ok: true,
      text: envelope.text,
    };
    if (envelope.data !== undefined) result.data = envelope.data;
    if (typeof envelope.markdown === "string")
      result.markdown = envelope.markdown;
    return result;
  }
  return {
    ok: false,
    error: "The Pro server answered without a message.",
    code: "upstream_rejected",
  };
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return error instanceof Error && error.name === "AbortError";
}

/**
 * One non-streaming Pro request: POST /run through the platform proxy with the
 * Lexi Big contract body {task, user, instruction?, document?, history?, maxTokens?}.
 */
export async function proRun(
  input: ProRequest,
  signal?: AbortSignal,
): Promise<ProRunResult> {
  if (!proAvailable())
    return {
      ok: false,
      error: PRO_UNAVAILABLE_MESSAGE,
      code: "proxy_unconfigured",
    };
  try {
    const res = await fetch(`${PLATFORM_PROXY_ROUTE}/run`, {
      method: "POST",
      headers: ownerTestHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(input),
      signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return failureFromEnvelope(data, res.status);
    return successFromEnvelope(data);
  } catch (error) {
    if (isAbortError(error, signal)) {
      return {
        ok: false,
        error: PRO_STOPPED_MESSAGE,
        code: "cancelled",
        cancelled: true,
      };
    }
    return {
      ok: false,
      error: PROXY_UNREACHABLE_MESSAGE,
      code: "upstream_unreachable",
    };
  }
}

export type ProStreamOptions = {
  signal?: AbortSignal;
  /** Called with each token as it arrives; with the state change start/done/error. */
  onToken?: (text: string) => void;
  onEvent?: (event: { type: "start" | "token" | "done" | "error" }) => void;
};

export type ParsedSse = { event: string; data: string };

/** Splits buffered SSE text into complete events; returns the unfinished tail. */
export function parseSseChunks(buffer: string): {
  events: ParsedSse[];
  rest: string;
} {
  const events: ParsedSse[] = [];
  const normalized = buffer.replace(/\r\n/g, "\n");
  const blocks = normalized.split("\n\n");
  const rest = blocks.pop() ?? "";
  for (const block of blocks) {
    let event = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith(":")) continue;
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:"))
        dataLines.push(line.slice(5).trimStart());
    }
    if (dataLines.length > 0)
      events.push({ event, data: dataLines.join("\n") });
  }
  return { events, rest };
}

/**
 * Streaming Pro request: POST /stream through the platform proxy. Emits tokens
 * through onToken, resolves with the final done payload, or with a clean failure
 * (including cancellation when the browser aborts, keeping the text received so far).
 */
export async function proStream(
  input: ProRequest,
  options: ProStreamOptions = {},
): Promise<ProRunResult> {
  const { signal, onToken, onEvent } = options;
  if (!proAvailable())
    return {
      ok: false,
      error: PRO_UNAVAILABLE_MESSAGE,
      code: "proxy_unconfigured",
    };
  let received = "";
  let doneResult: ProRunResult | null = null;
  const pendingError: {
    current: { ok: false; error: string; code?: ChatErrorCode } | null;
  } = { current: null };
  const getStreamError = () => pendingError.current;
  try {
    const res = await fetch(`${PLATFORM_PROXY_ROUTE}/stream`, {
      method: "POST",
      headers: ownerTestHeaders({
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      }),
      body: JSON.stringify(input),
      signal,
    });
    const contentType = res.headers.get("content-type") ?? "";
    if (!res.ok || !contentType.includes("text/event-stream") || !res.body) {
      const data = await res.json().catch(() => null);
      const failure = failureFromEnvelope(data, res.status);
      onEvent?.({ type: "error" });
      return failure;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    const handle = (parsed: ParsedSse) => {
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(parsed.data) as Record<string, unknown>;
      } catch {
        data = {};
      }
      if (parsed.event === "start") {
        onEvent?.({ type: "start" });
      } else if (parsed.event === "token") {
        const text = typeof data.text === "string" ? data.text : "";
        if (text.length > 0) {
          received += text;
          onToken?.(text);
          onEvent?.({ type: "token" });
        }
      } else if (parsed.event === "done") {
        onEvent?.({ type: "done" });
        if (typeof data.text === "string" && data.text.length > 0) {
          doneResult = { ok: true, text: data.text };
          if (data.data !== undefined) doneResult.data = data.data;
          if (typeof data.markdown === "string")
            doneResult.markdown = data.markdown;
        } else if (received.length > 0) {
          doneResult = { ok: true, text: received };
        } else {
          doneResult = {
            ok: false,
            error: "The Pro server answered without a message.",
            code: "upstream_rejected",
          };
        }
      } else if (parsed.event === "error") {
        onEvent?.({ type: "error" });
        const { code, message, upstreamCode } = readEnvelopeError(data);
        const mapped = taxonomyCode(code ?? upstreamCode);
        pendingError.current = {
          ok: false,
          error: friendlyProError(code ?? upstreamCode, message, upstreamCode),
          code: mapped,
        };
      }
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseSseChunks(buffer);
      buffer = parsed.rest;
      for (const event of parsed.events) {
        handle(event);
        const failed = getStreamError();
        if (failed) {
          await reader.cancel().catch(() => {});
          return {
            ok: false,
            error: failed.error,
            code: failed.code,
            text: received,
          };
        }
      }
      if (doneResult) {
        // The contract ends the stream right after done; release the connection.
        await reader.cancel().catch(() => {});
        return doneResult;
      }
    }
    buffer += decoder.decode();
    if (buffer.trim().length > 0) {
      const parsed = parseSseChunks(`${buffer}\n\n`);
      for (const event of parsed.events) handle(event);
    }
    const failed = getStreamError();
    if (failed)
      return {
        ok: false,
        error: failed.error,
        code: failed.code,
        text: received,
      };
    if (doneResult) return doneResult;
    return {
      ok: false,
      error: "The Pro server closed the stream before answering.",
      code: "upstream_unreachable",
      text: received,
    };
  } catch (error) {
    if (isAbortError(error, signal)) {
      onEvent?.({ type: "error" });
      return {
        ok: false,
        error: PRO_STOPPED_MESSAGE,
        code: "cancelled",
        cancelled: true,
        text: received,
      };
    }
    onEvent?.({ type: "error" });
    return {
      ok: false,
      error: PROXY_UNREACHABLE_MESSAGE,
      code: "upstream_unreachable",
      text: received,
    };
  }
}

/** The only fields allowed in a Pro request's metadata or logs. */
export type ProRunMetadata = {
  capabilityId: string;
  pageCount: number;
  startedAt: number;
};

export function proRunMetadata(
  capabilityId: string,
  pageCount: number,
  startedAt = Date.now(),
): ProRunMetadata {
  return { capabilityId, pageCount, startedAt };
}
