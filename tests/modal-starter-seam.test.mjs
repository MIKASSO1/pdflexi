// The Modal Starter seam. No real endpoint is configured in this build and none is
// invented: the seam exists so the owner can point the app at their Modal deployment
// with one env var, and until then every paid request is refused as unavailable.
// The URL is not a secret; the Modal token lives server-side and never reaches
// this code, this repo or this chat.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  MODAL_ENDPOINT_ENV_VARS,
  PRO_UNAVAILABLE_MESSAGE,
  configurePro,
  modalEnvVarNames,
  proAvailability,
  proAvailable,
  proEndpoint,
  proRunMetadata,
} from "../src/core/engines/proEngine.ts";
import {
  resetRouteContext,
  setRouteContext,
} from "../src/core/router/routeContext.ts";
import { gate } from "../src/core/router/runGate.ts";
import { runCapability } from "../src/core/engines/setup.ts";

test.afterEach(() => {
  configurePro(null);
  resetRouteContext();
});

test("the seam names its two env vars and starts unconfigured", () => {
  assert.deepEqual(
    [...MODAL_ENDPOINT_ENV_VARS],
    ["VITE_MODAL_ENDPOINT_URL", "MODAL_ENDPOINT_URL"],
  );
  assert.deepEqual(modalEnvVarNames(), MODAL_ENDPOINT_ENV_VARS);
  configurePro(null);
  assert.equal(proEndpoint(), null);
  assert.equal(proAvailability(), "unavailable");
  assert.equal(proAvailable(), false);
});

test("configurePro stores an https URL and strips trailing slashes", () => {
  configurePro("https://mnt-pool-abc.modal.run/");
  assert.equal(proEndpoint(), "https://mnt-pool-abc.modal.run");
  assert.equal(proAvailability(), "awake");
  assert.equal(proAvailable(), true);
});

test("configurePro refuses non-https values, placeholders and junk", () => {
  const cases = [
    "http://mnt-pool-abc.modal.run",
    "{{vault.MODAL_TOKEN}}",
    "",
    "   ",
    "not a url",
  ];
  for (const value of cases) {
    configurePro(value);
    assert.equal(proEndpoint(), null, JSON.stringify(value));
    assert.equal(proAvailability(), "unavailable");
  }
});

test("the gate refuses paid work with the standing message while the seam is unset", () => {
  configurePro(null);
  setRouteContext({ plan: "pro", mode: "server", device: "unknown" });
  const decision = gate("edit-text-ai", {
    plan: "pro",
    mode: "server",
    device: "unknown",
  });
  assert.equal(decision.action, "refuse");
  if (decision.action === "refuse") {
    assert.equal(decision.reason, "pro_unavailable");
    assert.equal(decision.message, PRO_UNAVAILABLE_MESSAGE);
    assert.equal(decision.charge, false);
  }
});

test("the gate lets a paid request through once the seam is configured, still pro, never Mini", () => {
  configurePro("https://mnt-pool-abc.modal.run");
  setRouteContext({ plan: "pro", mode: "server", device: "unknown" });
  const decision = gate("edit-text-ai", {
    plan: "pro",
    mode: "server",
    device: "unknown",
  });
  assert.equal(decision.action, "run");
  if (decision.action === "run") {
    assert.equal(decision.decision.engine, "pro");
  }
});

test("a run while the seam is unset delivers nothing and charges nothing", async () => {
  configurePro(null);
  setRouteContext({ plan: "pro", mode: "server", device: "unknown" });
  const outcome = await runCapability(
    "edit-text-ai",
    {
      files: [{ name: "a.pdf", bytes: new Uint8Array(8) }],
      instructions: "change the rent",
    },
    "modal starter gate",
  );
  assert.equal(outcome.status, "unavailable");
  assert.equal(outcome.ok, false);
  assert.deepEqual(outcome.outputs, []);
  assert.equal(outcome.message, PRO_UNAVAILABLE_MESSAGE);
});

test("Pro metadata still carries no document text once an endpoint exists", () => {
  configurePro("https://mnt-pool-abc.modal.run");
  const metadata = proRunMetadata("edit-text-ai", 3, 1700000000000);
  assert.deepEqual(Object.keys(metadata).sort(), [
    "capabilityId",
    "pageCount",
    "startedAt",
  ]);
  const serialized = JSON.stringify(metadata);
  assert.equal(serialized.toLowerCase().includes("token"), false);
  assert.equal(serialized.includes("modal.run"), false);
});

