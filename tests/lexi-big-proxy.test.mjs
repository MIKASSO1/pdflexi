// The platform proxy for Lexi Big: server-side env only, task validation,
// payload cap, secret header forwarding, error mapping, SSE forwarding,
// upstream cancellation on browser abort, and no prompt logging. The last block
// drives the proxy against the real Python Lexi Big server in mock mode.

import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { readFile } from "node:fs/promises";
import {
  OWNER_TEST_MIN_LENGTH,
  PROXY_NOT_CONFIGURED_MESSAGE,
  PROXY_ROUTE,
  UPSTREAM_BAD_RESPONSE_MESSAGE,
  UPSTREAM_TIMEOUT_MESSAGE,
  UPSTREAM_UNAUTHORIZED_MESSAGE,
  UPSTREAM_UNREACHABLE_MESSAGE,
  handleProxy,
  ownerTestProblemFor,
  readProxyConfig,
  validatePayload,
} from "../server/lexiBigProxy.ts";
import { createNodeHandler } from "../server/nodeProxy.ts";
import { createHandler } from "../server/nodeAdapter.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENV = {
  LEXI_BIG_ENDPOINT_URL: "https://lexi.example.test/",
  LEXI_BIG_BEARER_TOKEN: "server-secret-token",
};

const post = (route, body, headers = {}) =>
  new Request(`https://site.example.test${PROXY_ROUTE}/${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const jsonRes = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

test("config: empty/placeholder is unset, https ok, http only on loopback, credentials refused", () => {
  const empty = readProxyConfig({});
  assert.equal(empty.endpoint, null);
  assert.equal(empty.token, "");
  assert.equal(empty.maxBodyBytes, 1_000_000);

  const placeholder = readProxyConfig({
    LEXI_BIG_ENDPOINT_URL: "{{vault.endpoint}}",
    LEXI_BIG_BEARER_TOKEN: "{{vault.token}}",
  });
  assert.equal(placeholder.endpoint, null);
  assert.equal(placeholder.token, "");

  const https = readProxyConfig(ENV);
  assert.equal(https.endpoint, "https://lexi.example.test");
  assert.equal(https.token, "server-secret-token");
  assert.deepEqual(https.problems, []);

  const loopback = readProxyConfig({
    LEXI_BIG_ENDPOINT_URL: "http://127.0.0.1:8000/",
  });
  assert.equal(loopback.endpoint, "http://127.0.0.1:8000");

  const plainHttp = readProxyConfig({
    LEXI_BIG_ENDPOINT_URL: "http://lexi.example.test",
  });
  assert.equal(plainHttp.endpoint, null);
  assert.equal(plainHttp.problems.length, 1);

  const creds = readProxyConfig({
    LEXI_BIG_ENDPOINT_URL: "https://user:pw@lexi.example.test",
  });
  assert.equal(creds.endpoint, null);

  const limits = readProxyConfig({
    LEXI_BIG_PROXY_MAX_BODY_BYTES: "2048",
    LEXI_BIG_PROXY_TIMEOUT_MS: "1500",
  });
  assert.equal(limits.maxBodyBytes, 2048);
  assert.equal(limits.timeoutMs, 1500);
  const junk = readProxyConfig({
    LEXI_BIG_PROXY_MAX_BODY_BYTES: "-5",
    LEXI_BIG_PROXY_TIMEOUT_MS: "x",
  });
  assert.equal(junk.maxBodyBytes, 1_000_000);
  assert.equal(junk.timeoutMs, 30_000);
});

test("unconfigured proxy: healthz says not configured, run/stream refuse without calling upstream", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return jsonRes({ ok: true });
  };
  const health = await handleProxy(
    new Request(`https://x.test${PROXY_ROUTE}/healthz`),
    { env: {}, fetchImpl },
  );
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), {
    ok: false,
    configured: false,
    ownerTestAvailable: false,
    ownerTestUnlocked: false,
    ownerTestMinLength: 24,
    ownerTestProblem: "missing",
  });

  for (const route of ["run", "stream"]) {
    const res = await handleProxy(
      post(route, { task: "chat", user: "hello" }),
      { env: {}, fetchImpl },
    );
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.error.code, "proxy_unconfigured");
    assert.equal(body.error.message, PROXY_NOT_CONFIGURED_MESSAGE);
  }
  assert.equal(calls, 0);
});

