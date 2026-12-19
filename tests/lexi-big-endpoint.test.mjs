// The browser seam for Lexi Big: same-origin platform proxy only.
// The browser never holds a URL or a token; it asks /api/lexi-big/healthz, and
// until that answers configured+ok every Pro request is refused as unavailable
// (no charge, no delivery, no stand-in). /run and /stream carry the Lexi Big
// contract body {task, user, instruction?, document?, history?, maxTokens?}.

import test from "node:test";
import assert from "node:assert/strict";
import {
  OWNER_TEST_HEADER,
  OWNER_TEST_REJECTED_MESSAGE,
  OWNER_TEST_UNAVAILABLE_MESSAGE,
  PLATFORM_PROXY_ROUTE,
  PRO_UNAVAILABLE_MESSAGE,
  PROXY_BUSY_MESSAGE,
  PROXY_LOADING_MESSAGE,
  PROXY_NOT_CONNECTED_MESSAGE,
  PROXY_UNREACHABLE_MESSAGE,
  clearOwnerTest,
  ownerTestStatus,
  proAvailability,
  proAvailable,
  proHealth,
  proHealthDetailed,
  proModelStatus,
  proOwnerTestActive,
  proProxyRoute,
  proRun,
  proRunMetadata,
  proStream,
  resetProState,
  unlockOwnerTest,
} from "../src/core/engines/proEngine.ts";
import {
  resetRouteContext,
  setRouteContext,
} from "../src/core/router/routeContext.ts";
import { gate, resetInFlight } from "../src/core/router/runGate.ts";
import { runCapability, runChatTurn } from "../src/core/engines/setup.ts";

const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const sseResponse = (chunks) => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return Promise.resolve(
    new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    }),
  );
};

// Runs proHealth against a stubbed fetch, then restores fetch.
const healthWith = async (body) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.equal(String(url), `${PLATFORM_PROXY_ROUTE}/healthz`);
    return jsonResponse(body);
  };
  try {
    return await proHealth();
  } finally {
    globalThis.fetch = originalFetch;
  }
};
const proxyReady = (status = "ready") =>
  healthWith({ ok: true, configured: true, status });

test.afterEach(() => {
  resetProState();
  resetRouteContext();
  resetInFlight();
});

test("the seam is the same-origin platform proxy and starts refused", () => {
  assert.equal(PLATFORM_PROXY_ROUTE, "/api/lexi-big");
  assert.equal(proProxyRoute(), "/api/lexi-big");
  assert.equal(proAvailability(), "unavailable");
  assert.equal(proAvailable(), false);
  assert.equal(proModelStatus(), "unknown");
});