test("proRun posts the modal_app.py shape and returns {text}", async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ text: "hello" }), { status: 200 });
  };
  try {
    configurePro("https://example.modal.run");
    const { proRun } = await import("../src/core/engines/proEngine.ts");
    const out = await proRun({ system: "s", user: "u" });
    assert.equal(out.ok, true);
    assert.equal(out.ok === true && out.text, "hello");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://example.modal.run/run");
    const body = JSON.parse(calls[0].init.body);
    assert.deepEqual(Object.keys(body).sort(), [
      "maxTokens",
      "model",
      "system",
      "user",
    ]);
    assert.deepEqual(Object.keys(body.model), ["id"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("proRun passes the conversation history in the modal_app.py shape", async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ text: "hello again" }), {
      status: 200,
    });
  };
  try {
    configurePro("https://example.modal.run");
    const { proRun } = await import("../src/core/engines/proEngine.ts");
    const out = await proRun({
      system: "s",
      user: "and my question?",
      history: [
        { role: "user", content: "مرحبا" },
        { role: "assistant", content: "أهلاً بك" },
      ],
    });
    assert.equal(out.ok, true);
    const body = JSON.parse(calls[0].init.body);
    assert.deepEqual(body.history, [
      { role: "user", content: "مرحبا" },
      { role: "assistant", content: "أهلاً بك" },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("proRun maps a server error and a network failure to clean sentences", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ error: "rate limited" }), { status: 429 });
  try {
    configurePro("https://example.modal.run");
    const { proRun } = await import("../src/core/engines/proEngine.ts");
    const out = await proRun({ system: "s", user: "u" });
    assert.deepEqual(out, { ok: false, error: "rate limited" });
  } finally {
    globalThis.fetch = originalFetch;
    configurePro(null);
  }
  globalThis.fetch = async () => {
    throw new Error("down");
  };
  try {
    configurePro("https://example.modal.run");
    const { proRun } = await import("../src/core/engines/proEngine.ts");
    const out = await proRun({ system: "s", user: "u" });
    assert.equal(out.ok, false);
    assert.ok(
      out.ok === false && out.error.length > 0 && !out.error.includes("down"),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("runChatTurn refuses a real tool request through the gate before any fetch", async () => {
  let fetched = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetched = true;
    return new Response(JSON.stringify({ text: "x" }), { status: 200 });
  };
  try {
    configurePro("https://example.modal.run");
    setRouteContext({ plan: "free" });
    const { runChatTurn } = await import("../src/core/engines/setup.ts");
    // "hi" was the input here until the greeting stopped being a tool run: a
    // greeting is conversation and is answered by Lexi Small, so the gate is
    // proven on a message that really asks for Pro work.
    const out = await runChatTurn("summarize this contract and list the risks");
    assert.equal(out.ok, false);
    assert.equal(out.text, "This is a Pro service. Upgrade to Pro to run it.");
    assert.equal(fetched, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a greeting in the Sign workspace goes to the model, not the Pro gate", async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Response(
      JSON.stringify({
        text: "أهلاً! أنا ليكسى، مساعدك في PdfLexi. ما الذي تريد فعله بمستندك؟",
      }),
      { status: 200 },
    );
  };
  try {
    configurePro("https://example.modal.run");
    // Guest session with nothing left: the exact state on the live screenshot.
    setRouteContext({
      plan: "free",
      credits: 0,
      mode: "server",
      device: "unknown",
    });
    const { runChatTurn } = await import("../src/core/engines/setup.ts");
    const out = await runChatTurn("مرحبا من أنت");
    assert.equal(out.ok, true, "a greeting is never refused");
    assert.notEqual(
      out.text,
      "This is a Pro service. Upgrade to Pro to run it.",
    );
    // The answer comes from the model: one POST /run carrying the standing
    // Lexi Small prompt, no gate, no run count.
    assert.equal(calls.length, 1);
    assert.equal(new URL(calls[0].url).pathname, "/run");
    assert.equal(
      calls[0].body.system,
      "You are Lexi, the agent inside PdfLexi for documents. " +
        "Answer in the user's language, Arabic Fusha on Arabic, French on French, English on English. " +
        "Answer the user's question first, then ask ONE clear question about their document. " +
        "Do not dump all capabilities at once. Do not claim to be human. " +
        "Do not claim to be another assistant. Files stay local by default. " +
        "If a Pro tool is needed, explain why and ask permission.",
    );
    // No history yet: the key is omitted, the exact no-memory /run shape.
    assert.equal(calls[0].body.history, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Lexi Small sends the conversation history and no gate touches it", async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Response(JSON.stringify({ text: "وبالطبع، أرسل الملف" }), {
      status: 200,
    });
  };
  try {
    configurePro("https://example.modal.run");
    setRouteContext({ plan: "free", credits: 0, device: "unknown" });
    const { runChatTurn } = await import("../src/core/engines/setup.ts");
    const out = await runChatTurn(
      "وماذا عن ملف PDF عندي؟",
      [
        { role: "user", text: "مرحبا من أنت" },
        { role: "lexi", text: "أنا ليكسى" },
        { role: "lexi", text: "   " },
      ],
      "chat-pdf",
    );
    assert.equal(out.ok, true);
    assert.equal(calls.length, 1);
    // Empty turns are dropped; user and lexi map onto the /run roles.
    assert.deepEqual(calls[0].body.history, [
      { role: "user", content: "مرحبا من أنت" },
      { role: "assistant", content: "أنا ليكسى" },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a real tool request still meets the Pro gate on a free plan", async () => {
  let fetched = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetched = true;
    return new Response(JSON.stringify({ text: "x" }), { status: 200 });
  };
  try {
    configurePro("https://example.modal.run");
    setRouteContext({
      plan: "free",
      credits: 0,
      mode: "server",
      device: "unknown",
    });
    const { runChatTurn } = await import("../src/core/engines/setup.ts");
    for (const request of [
      "sign this file",
      "لخّص هذا العقد",
      "fill this form for me",
      "translate this page",
    ]) {
      const out = await runChatTurn(request);
      assert.equal(out.ok, false, request);
      assert.equal(
        out.text,
        "This is a Pro service. Upgrade to Pro to run it.",
        request,
      );
    }
    assert.equal(fetched, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a free chat turn that cannot reach the model never answers with the paid refusal", async () => {
  // The guest is on the free Small path: no plan, no run count. When the model
  // is unreachable the reply must be a plain sentence about the chat service,
  // never "This is a Pro service" and never "nothing was charged".
  const { LEXI_SMALL_UNAVAILABLE_MESSAGE, runChatTurn } =
    await import("../src/core/engines/setup.ts");
  const refusal = (text) =>
    /Pro service|Upgrade to Pro|nothing was charged/i.test(text);

  // 1. No endpoint configured: the build cannot reach any model.
  configurePro(null);
  setRouteContext({ plan: "free", credits: 0, device: "unknown" });
  const offline = await runChatTurn("مرحبا من أنت");
  assert.equal(offline.ok, false);
  assert.equal(offline.text, LEXI_SMALL_UNAVAILABLE_MESSAGE);
  assert.equal(refusal(offline.text), false, offline.text);
  assert.notEqual(offline.text, PRO_UNAVAILABLE_MESSAGE);

  // 2. Endpoint configured, but the server refuses the run (the live 503).
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({ error: "the AI service refused the request" }),
      { status: 503 },
    );
  try {
    configurePro("https://example.modal.run");
    setRouteContext({ plan: "free", credits: 0, device: "unknown" });
    const refused = await runChatTurn("كيف حالك؟");
    assert.equal(refused.ok, false);
    assert.equal(refused.text, LEXI_SMALL_UNAVAILABLE_MESSAGE);
    assert.equal(refusal(refused.text), false, refused.text);
    // The server's raw error sentence is not shown to the guest.
    assert.doesNotMatch(refused.text, /refused the request/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("the Groq model on the server is a current one, and a retired id says so", () => {
  // Groq retired llama-3.3-70b-versatile on 2026-08-16; every run then failed
  // with model_not_found, which the app reported as "the AI service refused the
  // request". The default must be the named replacement, and a 404 must name
  // the model rather than blame the service.
  const source = readFileSync(new URL("../ai.py", import.meta.url), "utf8");
  assert.doesNotMatch(source, /"llama-3\.3-70b-versatile"/);
  assert.match(source, /DEFAULT_GROQ_MODEL = "openai\/gpt-oss-120b"/);

  const probe = [
    "import io, os, sys, urllib.error, urllib.request",
    "sys.path.insert(0, os.getcwd())",
    "import ai",
    "assert ai.DEFAULT_GROQ_MODEL == 'openai/gpt-oss-120b', ai.DEFAULT_GROQ_MODEL",
    "os.environ['GROQ_API_KEY'] = 'test-key'",
    "def boom(request, timeout=None):",
    "    raise urllib.error.HTTPError(request.full_url, 404, 'Not Found', {}, io.BytesIO(b'{}'))",
    "urllib.request.urlopen = boom",
    "try:",
    "    ai._ask_groq([{'role': 'user', 'content': 'hi'}], 16, 0.0)",
    "except ai.AIError as error:",
    "    text = str(error)",
    "    assert 'AI_MODEL' in text, text",
    "    assert 'refused the request' not in text, text",
    "else:",
    "    raise SystemExit('a 404 did not raise')",
  ].join("\n");
  const result = spawnSync("python3", ["-c", probe], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
});