test("route and method errors are clean JSON", async () => {
  const missing = await handleProxy(
    new Request(`https://x.test${PROXY_ROUTE}/nope`),
    { env: {} },
  );
  assert.equal(missing.status, 404);
  const wrongMethod = await handleProxy(
    new Request(`https://x.test${PROXY_ROUTE}/run`),
    { env: ENV },
  );
  assert.equal(wrongMethod.status, 405);
  const healthPost = await handleProxy(post("healthz", {}), { env: ENV });
  assert.equal(healthPost.status, 405);
});

test("validation: task allowlist, forbidden fields, document shape, JSON and body cap", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return jsonRes({ ok: true });
  };
  const cases = [
    [{ task: "chat", user: "hi", model: "qwen" }, 400, "invalid_request"],
    [{ task: "chat", user: "hi", system: "override" }, 400, "invalid_request"],
    [{ task: "chat", user: "hi", token: "x" }, 400, "invalid_request"],
    [{ task: "chat" }, 400, "invalid_request"],
    [{ task: "chat", user: "   " }, 400, "invalid_request"],
    [{ task: "math", user: "hi" }, 400, "unsupported_task"],
    [{ task: 7, user: "hi" }, 400, "unsupported_task"],
    [{ task: "summarize", user: "hi" }, 400, "invalid_request"],
    [{ task: "summarize", user: "hi", document: {} }, 400, "invalid_request"],
    [
      {
        task: "summarize",
        user: "hi",
        document: { text: "a", pages: [{ page: 1, text: "b" }] },
      },
      400,
      "invalid_request",
    ],
    [
      { task: "summarize", user: "hi", document: { text: "   " } },
      400,
      "invalid_request",
    ],
    [
      { task: "summarize", user: "hi", document: { pages: [] } },
      400,
      "invalid_request",
    ],
    [
      {
        task: "extract_tables",
        user: "hi",
        document: {
          pages: [
            { page: 1, text: "a" },
            { page: 1, text: "b" },
          ],
        },
      },
      400,
      "invalid_request",
    ],
    [
      {
        task: "document_qa",
        user: "q",
        document: { pages: [{ page: 0, text: "a" }] },
      },
      400,
      "invalid_request",
    ],
    [{ task: "chat", user: "hi", maxTokens: 0 }, 400, "invalid_request"],
    [{ task: "chat", user: "hi", history: "nope" }, 400, "invalid_request"],
  ];
  for (const [body, status, code] of cases) {
    const res = await handleProxy(post("run", body), { env: ENV, fetchImpl });
    assert.equal(res.status, status, JSON.stringify(body));
    const payload = await res.json();
    assert.equal(payload.ok, false);
    assert.equal(payload.error.code, code, JSON.stringify(body));
  }
  const badJson = await handleProxy(post("run", "{not json"), {
    env: ENV,
    fetchImpl,
  });
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).error.code, "invalid_request");

  const smallCapEnv = { ...ENV, LEXI_BIG_PROXY_MAX_BODY_BYTES: "1024" };
  const huge = await handleProxy(
    post("run", { task: "chat", user: "x".repeat(2000) }),
    { env: smallCapEnv, fetchImpl },
  );
  assert.equal(huge.status, 413);
  assert.equal((await huge.json()).error.code, "document_too_large");
  assert.equal(calls, 0, "invalid requests never reach Lexi Big");
});

test("validation accepts the four contract tasks and rejects non-object bodies", () => {
  assert.equal(validatePayload({ task: "chat", user: "hi" }).ok, true);
  const summary = validatePayload({
    task: "summarize",
    user: "summarize",
    document: {
      pages: [
        { page: 2, text: "b" },
        { page: 1, text: "a" },
      ],
    },
    instruction: "short",
    maxTokens: 300,
    history: [{ role: "user", content: "earlier" }],
  });
  assert.equal(summary.ok, true);
  assert.deepEqual(Object.keys(summary.payload).sort(), [
    "document",
    "history",
    "instruction",
    "maxTokens",
    "task",
    "user",
  ]);
  assert.equal(validatePayload([]).ok, false);
  assert.equal(validatePayload(null).ok, false);
  assert.equal(
    validatePayload({
      task: "document_qa",
      user: "q",
      document: { text: "body", extra: 1 },
    }).ok,
    false,
  );
});