test("healthz states map to availability: unconfigured/unreachable refuse, ok awake, loading sleeping", async () => {
  assert.equal(
    await healthWith({ ok: false, configured: false }),
    "unconfigured",
  );
  assert.equal(proAvailability(), "unavailable");
  assert.equal(proModelStatus(), "unavailable");

  assert.equal(
    await healthWith({ ok: true, configured: true, status: "loading" }),
    "ok",
  );
  assert.equal(proAvailability(), "sleeping");
  assert.equal(proModelStatus(), "loading");

  assert.equal(await proxyReady(), "ok");
  assert.equal(proAvailability(), "awake");
  assert.equal(proModelStatus(), "ready");

  // Network failure: clean unreachable, still refused.
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("connection refused");
  };
  try {
    assert.equal(await proHealth(), "unreachable");
    assert.equal(proAvailability(), "unavailable");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("the gate refuses paid work until the proxy reports configured, then lets it through as pro", async () => {
  const context = { plan: "pro", mode: "server", device: "unknown" };
  await healthWith({ ok: false, configured: false });
  const refused = gate("edit-text-ai", context);
  assert.equal(refused.action, "refuse");
  assert.equal(refused.reason, "pro_unavailable");
  assert.equal(refused.message, PRO_UNAVAILABLE_MESSAGE);
  assert.equal(refused.charge, false);

  await proxyReady();
  const allowed = gate("edit-text-ai", context);
  assert.equal(allowed.action, "run");
  assert.equal(allowed.decision.engine, "pro");
});

test("a run while the proxy is unconfigured delivers nothing and charges nothing", async () => {
  await healthWith({ ok: false, configured: false });
  setRouteContext({ plan: "pro", mode: "server", device: "unknown" });
  const outcome = await runCapability(
    "edit-text-ai",
    {
      files: [{ name: "a.pdf", bytes: new Uint8Array(8) }],
      instructions: "change the rent",
    },
    "lexi big gate",
  );
  assert.equal(outcome.status, "unavailable");
  assert.equal(outcome.ok, false);
  assert.deepEqual(outcome.outputs, []);
  assert.equal(outcome.message, PRO_UNAVAILABLE_MESSAGE);
});

test("proRun posts the contract body to the proxy route and returns {text}", async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return jsonResponse({
      ok: true,
      task: "summarize",
      text: "hello",
      usage: {},
      finishReason: "stop",
    });
  };
  try {
    await proxyReady();
    const out = await proRun({
      task: "summarize",
      user: "summarize this",
      document: { pages: [{ page: 1, text: "Invoice total 42" }] },
    });
    assert.equal(out.ok, true);
    assert.equal(out.ok === true && out.text, "hello");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "/api/lexi-big/run");
    assert.equal(calls[0].init.method, "POST");
    const body = JSON.parse(calls[0].init.body);
    assert.deepEqual(Object.keys(body).sort(), ["document", "task", "user"]);
    const headers = new Headers(calls[0].init.headers);
    assert.equal(
      headers.get("Authorization"),
      null,
      "the browser never sends a bearer token",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("proRun maps contract errors and network failures to clean sentences", async () => {
  const originalFetch = globalThis.fetch;
  try {
    await proxyReady();
    globalThis.fetch = async () =>
      jsonResponse(
        {
          ok: false,
          error: { code: "model_busy", message: "internal detail" },
        },
        503,
      );
    assert.deepEqual(await proRun({ task: "chat", user: "hi" }), {
      ok: false,
      error: PROXY_BUSY_MESSAGE,
      code: "upstream_rejected",
    });
    globalThis.fetch = async () =>
      jsonResponse(
        { ok: false, error: { code: "teapot", message: "rate limited" } },
        429,
      );
    const unknownCode = await proRun({ task: "chat", user: "hi" });
    assert.equal(unknownCode.ok, false);
    assert.equal(unknownCode.ok === false && unknownCode.error, "rate limited");
    assert.equal(
      unknownCode.ok === false && unknownCode.code,
      "upstream_rejected",
    );
    globalThis.fetch = async () =>
      jsonResponse(
        { ok: false, error: { code: "pro_unavailable", message: "x" } },
        503,
      );
    const notConnected = await proRun({ task: "chat", user: "hi" });
    assert.equal(
      notConnected.ok === false && notConnected.error,
      PROXY_NOT_CONNECTED_MESSAGE,
    );
    assert.equal(
      notConnected.ok === false && notConnected.code,
      "proxy_unconfigured",
    );
    globalThis.fetch = async () => {
      throw new Error("down");
    };
    const offline = await proRun({ task: "chat", user: "hi" });
    assert.equal(offline.ok, false);
    assert.equal(
      offline.ok === false && offline.error,
      PROXY_UNREACHABLE_MESSAGE,
    );
    assert.equal(offline.ok === false && offline.code, "upstream_unreachable");
    assert.equal(offline.ok === false && offline.error.includes("down"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("proRun refuses before any fetch while the proxy is not configured", async () => {
  let fetched = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetched = true;
    return jsonResponse({ ok: true, text: "x" });
  };
  try {
    await healthWith({ ok: false, configured: false });
    const out = await proRun({ task: "chat", user: "hi" });
    assert.equal(out.ok, false);
    assert.equal(out.ok === false && out.error, PRO_UNAVAILABLE_MESSAGE);
    assert.equal(out.ok === false && out.code, "proxy_unconfigured");
    assert.equal(fetched, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("proStream forwards tokens from SSE start/token/done and returns the final text", async () => {
  const originalFetch = globalThis.fetch;
  const events = [];
  const tokens = [];
  let seen;
  globalThis.fetch = async (url, init) => {
    seen = { url: String(url), init };
    return sseResponse([
      'event: start\ndata: {"ok":true,"task":"chat"}\n\n',
      'event: token\ndata: {"text":"Hel"}\n\n',
      "event: tok",
      'en\ndata: {"text":"lo"}\n\n',
      'event: done\ndata: {"ok":true,"task":"chat","text":"Hello","usage":{},"finishReason":"stop"}\n\n',
    ]);
  };
  try {
    await proxyReady();
    const out = await proStream(
      { task: "chat", user: "hi" },
      {
        onToken: (text) => tokens.push(text),
        onEvent: (event) => events.push(event.type),
      },
    );
    assert.deepEqual(out, { ok: true, text: "Hello" });
    assert.deepEqual(tokens, ["Hel", "lo"]);
    assert.deepEqual(events, ["start", "token", "token", "done"]);
    assert.equal(seen.url, "/api/lexi-big/stream");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("proStream maps an SSE error event and a non-stream error body", async () => {
  const originalFetch = globalThis.fetch;
  try {
    await proxyReady();
    globalThis.fetch = async () =>
      sseResponse([
        'event: start\ndata: {"ok":true}\n\n',
        'event: token\ndata: {"text":"par"}\n\n',
        'event: error\ndata: {"ok":false,"error":{"code":"model_loading","message":"not yet"}}\n\n',
      ]);
    const out = await proStream({ task: "chat", user: "hi" });
    assert.deepEqual(out, {
      ok: false,
      error: PROXY_LOADING_MESSAGE,
      code: "upstream_rejected",
      text: "par",
    });

    globalThis.fetch = async () =>
      jsonResponse(
        { ok: false, error: { code: "model_busy", message: "busy" } },
        503,
      );
    const busy = await proStream({ task: "chat", user: "hi" });
    assert.equal(busy.ok, false);
    assert.equal(busy.ok === false && busy.error, PROXY_BUSY_MESSAGE);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("proStream cancellation aborts the request and keeps the text received so far", async () => {
  const originalFetch = globalThis.fetch;
  const controller = new AbortController();
  const encoder = new TextEncoder();
  let abortObserved = false;
  globalThis.fetch = async (url, init) => {
    const stream = new ReadableStream({
      start(streamController) {
        streamController.enqueue(
          encoder.encode('event: start\ndata: {"ok":true}\n\n'),
        );
        streamController.enqueue(
          encoder.encode('event: token\ndata: {"text":"Half"}\n\n'),
        );
        init.signal.addEventListener("abort", () => {
          abortObserved = true;
          streamController.error(new DOMException("aborted", "AbortError"));
        });
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    });
  };
  try {
    await proxyReady();
    const outPromise = proStream(
      { task: "chat", user: "long answer please" },
      { signal: controller.signal },
    );
    setTimeout(() => controller.abort(), 10);
    const out = await outPromise;
    assert.equal(abortObserved, true);
    assert.equal(out.ok, false);
    assert.equal(out.ok === false && out.cancelled, true);
    assert.equal(out.ok === false && out.text, "Half");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("runChatTurn refuses a real tool request through the gate before any fetch", async () => {
  let fetched = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetched = true;
    return jsonResponse({ ok: true, text: "x" });
  };
  try {
    await proxyReady();
    setRouteContext({ plan: "free" });
    const out = await runChatTurn("summarize this contract and list the risks");
    assert.equal(out.ok, false);
    assert.equal(out.text, "This is a Pro service. Upgrade to Pro to run it.");
    assert.equal(fetched, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a free greeting is chat, not a tool run: no gate, no proxy call, honest unavailable", async () => {
  let fetched = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetched = true;
    return jsonResponse({ ok: true, text: "x" });
  };
  try {
    await proxyReady();
    setRouteContext({
      plan: "free",
      credits: 0,
      mode: "server",
      device: "unknown",
    });
    const { LEXI_SMALL_UNAVAILABLE } =
      await import("../src/core/router/chatIntent.ts");
    const out = await runChatTurn(
      "\u0645\u0631\u062d\u0628\u0627 \u0645\u0646 \u0623\u0646\u062a\u061f",
    );
    assert.equal(out.ok, false);
    assert.equal(out.text, LEXI_SMALL_UNAVAILABLE);
    assert.equal(out.code, "small_unavailable");
    assert.equal(fetched, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("owner-unlocked Server mode routes greeting and identity chat to Lexi Big; Local mode stays Small", async () => {
  await proxyReady();
  const { restore } = ownerHealthStub({ available: true });
  try {
    assert.deepEqual(await unlockOwnerTest(OWNER_FIXTURE), { ok: true });
  } finally {
    restore();
  }
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return sseResponse([
      'event: start\ndata: {"ok":true}\n\n',
      'event: token\ndata: {"text":"Hello from Big"}\n\n',
      'event: done\ndata: {"ok":true,"text":"Hello from Big"}\n\n',
    ]);
  };
  try {
    // Owner test bypasses plan and credit refusals for testing.
    setRouteContext({
      plan: "free",
      credits: 0,
      mode: "server",
      device: "unknown",
    });
    const greeting = await runChatTurn("hello");
    assert.equal(greeting.ok, true);
    assert.equal(greeting.text, "Hello from Big");
    assert.equal(greeting.code, undefined);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.user, "hello");

    const identity = await runChatTurn("who are you?");
    assert.equal(identity.ok, true);
    assert.equal(calls.length, 2);

    const document = await runChatTurn(
      "summarize this",
      "chat-pdf",
      undefined,
      {
        task: "summarize",
        document: { pages: [{ page: 1, text: "hello" }] },
      },
    );
    assert.equal(document.ok, true);
    assert.equal(calls.length, 3);

    setRouteContext({
      plan: "free",
      credits: 0,
      mode: "local",
      device: "strong",
    });
    const local = await runChatTurn("hello");
    assert.equal(local.ok, false);
    assert.equal(local.code, "small_unavailable");
    assert.equal(calls.length, 3);

    const localTask = await runChatTurn(
      "summarize this",
      "chat-pdf",
      undefined,
      {
        task: "summarize",
        document: { pages: [{ page: 1, text: "hello" }] },
      },
    );
    assert.equal(localTask.ok, false);
    assert.match(localTask.text, /never calls Lexi Big on the server/);
    assert.equal(calls.length, 3);
  } finally {
    restore();
    globalThis.fetch = originalFetch;
    clearOwnerTest();
  }
});

test("owner-unlocked bridge failure carries an upstream code, never small_unavailable", async () => {
  await proxyReady();
  const { restore } = ownerHealthStub({ available: true });
  try {
    assert.deepEqual(await unlockOwnerTest(OWNER_FIXTURE), { ok: true });
  } finally {
    restore();
  }
  const originalFetch = globalThis.fetch;
  try {
    setRouteContext({
      plan: "free",
      credits: 5,
      mode: "server",
      device: "unknown",
    });
    globalThis.fetch = async () => {
      throw new TypeError("fetch failed");
    };
    const unreachable = await runChatTurn("hello");
    assert.equal(unreachable.ok, false);
    assert.equal(unreachable.code, "upstream_unreachable");
    assert.notEqual(unreachable.text, "Lexi Small chat is not available yet.");

    globalThis.fetch = async () =>
      jsonResponse(
        { ok: false, error: { code: "owner_locked", message: "x" } },
        403,
      );
    const locked = await runChatTurn("hello");
    assert.equal(locked.ok, false);
    assert.equal(locked.code, "owner_locked");

    globalThis.fetch = async () =>
      jsonResponse(
        { ok: false, error: { code: "proxy_unconfigured", message: "x" } },
        503,
      );
    const unconfigured = await runChatTurn("hello");
    assert.equal(unconfigured.ok, false);
    assert.equal(unconfigured.code, "proxy_unconfigured");

    globalThis.fetch = async () =>
      jsonResponse(
        { ok: false, error: { code: "upstream_timeout", message: "x" } },
        504,
      );
    const timeout = await runChatTurn("hello");
    assert.equal(timeout.ok, false);
    assert.equal(timeout.code, "upstream_timeout");

    globalThis.fetch = async () =>
      jsonResponse(
        { ok: false, error: { code: "upstream_rejected", message: "x" } },
        502,
      );
    const rejected = await runChatTurn("hello");
    assert.equal(rejected.ok, false);
    assert.equal(rejected.code, "upstream_rejected");
  } finally {
    globalThis.fetch = originalFetch;
    setRouteContext({
      plan: "free",
      credits: 5,
      mode: "server",
      device: "unknown",
    });
    clearOwnerTest();
  }
});

test("Server-mode chat streams through the proxy with history, and a document task sends its document", async () => {
  const originalFetch = globalThis.fetch;
  const bodies = [];
  globalThis.fetch = async (url, init) => {
    bodies.push({ url: String(url), body: JSON.parse(init.body) });
    return sseResponse([
      'event: start\ndata: {"ok":true}\n\n',
      'event: token\ndata: {"text":"Answer"}\n\n',
      'event: done\ndata: {"ok":true,"text":"Answer"}\n\n',
    ]);
  };
  try {
    await proxyReady();
    setRouteContext({
      plan: "pro",
      mode: "server",
      device: "unknown",
      credits: 5,
    });
    const tokens = [];
    const chat = await runChatTurn(
      "what is in this invoice?",
      "chat-pdf",
      undefined,
      {
        history: [
          { role: "user", content: "earlier" },
          { role: "assistant", content: "reply" },
        ],
        onToken: (text) => tokens.push(text),
      },
    );
    assert.equal(chat.ok, true);
    assert.equal(chat.text, "Answer");
    assert.deepEqual(tokens, ["Answer"]);
    assert.equal(bodies[0].url, "/api/lexi-big/stream");
    assert.deepEqual(bodies[0].body, {
      task: "chat",
      user: "what is in this invoice?",
      history: [
        { role: "user", content: "earlier" },
        { role: "assistant", content: "reply" },
      ],
    });

    const doc = await runChatTurn("extract tables", "chat-pdf", undefined, {
      task: "extract_tables",
      document: { pages: [{ page: 1, text: "| a | b |" }] },
    });
    assert.equal(doc.ok, true);
    assert.equal(bodies[1].body.task, "extract_tables");
    assert.deepEqual(bodies[1].body.document, {
      pages: [{ page: 1, text: "| a | b |" }],
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Pro metadata carries no document text and no host or token", async () => {
  await proxyReady();
  const metadata = proRunMetadata("edit-text-ai", 3, 1700000000000);
  assert.deepEqual(Object.keys(metadata).sort(), [
    "capabilityId",
    "pageCount",
    "startedAt",
  ]);
  const serialized = JSON.stringify(metadata);
  assert.equal(serialized.toLowerCase().includes("token"), false);
  assert.equal(serialized.includes("example.com"), false);
});

const OWNER_FIXTURE = ["owner", "test", "fixture", "0123456789abcdef"].join(
  "-",
);
const ownerHealthStub = ({ available = true, accepted = OWNER_FIXTURE }) => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const headers = new Headers(init?.headers);
    const supplied = headers.get(OWNER_TEST_HEADER) ?? "";
    calls.push({ url: String(url), supplied });
    return jsonResponse({
      ok: true,
      configured: true,
      status: "mock",
      ownerTestAvailable: available,
      ownerTestUnlocked: available && supplied === accepted,
    });
  };
  return { calls, restore: () => (globalThis.fetch = originalFetch) };
};

test("owner test: absent env means unlock is unavailable and the free plan stays refused", async () => {
  await proxyReady();
  const { calls, restore } = ownerHealthStub({ available: false });
  try {
    const result = await unlockOwnerTest(OWNER_FIXTURE);
    assert.deepEqual(result, {
      ok: false,
      error: OWNER_TEST_UNAVAILABLE_MESSAGE,
    });
    assert.equal(calls.length, 1);
    assert.equal(proOwnerTestActive(), false);
    assert.deepEqual(ownerTestStatus(), { available: false, unlocked: false });
    const refused = gate("chat-pdf", {
      plan: "free",
      mode: "server",
      device: "unknown",
    });
    assert.equal(refused.action, "refuse");
    assert.equal(refused.reason, "upgrade_required");
  } finally {
    restore();
  }
});

test("owner test: wrong token is validated and rejected server-side; nothing unlocks or is sent", async () => {
  await proxyReady();
  const { calls, restore } = ownerHealthStub({ available: true });
  try {
    const result = await unlockOwnerTest("wrong-token-0123456789abcdef");
    assert.equal(result.ok, false);
    assert.equal(
      result.ok === false && result.error,
      OWNER_TEST_REJECTED_MESSAGE,
    );
    assert.equal(calls[0].supplied, "wrong-token-0123456789abcdef");
    assert.equal(proOwnerTestActive(), false);
    const refused = gate("chat-pdf", {
      plan: "free",
      mode: "server",
      device: "unknown",
    });
    assert.equal(refused.action, "refuse");
    assert.equal(refused.reason, "upgrade_required");
  } finally {
    restore();
  }
});

test("owner test: server-accepted token bypasses only the plan refusal and is sent on run and stream", async () => {
  await proxyReady();
  const { restore } = ownerHealthStub({ available: true });
  try {
    const result = await unlockOwnerTest(OWNER_FIXTURE);
    assert.deepEqual(result, { ok: true });
  } finally {
    restore();
  }
  assert.equal(proOwnerTestActive(), true);
  assert.deepEqual(ownerTestStatus(), { available: true, unlocked: true });

  const allowed = gate("chat-pdf", {
    plan: "free",
    mode: "server",
    device: "unknown",
  });
  assert.equal(allowed.action, "run");
  assert.equal(allowed.decision.engine, "pro");

  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), headers: new Headers(init.headers) });
    if (String(url).endsWith("/stream")) {
      return sseResponse([
        'event: start\ndata: {"task":"chat"}\n\n',
        'event: token\ndata: {"text":"hi"}\n\n',
        "event: done\ndata: {}\n\n",
      ]);
    }
    return jsonResponse({ ok: true, task: "summarize", text: "ok" });
  };
  try {
    const run = await proRun({
      task: "document_qa",
      user: "what is the total?",
      document: { pages: [{ page: 1, text: "Invoice total 42" }] },
    });
    assert.equal(run.ok, true);
    assert.equal(calls[0].headers.get(OWNER_TEST_HEADER), OWNER_FIXTURE);
    const tokens = [];
    const stream = await proStream(
      { task: "chat", user: "hello" },
      { onToken: (t) => tokens.push(t) },
    );
    assert.equal(stream.ok, true);
    assert.equal(tokens.join(""), "hi");
    assert.equal(calls[1].headers.get(OWNER_TEST_HEADER), OWNER_FIXTURE);
  } finally {
    globalThis.fetch = originalFetch;
  }

  clearOwnerTest();
  assert.equal(proOwnerTestActive(), false);
  const relocked = gate("chat-pdf", {
    plan: "free",
    mode: "server",
    device: "unknown",
  });
  assert.equal(relocked.action, "refuse");
  assert.equal(relocked.reason, "upgrade_required");
});

test("owner test: a restored token is dropped when the server no longer accepts it", async () => {
  await proxyReady();
  const { calls, restore } = ownerHealthStub({ available: true });
  try {
    assert.deepEqual(await unlockOwnerTest(OWNER_FIXTURE), { ok: true });
  } finally {
    restore();
  }
  assert.equal(proOwnerTestActive(), true);

  // Server rotated the token: the next healthz sends the stored token and gets a no.
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), `${PLATFORM_PROXY_ROUTE}/healthz`);
    const supplied = new Headers(init?.headers).get(OWNER_TEST_HEADER) ?? "";
    return jsonResponse({
      ok: true,
      configured: true,
      status: "mock",
      ownerTestAvailable: true,
      ownerTestUnlocked: supplied === "rotated-owner-token-0123456789",
    });
  };
  try {
    const detail = await proHealthDetailed();
    assert.equal(detail.ownerTestUnlocked, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(proOwnerTestActive(), false);
  assert.equal(calls.length, 1);
  const refused = gate("chat-pdf", {
    plan: "free",
    mode: "server",
    device: "unknown",
  });
  assert.equal(refused.action, "refuse");
  assert.equal(refused.reason, "upgrade_required");
});
