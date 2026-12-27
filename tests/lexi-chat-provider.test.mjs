// Chat provider switch: LEXI_CHAT_PROVIDER=bridge (default, Qwen/Kaggle path)
// or gemini (temporary). Every upstream call is mocked: no API quota is spent.
import test from "node:test";
import assert from "node:assert/strict";
import {
  GEMINI_ENDPOINT,
  handleProxy,
  isConfigured,
  readProxyConfig,
} from "../server/lexiBigProxy.ts";

const FAKE_GEMINI_KEY = "AIzaSyFAKE-test-key-0123456789abcdef";
const OWNER_TOKEN = "owner-test-token-0123456789abcdef";
const OWNER_HEADER = { "X-Lexi-Big-Owner-Test": OWNER_TOKEN };
const BRIDGE_ENV = {
  LEXI_BIG_ENDPOINT_URL: "https://bridge.example.test",
  LEXI_BIG_BEARER_TOKEN: "b".repeat(32),
};
const GEMINI_ENV = {
  LEXI_CHAT_PROVIDER: "gemini",
  GEMINI_API_KEY: FAKE_GEMINI_KEY,
  LEXI_BIG_OWNER_TEST_TOKEN: OWNER_TOKEN,
};
const OK_REPLY = {
  candidates: [
    {
      content: { parts: [{ text: "مرحبا بك" }] },
      finishReason: "STOP",
    },
  ],
  usageMetadata: {
    promptTokenCount: 12,
    candidatesTokenCount: 4,
    totalTokenCount: 16,
  },
};

function recorder(reply = OK_REPLY, status = 200) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(reply), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { calls, fetchImpl };
}

function bridgeSse() {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    return new Response(
      'event: start\ndata: {"ok":true}\n\nevent: done\ndata: {"ok":true,"text":"bridge"}\n\n',
      { status: 200, headers: { "Content-Type": "text/event-stream" } },
    );
  };
  return { calls, fetchImpl };
}

