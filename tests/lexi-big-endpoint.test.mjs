// The Lexi Big endpoint seam. No real endpoint is configured in this build and none
// is invented: the seam exists so the owner can point the app at the Lexi Big
// deployment with one env var, and until then every paid request is refused as
// unavailable. The URL is not a secret; any server token stays server-side and
// never reaches this code, this repo or this chat.

import test from "node:test";
import assert from "node:assert/strict";
import {
  PRO_ENDPOINT_ENV_VARS,
  PRO_UNAVAILABLE_MESSAGE,
  configurePro,
  proEndpointEnvVars,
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

test("the seam names one endpoint env var and starts unconfigured", () => {
  assert.deepEqual([...PRO_ENDPOINT_ENV_VARS], ["VITE_LEXI_BIG_ENDPOINT_URL"]);
  assert.deepEqual(proEndpointEnvVars(), PRO_ENDPOINT_ENV_VARS);
  configurePro(null);
  assert.equal(proEndpoint(), null);
  assert.equal(proAvailability(), "unavailable");
  assert.equal(proAvailable(), false);
});

test("configurePro stores an https URL and strips trailing slashes", () => {
  configurePro("https://lexi-big.example.com/");
  assert.equal(proEndpoint(), "https://lexi-big.example.com");
  assert.equal(proAvailability(), "awake");
  assert.equal(proAvailable(), true);
});

test("configurePro refuses non-https values, placeholders and junk", () => {
  const cases = [
    "http://lexi-big.example.com",
    "{{vault.LEXI_BIG_TOKEN}}",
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
  configurePro("https://lexi-big.example.com");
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
    "lexi big gate",
  );
  assert.equal(outcome.status, "unavailable");
  assert.equal(outcome.ok, false);
  assert.deepEqual(outcome.outputs, []);
  assert.equal(outcome.message, PRO_UNAVAILABLE_MESSAGE);
});

test("Pro metadata still carries no document text once an endpoint exists", () => {
  configurePro("https://lexi-big.example.com");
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

test("proRun posts the /run contract shape and returns {text}", async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ text: "hello" }), { status: 200 });
  };
  try {
    configurePro("https://lexi-big.example.com");
    const { proRun } = await import("../src/core/engines/proEngine.ts");
    const out = await proRun({ system: "s", user: "u" });
    assert.equal(out.ok, true);
    assert.equal(out.ok === true && out.text, "hello");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://lexi-big.example.com/run");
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

test("proRun maps a server error and a network failure to clean sentences", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ error: "rate limited" }), { status: 429 });
  try {
    configurePro("https://lexi-big.example.com");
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
    configurePro("https://lexi-big.example.com");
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
    configurePro("https://lexi-big.example.com");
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

test("a free greeting is chat, not a tool run: no gate, no endpoint, honest unavailable", async () => {
  let fetched = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetched = true;
    return new Response(JSON.stringify({ text: "x" }), { status: 200 });
  };
  try {
    configurePro("https://lexi-big.example.com");
    setRouteContext({
      plan: "free",
      credits: 0,
      mode: "server",
      device: "unknown",
    });
    const { runChatTurn } = await import("../src/core/engines/setup.ts");
    const { LEXI_SMALL_UNAVAILABLE, classifyChatIntent } =
      await import("../src/core/router/chatIntent.ts");
    for (const message of [
      "مرحبا من أنت",
      "hello, who are you?",
      "bonjour",
      "what can you do",
    ]) {
      assert.equal(classifyChatIntent(message), "smalltalk", message);
      const out = await runChatTurn(message);
      assert.equal(out.ok, false, message);
      assert.equal(out.text, LEXI_SMALL_UNAVAILABLE, message);
      assert.doesNotMatch(
        out.text,
        /Pro service|Upgrade to Pro to run it/,
        "a greeting never meets the Pro gate",
      );
      assert.doesNotMatch(
        out.text,
        /merge, split|دمج|fusionne/i,
        "no canned capability list",
      );
      assert.doesNotMatch(out.text, /أنا Lexi|I’m Lexi|je suis Lexi/);
    }
    assert.equal(fetched, false, "no POST /run for chat intent");
  } finally {
    globalThis.fetch = originalFetch;
    configurePro(null);
  }
});

test("a document tool request goes to the gate, and with an empty endpoint is honestly unavailable", async () => {
  let fetched = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetched = true;
    return new Response(JSON.stringify({ text: "x" }), { status: 200 });
  };
  try {
    const { classifyChatIntent } =
      await import("../src/core/router/chatIntent.ts");
    const { runChatTurn } = await import("../src/core/engines/setup.ts");
    const request = "summarize this contract and list the risks";
    assert.equal(classifyChatIntent(request), "request");
    configurePro("https://lexi-big.example.com");
    setRouteContext({ plan: "free" });
    const gated = await runChatTurn(request);
    assert.equal(gated.ok, false);
    assert.equal(
      gated.text,
      "This is a Pro service. Upgrade to Pro to run it.",
    );
    assert.equal(fetched, false);
    configurePro(null);
    setRouteContext({ plan: "pro", mode: "server", device: "unknown" });
    const empty = await runChatTurn(request);
    assert.equal(empty.ok, false);
    assert.equal(empty.text, PRO_UNAVAILABLE_MESSAGE);
    assert.equal(fetched, false, "no POST /run while the endpoint is unset");
  } finally {
    globalThis.fetch = originalFetch;
    configurePro(null);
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
    configurePro("https://lexi-big.example.com");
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