test("run: forwards the validated body with the server-side bearer header and passes the answer through", async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url: String(url), init };
    return jsonRes({
      ok: true,
      task: "chat",
      text: "hello back",
      usage: {},
      finishReason: "stop",
    });
  };
  const res = await handleProxy(post("run", { task: "chat", user: "hello" }), {
    env: ENV,
    fetchImpl,
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    ok: true,
    task: "chat",
    text: "hello back",
    usage: {},
    finishReason: "stop",
  });
  assert.equal(seen.url, "https://lexi.example.test/run");
  assert.equal(seen.init.method, "POST");
  assert.equal(seen.init.headers.Authorization, "Bearer server-secret-token");
  assert.equal(seen.init.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(seen.init.body), { task: "chat", user: "hello" });
});

test("run: upstream failures map to clean proxy errors", async () => {
  const env = ENV;
  const unauthorized = await handleProxy(
    post("run", { task: "chat", user: "hi" }),
    {
      env,
      fetchImpl: async () => jsonRes({ detail: "nope" }, 401),
    },
  );
  assert.equal(unauthorized.status, 502);
  const unauthBody = await unauthorized.json();
  assert.equal(unauthBody.error.code, "upstream_rejected");
  assert.equal(unauthBody.error.upstreamCode, "unauthorized");
  assert.equal(unauthBody.error.message, UPSTREAM_UNAUTHORIZED_MESSAGE);

  const busy = await handleProxy(post("run", { task: "chat", user: "hi" }), {
    env,
    fetchImpl: async () =>
      jsonRes(
        { ok: false, error: { code: "model_busy", message: "busy" } },
        503,
      ),
  });
  assert.equal(busy.status, 503);
  const busyBody = await busy.json();
  assert.equal(busyBody.error.code, "upstream_rejected");
  assert.equal(busyBody.error.upstreamCode, "model_busy");

  const html = await handleProxy(post("run", { task: "chat", user: "hi" }), {
    env,
    fetchImpl: async () =>
      new Response("<html>bad gateway</html>", {
        status: 502,
        headers: { "Content-Type": "text/html" },
      }),
  });
  assert.equal(html.status, 502);
  assert.equal(
    (await html.json()).error.message,
    UPSTREAM_BAD_RESPONSE_MESSAGE,
  );

  const offline = await handleProxy(post("run", { task: "chat", user: "hi" }), {
    env,
    fetchImpl: async () => {
      throw new TypeError("fetch failed");
    },
  });
  assert.equal(offline.status, 502);
  const offlineBody = await offline.json();
  assert.equal(offlineBody.error.code, "upstream_unreachable");
  assert.equal(offlineBody.error.message, UPSTREAM_UNREACHABLE_MESSAGE);

  const timeoutEnv = { ...env, LEXI_BIG_PROXY_TIMEOUT_MS: "1000" };
  const slow = await handleProxy(post("run", { task: "chat", user: "hi" }), {
    env: timeoutEnv,
    fetchImpl: (url, init) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      }),
  });
  assert.equal(slow.status, 504);
  const slowBody = await slow.json();
  assert.equal(slowBody.error.code, "upstream_timeout");
  assert.equal(slowBody.error.message, UPSTREAM_TIMEOUT_MESSAGE);
});

test("healthz: configured proxy forwards and reports only status/backend/modelProvider", async () => {
  let seen;
  const res = await handleProxy(
    new Request(`https://x.test${PROXY_ROUTE}/healthz`),
    {
      env: ENV,
      fetchImpl: async (url, init) => {
        seen = String(url);
        return jsonRes({
          ok: true,
          status: "loading",
          backend: "transformers",
          modelProvider: "qwen",
          host: "secret-host",
        });
      },
    },
  );
  assert.equal(seen, "https://lexi.example.test/healthz");
  assert.deepEqual(await res.json(), {
    ok: true,
    configured: true,
    status: "loading",
    backend: "transformers",
    modelProvider: "qwen",
    ownerTestAvailable: false,
    ownerTestUnlocked: false,
    ownerTestMinLength: 24,
    ownerTestProblem: "missing",
  });

  const down = await handleProxy(
    new Request(`https://x.test${PROXY_ROUTE}/healthz`),
    {
      env: ENV,
      fetchImpl: async () => {
        throw new Error("down");
      },
    },
  );
  assert.equal(down.status, 200);
  const downBody = await down.json();
  assert.equal(downBody.ok, false);
  assert.equal(downBody.configured, true);
});