function post(route, body, headers = {}) {
  return new Request(`http://localhost/api/lexi-big/${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function parseSse(text) {
  return text
    .split("\n\n")
    .filter((block) => block.trim() !== "")
    .map((block) => {
      const event = /^event: (.*)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1];
      return { event, data: data ? JSON.parse(data) : null };
    });
}

const CHAT = { task: "chat", user: "اهلا" };

// ---- provider selection ----

test("default provider is bridge, even when a Gemini key is present", () => {
  const config = readProxyConfig({ ...BRIDGE_ENV, GEMINI_API_KEY: FAKE_GEMINI_KEY });
  assert.equal(config.chatProvider, "bridge");
  assert.equal(config.providerProblem, null);
  assert.equal(isConfigured(config), true);
});

test("default provider: healthz still calls the bridge, never Google", async () => {
  const { calls, fetchImpl } = recorder({
    ok: true,
    status: "ready",
    backend: "transformers",
    modelProvider: "local",
  });
  const res = await handleProxy(new Request("http://localhost/api/lexi-big/healthz"), {
    env: { ...BRIDGE_ENV },
    fetchImpl,
  });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.startsWith("https://bridge.example.test/"));
  assert.ok(!calls[0].url.includes("generativelanguage.googleapis.com"));
});

test("bridge path unchanged: anonymous stream still goes to the bridge", async () => {
  const { calls, fetchImpl } = bridgeSse();
  const res = await handleProxy(post("stream", CHAT), {
    env: { ...BRIDGE_ENV },
    fetchImpl,
  });
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://bridge.example.test/stream");
  assert.match(await res.text(), /bridge/);
});

test("an unknown LEXI_CHAT_PROVIDER fails closed and makes no upstream call", async () => {
  const env = { ...BRIDGE_ENV, LEXI_CHAT_PROVIDER: "gemni", GEMINI_API_KEY: FAKE_GEMINI_KEY };
  assert.equal(isConfigured(readProxyConfig(env)), false);
  const { calls, fetchImpl } = recorder();
  const res = await handleProxy(post("stream", CHAT), { env, fetchImpl });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error.code, "proxy_unconfigured");
  assert.equal(calls.length, 0);
});

test("gemini healthz: configured without calling Google, no secret returned", async () => {
  const { calls, fetchImpl } = recorder();
  const res = await handleProxy(new Request("http://localhost/api/lexi-big/healthz"), {
    env: { ...GEMINI_ENV },
    fetchImpl,
  });
  const text = await res.text();
  const body = JSON.parse(text);
  assert.equal(body.configured, true);
  assert.equal(body.backend, "gemini");
  assert.equal(calls.length, 0);
  assert.ok(!text.includes(FAKE_GEMINI_KEY));
  assert.ok(!text.includes(OWNER_TOKEN));
});

test("gemini without a key is unconfigured (owner present) and makes no call", async () => {
  const { calls, fetchImpl } = recorder();
  const env = { LEXI_CHAT_PROVIDER: "gemini", LEXI_BIG_OWNER_TEST_TOKEN: OWNER_TOKEN };
  const res = await handleProxy(post("stream", CHAT, OWNER_HEADER), { env, fetchImpl });
  assert.equal(res.status, 503);
  assert.equal(calls.length, 0);
});

// ---- owner authorization on the Gemini path ----

test("gemini: no owner header is refused with 403 and no call", async () => {
  for (const route of ["stream", "run"]) {
    const { calls, fetchImpl } = recorder();
    const res = await handleProxy(post(route, CHAT), { env: { ...GEMINI_ENV }, fetchImpl });
    assert.equal(res.status, 403, route);
    assert.equal((await res.json()).error.code, "owner_locked");
    assert.equal(calls.length, 0, route);
  }
});

test("gemini: wrong owner token is refused with 403 and no call, token not echoed", async () => {
  const wrong = "x".repeat(32);
  const { calls, fetchImpl } = recorder();
  const res = await handleProxy(post("stream", CHAT, { "X-Lexi-Big-Owner-Test": wrong }), {
    env: { ...GEMINI_ENV },
    fetchImpl,
  });
  const text = await res.text();
  assert.equal(res.status, 403);
  assert.equal(calls.length, 0);
  assert.ok(!text.includes(wrong));
  assert.ok(!text.includes(OWNER_TOKEN));
});

test("gemini: server without LEXI_BIG_OWNER_TEST_TOKEN refuses everything", async () => {
  const env = { LEXI_CHAT_PROVIDER: "gemini", GEMINI_API_KEY: FAKE_GEMINI_KEY };
  const { calls, fetchImpl } = recorder();
  const res = await handleProxy(post("stream", CHAT, OWNER_HEADER), { env, fetchImpl });
  assert.equal(res.status, 403);
  assert.equal(calls.length, 0);
});

test("gemini: a short owner token (under 24 chars) counts as unset and refuses", async () => {
  const env = { ...GEMINI_ENV, LEXI_BIG_OWNER_TEST_TOKEN: "short-token" };
  const { calls, fetchImpl } = recorder();
  const res = await handleProxy(post("stream", CHAT, { "X-Lexi-Big-Owner-Test": "short-token" }), {
    env,
    fetchImpl,
  });
  assert.equal(res.status, 403);
  assert.equal(calls.length, 0);
});

test("gemini: valid owner token opens the path; key only in the header", async () => {
  const { calls, fetchImpl } = recorder();
  const res = await handleProxy(post("stream", CHAT, OWNER_HEADER), {
    env: { ...GEMINI_ENV },
    fetchImpl,
  });
  const text = await res.text();
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, GEMINI_ENDPOINT);
  assert.ok(!calls[0].url.includes(FAKE_GEMINI_KEY));
  assert.equal(calls[0].init.headers["x-goog-api-key"], FAKE_GEMINI_KEY);
  // The owner token is never forwarded to Google nor echoed back.
  assert.ok(!JSON.stringify(calls[0].init).includes(OWNER_TOKEN));
  assert.ok(!text.includes(OWNER_TOKEN));
  assert.ok(!text.includes(FAKE_GEMINI_KEY));
});

// ---- Gemini request and response ----

test("gemini stream: maps history, instruction and limits, then replays SSE", async () => {
  const { calls, fetchImpl } = recorder();
  const res = await handleProxy(
    post(
      "stream",
      {
        task: "chat",
        user: "ما هو أفضل وقت للزيارة؟",
        instruction: "أجب باختصار",
        maxTokens: 5000,
        history: [
          { role: "assistant", content: "ترحيب سابق" },
          { role: "user", content: "سؤال أول" },
          { role: "assistant", content: "جواب أول" },
          { role: "system", content: "ignored" },
          { role: "user", content: "   " },
        ],
      },
      OWNER_HEADER,
    ),
    { env: { ...GEMINI_ENV }, fetchImpl },
  );
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /text\/event-stream/);

  const body = JSON.parse(calls[0].init.body);
  assert.deepEqual(body.contents.map((c) => c.role), ["user", "model", "user"]);
  assert.equal(body.contents[0].parts[0].text, "سؤال أول");
  assert.match(body.contents.at(-1).parts[0].text, /أجب باختصار/);
  assert.match(body.systemInstruction.parts[0].text, /Lexi Big/);
  assert.equal(body.generationConfig.maxOutputTokens, 1024, "capped");

  const events = parseSse(await res.text());
  assert.deepEqual(events.map((e) => e.event), ["start", "token", "done"]);
  assert.equal(events[1].data.text, "مرحبا بك");
  assert.equal(events[2].data.text, "مرحبا بك");
  assert.equal(events[2].data.finishReason, "STOP");
});

test("gemini run: plain JSON contract", async () => {
  const { fetchImpl } = recorder();
  const res = await handleProxy(post("run", CHAT, OWNER_HEADER), {
    env: { ...GEMINI_ENV },
    fetchImpl,
  });
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.text, "مرحبا بك");
});

// ---- documents and tasks are refused before any call ----

test("gemini: any document is refused with 501 before Google is called", async () => {
  const cases = [
    { task: "chat", user: "لخص", document: { text: "وثيقة سرية" } },
    { task: "summarize", user: "لخص", document: { text: "وثيقة سرية" } },
    { task: "document_qa", user: "ما هو؟", document: { text: "وثيقة سرية" } },
  ];
  for (const body of cases) {
    const { calls, fetchImpl } = recorder();
    const res = await handleProxy(post("stream", body, OWNER_HEADER), {
      env: { ...GEMINI_ENV },
      fetchImpl,
    });
    const text = await res.text();
    assert.equal(res.status, 501, body.task);
    assert.equal(calls.length, 0, `no call for ${body.task}`);
    assert.ok(!text.includes("وثيقة سرية"), "document never echoed");
  }
});

test("gemini: document tasks without a document still refused before any call", async () => {
  const { calls, fetchImpl } = recorder();
  const res = await handleProxy(post("stream", { task: "summarize", user: "لخص" }, OWNER_HEADER), {
    env: { ...GEMINI_ENV },
    fetchImpl,
  });
  assert.ok(res.status >= 400);
  assert.equal(calls.length, 0);
});

// ---- errors and incomplete answers ----

test("gemini errors: status-class mapping, no key and no Google text echoed", async () => {
  const cases = [
    [403, "unauthorized"],
    [429, "rate_limited"],
    [404, "model_not_found"],
    [400, "bad_request"],
  ];
  for (const [status, upstreamCode] of cases) {
    const echo = { error: { message: `API key not valid: ${FAKE_GEMINI_KEY}` } };
    const { calls, fetchImpl } = recorder(echo, status);
    const logged = [];
    const res = await handleProxy(post("stream", CHAT, OWNER_HEADER), {
      env: { ...GEMINI_ENV },
      fetchImpl,
      log: (entry) => logged.push(entry),
    });
    const text = await res.text();
    assert.equal(res.status, 502, `status ${status}`);
    assert.equal(calls.length, 1, "no automatic retry");
    assert.ok(!text.includes(FAKE_GEMINI_KEY), `key leaked on ${status}`);
    assert.ok(!text.includes("API key not valid"), `upstream text echoed on ${status}`);
    assert.equal(JSON.parse(text).error.upstreamCode, upstreamCode);
    assert.ok(!JSON.stringify(logged).includes(FAKE_GEMINI_KEY));
    assert.ok(!JSON.stringify(logged).includes(OWNER_TOKEN));
  }
});

test("gemini: MAX_TOKENS is an error, never a completed answer", async () => {
  const cut = recorder({
    candidates: [
      { content: { parts: [{ text: "جواب مقطوع" }] }, finishReason: "MAX_TOKENS" },
    ],
  });
  const res = await handleProxy(post("stream", CHAT, OWNER_HEADER), {
    env: { ...GEMINI_ENV },
    fetchImpl: cut.fetchImpl,
  });
  const text = await res.text();
  assert.equal(res.status, 502);
  assert.equal(JSON.parse(text).error.upstreamCode, "max_tokens");
  assert.ok(!text.includes("event: done"), "no done event for a cut answer");
  assert.ok(!text.includes("event: token"), "no partial token either");
  assert.equal(cut.calls.length, 1, "no automatic retry");
});

test("gemini: any non-STOP finish reason is not delivered as complete", async () => {
  const { fetchImpl } = recorder({
    candidates: [{ content: { parts: [{ text: "نص" }] }, finishReason: "SAFETY" }],
  });
  const res = await handleProxy(post("run", CHAT, OWNER_HEADER), {
    env: { ...GEMINI_ENV },
    fetchImpl,
  });
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error.upstreamCode, "not_complete");
});

test("gemini: empty answer is a clean error", async () => {
  const { fetchImpl } = recorder({
    candidates: [{ content: { parts: [] }, finishReason: "STOP" }],
  });
  const res = await handleProxy(post("run", CHAT, OWNER_HEADER), {
    env: { ...GEMINI_ENV },
    fetchImpl,
  });
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error.upstreamCode, "bad_response");
});

test("gemini: blocked prompt is a clean error", async () => {
  const { fetchImpl } = recorder({ promptFeedback: { blockReason: "SAFETY" } });
  const res = await handleProxy(post("run", CHAT, OWNER_HEADER), {
    env: { ...GEMINI_ENV },
    fetchImpl,
  });
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error.upstreamCode, "blocked");
});

test("gemini: thought parts are not shown to the user", async () => {
  const { fetchImpl } = recorder({
    candidates: [
      {
        content: {
          parts: [{ text: "reasoning", thought: true }, { text: "الجواب" }],
        },
        finishReason: "STOP",
      },
    ],
  });
  const res = await handleProxy(post("run", CHAT, OWNER_HEADER), {
    env: { ...GEMINI_ENV },
    fetchImpl,
  });
  assert.equal((await res.json()).text, "الجواب");
});

test("gemini: logs contain neither the key nor the owner token", async () => {
  const { fetchImpl } = recorder();
  const logged = [];
  const res = await handleProxy(post("stream", CHAT, OWNER_HEADER), {
    env: { ...GEMINI_ENV },
    fetchImpl,
    log: (entry) => logged.push(entry),
  });
  await res.text();
  assert.equal(logged.length, 1);
  const serialized = JSON.stringify(logged);
  assert.ok(!serialized.includes(FAKE_GEMINI_KEY));
  assert.ok(!serialized.includes(OWNER_TOKEN));
});