test("logs carry metadata only: never the prompt, the token or a header", async () => {
  const entries = [];
  const secretPrompt = "PRIVATE-CLIENT-PROMPT-42";
  const res = await handleProxy(
    post("run", { task: "chat", user: secretPrompt }),
    {
      env: ENV,
      log: (entry) => entries.push(entry),
      fetchImpl: async () => jsonRes({ ok: true, task: "chat", text: "ok" }),
    },
  );
  assert.equal(res.status, 200);
  assert.equal(entries.length, 1);
  assert.deepEqual(Object.keys(entries[0]).sort(), [
    "durationMs",
    "method",
    "route",
    "status",
    "task",
  ]);
  assert.equal(entries[0].route, "/run");
  assert.equal(entries[0].task, "chat");
  const serialized = JSON.stringify(entries);
  assert.equal(serialized.includes(secretPrompt), false);
  assert.equal(serialized.includes("server-secret-token"), false);
});

test("stream: SSE bytes are forwarded unchanged and cancel() cancels the upstream request", async () => {
  const encoder = new TextEncoder();
  let upstreamCancelled = false;
  const fetchImpl = async (url, init) => {
    assert.equal(String(url), "https://lexi.example.test/stream");
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode('event: start\ndata: {"ok":true}\n\n'),
        );
        controller.enqueue(
          encoder.encode('event: token\ndata: {"text":"Hi"}\n\n'),
        );
      },
      cancel() {
        upstreamCancelled = true;
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    });
  };
  const res = await handleProxy(post("stream", { task: "chat", user: "hi" }), {
    env: ENV,
    fetchImpl,
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/event-stream/);
  assert.equal(res.headers.get("cache-control"), "no-cache, no-store");
  const reader = res.body.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  assert.equal(first, 'event: start\ndata: {"ok":true}\n\n');
  await reader.read();
  await reader.cancel();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(upstreamCancelled, true);
});

test("stream: a non-SSE upstream error becomes a JSON proxy error", async () => {
  const res = await handleProxy(post("stream", { task: "chat", user: "hi" }), {
    env: ENV,
    fetchImpl: async () =>
      jsonRes(
        { ok: false, error: { code: "model_busy", message: "busy" } },
        503,
      ),
  });
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), {
    ok: false,
    error: {
      code: "upstream_rejected",
      message: "busy",
      upstreamCode: "model_busy",
    },
  });
});

// ---- Contract proof against the real Lexi Big server (mock backend) ----

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const waitForHealth = async (url, tries = 80) => {
  for (let i = 0; i < tries; i += 1) {
    try {
      const res = await fetch(`${url}/healthz`);
      if (res.ok) return true;
    } catch {
      // still starting
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
};

test("contract: proxy + real mock server — healthz, chat stream, summarize, QA, tables, bad token", async (t) => {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const token = "contract-test-token";
  const child = spawn("python3", ["server.py"], {
    cwd: ROOT,
    env: {
      ...process.env,
      INFERENCE_BACKEND: "mock",
      LEXI_BIG_API_TOKEN: token,
      PORT: String(port),
      HOST: "127.0.0.1",
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let childErr = "";
  child.stderr.on("data", (chunk) => {
    childErr += chunk.toString();
  });
  t.after(() => child.kill("SIGTERM"));
  assert.equal(
    await waitForHealth(base),
    true,
    `mock server did not start: ${childErr.slice(0, 400)}`,
  );

  const env = { LEXI_BIG_ENDPOINT_URL: base, LEXI_BIG_BEARER_TOKEN: token };
  const logs = [];
  const call = (route, body, signal) =>
    handleProxy(
      new Request(`http://site.test${PROXY_ROUTE}/${route}`, {
        method: route === "healthz" ? "GET" : "POST",
        headers: { "Content-Type": "application/json" },
        body: route === "healthz" ? undefined : JSON.stringify(body),
        signal,
      }),
      { env, log: (entry) => logs.push(entry) },
    );

  const health = await (await call("healthz")).json();
  assert.deepEqual(health, {
    ok: true,
    configured: true,
    status: "mock",
    backend: "mock",
    modelProvider: "mock",
    ownerTestAvailable: false,
    ownerTestUnlocked: false,
    ownerTestMinLength: 24,
    ownerTestProblem: "missing",
  });

  const pages = [
    {
      page: 1,
      text: "Invoice 2026-014. Total due 1,240.00 USD. Payment is due on 30 March 2026.",
    },
    {
      page: 2,
      text: "Line items: consulting hours, support plan. VAT is included in the total.",
    },
  ];

  // chat through the SSE proxy
  const streamRes = await call("stream", { task: "chat", user: "hello there" });
  assert.equal(streamRes.status, 200);
  assert.match(streamRes.headers.get("content-type"), /text\/event-stream/);
  const sse = await streamRes.text();
  assert.match(sse, /event: start\n/);
  assert.match(sse, /event: token\n/);
  assert.match(sse, /event: done\n/);
  const doneLine = sse
    .split("\n")
    .find(
      (line) => line.startsWith("data: ") && line.includes('"finishReason"'),
    );
  const done = JSON.parse(doneLine.slice(6));
  assert.equal(done.ok, true);
  assert.match(done.text, /Mock reply \(no model loaded\)/);

  // summarize: markdown/text has per-page source markers and no empty snippet
  const summary = await (
    await call("run", {
      task: "summarize",
      user: "summarize",
      document: { pages },
    })
  ).json();
  assert.equal(summary.ok, true);
  assert.match(summary.text, /\[page 1\] Invoice 2026-014\./);
  assert.match(summary.text, /\[page 2\] Line items:/);
  assert.equal(summary.text.includes("(empty page)"), false);

  // document QA: answers from the matching page with a page marker
  const qa = await (
    await call("run", {
      task: "document_qa",
      user: "What is the invoice total?",
      document: { pages },
    })
  ).json();
  assert.equal(qa.ok, true);
  assert.match(qa.text, /\[page 1\] Invoice 2026-014\./);

  // extract tables: the mock never fabricates cells; structure is a list + non-empty markdown
  const tables = await (
    await call("run", {
      task: "extract_tables",
      user: "extract tables",
      document: { pages },
    })
  ).json();
  assert.equal(tables.ok, true);
  assert.ok(Array.isArray(tables.data.tables));
  assert.equal(typeof tables.markdown, "string");
  assert.ok(tables.markdown.trim().length > 0);
  for (const table of tables.data.tables) {
    for (const row of table.rows) {
      for (const cell of row)
        assert.equal(String(cell).trim().length > 0, true);
    }
  }

  // a wrong server-side token maps to a clean unauthorized proxy error
  const badTokenRes = await handleProxy(
    post("run", { task: "chat", user: "hi" }),
    {
      env: { LEXI_BIG_ENDPOINT_URL: base, LEXI_BIG_BEARER_TOKEN: "wrong" },
    },
  );
  assert.equal(badTokenRes.status, 502);
  assert.equal((await badTokenRes.json()).error.code, "upstream_rejected");

  // the proxy logged metadata only
  for (const entry of logs) {
    const keys = Object.keys(entry).sort();
    assert.deepEqual(
      keys,
      keys.includes("task")
        ? ["durationMs", "method", "route", "status", "task"]
        : ["durationMs", "method", "route", "status"],
    );
  }
  assert.equal(JSON.stringify(logs).includes("30 March 2026"), false);
  assert.equal(JSON.stringify(logs).includes(token), false);
});

const TEST_OWNER_TOKEN = ["owner", "test", "fixture", "0123456789abcdef"].join(
  "-",
);
const ownerEnv = { ...ENV, LEXI_BIG_OWNER_TEST_TOKEN: TEST_OWNER_TOKEN };

test("owner test: config keeps only a 24+ char token, absent and short are unavailable", () => {
  assert.equal(readProxyConfig(ENV).ownerTestToken, "");
  assert.equal(
    readProxyConfig({ ...ENV, LEXI_BIG_OWNER_TEST_TOKEN: "too-short" })
      .ownerTestToken,
    "",
  );
  assert.equal(
    readProxyConfig({ ...ENV, LEXI_BIG_OWNER_TEST_TOKEN: "x".repeat(23) })
      .ownerTestToken,
    "",
  );
  assert.equal(
    readProxyConfig({ ...ENV, LEXI_BIG_OWNER_TEST_TOKEN: TEST_OWNER_TOKEN })
      .ownerTestToken,
    TEST_OWNER_TOKEN,
  );
  assert.equal(
    readProxyConfig({ ...ENV, LEXI_BIG_OWNER_TEST_TOKEN: "{{vault.TOKEN}}" })
      .ownerTestToken,
    "",
  );
});

test("owner test: absent env means unavailable and the normal refusal is unchanged", async () => {
  let upstreamCalls = 0;
  const health = await handleProxy(
    new Request(`https://x.test${PROXY_ROUTE}/healthz`),
    { env: ENV, fetchImpl: async () => jsonRes({ ok: true, status: "mock" }) },
  );
  const hb = await health.json();
  assert.equal(hb.ownerTestAvailable, false);
  assert.equal(hb.ownerTestUnlocked, false);

  for (const route of ["run", "stream"]) {
    const res = await handleProxy(
      post(
        route,
        { task: "chat", user: "hi" },
        { "X-Lexi-Big-Owner-Test": "anything" },
      ),
      {
        env: ENV,
        fetchImpl: async () => {
          upstreamCalls += 1;
          return jsonRes({ ok: true });
        },
      },
    );
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error.code, "owner_locked");
  }
  assert.equal(upstreamCalls, 0);
});

test("owner test: server validates the token on healthz, run and stream; wrong is rejected early", async () => {
  let upstreamCalls = 0;
  const fetchImpl = async () => {
    upstreamCalls += 1;
    return jsonRes({ ok: true, text: "answer" });
  };

  const locked = await (
    await handleProxy(new Request(`https://x.test${PROXY_ROUTE}/healthz`), {
      env: ownerEnv,
      fetchImpl,
    })
  ).json();
  assert.equal(locked.ownerTestAvailable, true);
  assert.equal(locked.ownerTestUnlocked, false);

  const wrongHealth = await (
    await handleProxy(
      new Request(`https://x.test${PROXY_ROUTE}/healthz`, {
        headers: { "X-Lexi-Big-Owner-Test": "wrong-token-0123456789abcdef" },
      }),
      { env: ownerEnv, fetchImpl },
    )
  ).json();
  assert.equal(wrongHealth.ownerTestUnlocked, false);

  const rightHealth = await (
    await handleProxy(
      new Request(`https://x.test${PROXY_ROUTE}/healthz`, {
        headers: { "X-Lexi-Big-Owner-Test": TEST_OWNER_TOKEN },
      }),
      { env: ownerEnv, fetchImpl },
    )
  ).json();
  assert.equal(rightHealth.ownerTestUnlocked, true);
  assert.equal(JSON.stringify(rightHealth).includes(TEST_OWNER_TOKEN), false);
  upstreamCalls = 0;
  const wrongStarted = Date.now();
  for (const route of ["run", "stream"]) {
    const rejected = await handleProxy(
      post(
        route,
        { task: "chat", user: "hi" },
        { "X-Lexi-Big-Owner-Test": "wrong-token-0123456789abcdef" },
      ),
      { env: ownerEnv, fetchImpl },
    );
    assert.equal(rejected.status, 403);
    assert.equal((await rejected.json()).error.code, "owner_locked");
  }
  // each wrong token attempt is delayed (250 ms) before the 403
  assert.ok(Date.now() - wrongStarted >= 400);
  assert.equal(upstreamCalls, 0);

  const allowed = await handleProxy(
    post(
      "run",
      { task: "chat", user: "hi" },
      { "X-Lexi-Big-Owner-Test": TEST_OWNER_TOKEN },
    ),
    { env: ownerEnv, fetchImpl },
  );
  assert.equal(allowed.status, 200);
  assert.equal((await allowed.json()).text, "answer");
  assert.equal(upstreamCalls, 1);
});

test("owner test: token and payload limits still apply in owner mode", async () => {
  const smallCapOwner = { ...ownerEnv, LEXI_BIG_PROXY_MAX_BODY_BYTES: "1024" };
  const tooBig = await handleProxy(
    post(
      "run",
      { task: "chat", user: "x".repeat(3000) },
      { "X-Lexi-Big-Owner-Test": TEST_OWNER_TOKEN },
    ),
    { env: smallCapOwner, fetchImpl: async () => jsonRes({ ok: true }) },
  );
  assert.equal(tooBig.status, 413);
  assert.equal((await tooBig.json()).error.code, "document_too_large");

  // the upstream bearer token is still the server-side one, never the owner token
  let seenAuth = "";
  const ok = await handleProxy(
    post(
      "run",
      { task: "chat", user: "hi" },
      { "X-Lexi-Big-Owner-Test": TEST_OWNER_TOKEN },
    ),
    {
      env: ownerEnv,
      fetchImpl: async (_url, init) => {
        seenAuth = new Headers(init.headers).get("Authorization") ?? "";
        return jsonRes({ ok: true, text: "ok" });
      },
    },
  );
  assert.equal(ok.status, 200);
  assert.equal(seenAuth, "Bearer server-secret-token");
});

test("owner test: contract with real mock server — unlocked chat stream and PDF tasks, wrong token rejected, logs clean", async (t) => {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const upstreamToken = "contract-owner-upstream-token";
  const child = spawn("python3", ["server.py"], {
    cwd: ROOT,
    env: {
      ...process.env,
      INFERENCE_BACKEND: "mock",
      LEXI_BIG_API_TOKEN: upstreamToken,
      PORT: String(port),
      HOST: "127.0.0.1",
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  let childErr = "";
  child.stderr.on("data", (chunk) => {
    childErr += chunk.toString();
  });
  t.after(() => child.kill("SIGTERM"));
  assert.equal(
    await waitForHealth(base),
    true,
    `mock server did not start: ${childErr.slice(0, 400)}`,
  );

  const env = {
    LEXI_BIG_ENDPOINT_URL: base,
    LEXI_BIG_BEARER_TOKEN: upstreamToken,
    LEXI_BIG_OWNER_TEST_TOKEN: TEST_OWNER_TOKEN,
  };
  const logs = [];
  const call = (route, body, headers = {}) =>
    handleProxy(
      new Request(`http://site.test${PROXY_ROUTE}/${route}`, {
        method: route === "healthz" ? "GET" : "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: route === "healthz" ? undefined : JSON.stringify(body),
      }),
      { env, log: (entry) => logs.push(entry) },
    );

  const wrong = await call(
    "run",
    {
      task: "summarize",
      user: "summarize",
      document: { pages: [{ page: 1, text: "Invoice total 12 USD." }] },
    },
    { "X-Lexi-Big-Owner-Test": "wrong-token-0123456789abcdef" },
  );
  assert.equal(wrong.status, 403);
  assert.equal((await wrong.json()).error.code, "owner_locked");

  const ownerHeader = { "X-Lexi-Big-Owner-Test": TEST_OWNER_TOKEN };
  const streamRes = await call(
    "stream",
    { task: "chat", user: "hello owner" },
    ownerHeader,
  );
  assert.equal(streamRes.status, 200);
  const sse = await streamRes.text();
  assert.match(sse, /event: start\n/);
  assert.match(sse, /event: token\n/);
  assert.match(sse, /event: done\n/);

  const pages = [
    {
      page: 1,
      text: "Invoice 2026-014. Total due 1,240.00 USD. Payment is due on 30 March 2026.",
    },
  ];
  for (const task of ["summarize", "document_qa", "extract_tables"]) {
    const res = await call(
      "run",
      { task, user: "please", document: { pages } },
      ownerHeader,
    );
    const body = await res.json();
    assert.equal(res.status, 200, task);
    assert.equal(body.ok, true, `${task}: ${JSON.stringify(body)}`);
  }
  const allLogs = JSON.stringify(logs);
  assert.equal(allLogs.includes(TEST_OWNER_TOKEN), false);
  assert.equal(allLogs.includes(upstreamToken), false);
});

test("owner test: healthz explains why it is off without echoing the token", async () => {
  const fetchImpl = async () => jsonRes({ ok: true, status: "mock" });
  const cases = [
    [{}, "missing"],
    [
      { LEXI_BIG_OWNER_TEST_TOKEN: "{{vault.LEXI_BIG_OWNER_TEST_TOKEN}}" },
      "placeholder",
    ],
    [
      { LEXI_BIG_OWNER_TEST_TOKEN: "x".repeat(OWNER_TEST_MIN_LENGTH - 1) },
      "too_short",
    ],
    [{ LEXI_BIG_OWNER_TEST_TOKEN: TEST_OWNER_TOKEN }, null],
  ];
  for (const [extra, expected] of cases) {
    const env = { ...ENV, ...extra };
    const body = await (
      await handleProxy(new Request(`https://x.test${PROXY_ROUTE}/healthz`), {
        env,
        fetchImpl,
      })
    ).json();
    assert.equal(body.ownerTestProblem, expected, JSON.stringify(extra));
    assert.equal(body.ownerTestMinLength, OWNER_TEST_MIN_LENGTH);
    assert.equal(body.ownerTestAvailable, expected === null);
    assert.equal(
      JSON.stringify(body).includes(TEST_OWNER_TOKEN),
      false,
      "healthz must never echo the token",
    );
  }
  assert.equal(ownerTestProblemFor(""), "missing");
  assert.equal(ownerTestProblemFor("x".repeat(OWNER_TEST_MIN_LENGTH)), null);
});

test("healthz: real HTTP handler always answers JSON 200 when unconfigured, dead or hung", async (t) => {
  const silent = () => {};
  const listen = async (handler) => {
    const server = http.createServer((req, res) => handler(req, res));
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(() => server.close());
    return `http://127.0.0.1:${server.address().port}`;
  };
  const callHealth = async (env) => {
    const base = await listen(createNodeHandler(env, silent));
    const res = await fetch(`${base}${PROXY_ROUTE}/healthz`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /^application\/json/);
    return res.json();
  };

  const unconfigured = await callHealth({});
  assert.equal(unconfigured.ok, false);
  assert.equal(unconfigured.configured, false);

  const dead = await callHealth({
    LEXI_BIG_ENDPOINT_URL: "http://127.0.0.1:1",
    LEXI_BIG_BEARER_TOKEN: "server-secret-token",
  });
  assert.equal(dead.configured, true);
  assert.equal(dead.error.code, "upstream_unreachable");

  const hole = net.createServer(() => {});
  await new Promise((resolve) => hole.listen(0, "127.0.0.1", resolve));
  t.after(() => hole.close());
  const started = Date.now();
  const hung = await callHealth({
    LEXI_BIG_ENDPOINT_URL: `http://127.0.0.1:${hole.address().port}`,
    LEXI_BIG_BEARER_TOKEN: "server-secret-token",
  });
  assert.equal(hung.error.code, "upstream_timeout");
  assert.ok(Date.now() - started < 6000, "healthz must cap the upstream wait");

  const boomBase = await listen(
    createHandler(
      {},
      async () => {
        throw new Error("boom on healthz");
      },
      silent,
    ),
  );
  const boomRes = await fetch(`${boomBase}${PROXY_ROUTE}/healthz`);
  assert.equal(boomRes.status, 200);
  assert.match(boomRes.headers.get("content-type") ?? "", /^application\/json/);
  const boom = await boomRes.json();
  assert.equal(boom.ok, false);
  assert.equal(boom.error.code, "proxy_error");
});

test("Vercel entry uses post-build .js specifiers through its import chain", async () => {
  const files = [
    "api/lexi-big/[...path].ts",
    "server/vercelNodeProxy.ts",
    "server/nodeAdapter.ts",
  ];
  for (const file of files) {
    const source = await readFile(path.join(ROOT, file), "utf8");
    const relative = [...source.matchAll(/from\s+"(\.[^"]+)"/g)].map(
      (m) => m[1],
    );
    if (file !== "server/nodeAdapter.ts") {
      assert.ok(relative.length > 0, `${file} should import its chain`);
    }
    for (const specifier of relative) {
      assert.ok(
        specifier.endsWith(".js"),
        `${file} imports ${specifier} without the post-build .js extension`,
      );
    }
  }
});
