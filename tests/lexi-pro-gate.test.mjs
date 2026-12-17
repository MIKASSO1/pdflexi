// Every run goes through the gate: the router decides, the gate adds whether the
// Pro pool exists and whether the same request is already running. These cases
// pin that no paid service is ever answered by Mini.
import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import {
  capabilityMenu,
  ensureEngine,
  localResolveEngine,
  runCapability,
  runMixedCapabilities,
} from "../src/core/engines/setup.ts";
import {
  PRO_UNAVAILABLE_MESSAGE,
  proAvailable,
  proHealth,
  proRunMetadata,
  proAvailability,
  resetProState,
} from "../src/core/engines/proEngine.ts";

// The browser learns the proxy state from GET /api/lexi-big/healthz.
const proxyHealth = async (body) => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  try {
    return await proHealth();
  } finally {
    globalThis.fetch = originalFetch;
  }
};
const proxyConfigured = () =>
  proxyHealth({ ok: true, configured: true, status: "ready" });
import {
  DUPLICATE_MESSAGE,
  beginRequest,
  cancelRequest,
  endRequest,
  gate,
  resetInFlight,
  splitMixed,
} from "../src/core/router/runGate.ts";
import {
  getRouteContext,
  resetRouteContext,
  setRouteContext,
} from "../src/core/router/routeContext.ts";
import {
  registerEngine,
  unregisterEngine,
} from "../src/core/engines/registry.ts";

const freeId = "merge";
const proId = "summarize-contract";

const makePdf = async (pages) => {
  const doc = await PDFDocument.create();
  for (let index = 0; index < pages; index += 1) doc.addPage([595, 842]);
  return new Uint8Array(await doc.save());
};

const proOnServer = () => {
  resetRouteContext();
  setRouteContext({ plan: "pro", mode: "server", device: "unknown" });
};

test.afterEach(() => {
  resetRouteContext();
  resetInFlight();
  resetProState();
});

test("a free service passes the gate and runs on Mini", () => {
  const decision = gate(freeId, getRouteContext());
  assert.equal(decision.action, "run");
  assert.equal(decision.decision.engine, "mini");
});

test("a paid service is refused while no Pro pool is configured", async () => {
  proOnServer();
  await proxyHealth({ ok: false, configured: false });
  const decision = gate(proId, getRouteContext());
  assert.equal(decision.action, "refuse");
  assert.equal(decision.reason, "pro_unavailable");
  assert.equal(decision.message, PRO_UNAVAILABLE_MESSAGE);
  assert.equal(decision.charge, false);
});

test("the same request cannot run twice at once", () => {
  resetRouteContext();
  assert.equal(beginRequest(freeId), true);
  const second = gate(freeId, getRouteContext());
  assert.equal(second.action, "refuse");
  assert.equal(second.reason, "duplicate_request");
  assert.equal(second.message, DUPLICATE_MESSAGE);
  endRequest(freeId);
  assert.equal(gate(freeId, getRouteContext()).action, "run");
});

test("a paid request never reaches Mini even though the local engine supports it", async () => {
  proOnServer();
  const outcome = await runCapability(
    proId,
    { files: [new Uint8Array([1])] },
    "test",
  );
  assert.equal(outcome.status, "unavailable");
  assert.equal(outcome.ok, false);
  assert.deepEqual(outcome.outputs, []);
  assert.equal(outcome.message, PRO_UNAVAILABLE_MESSAGE);
});

test("a free request is not blocked by the gate", async () => {
  resetRouteContext();
  const outcome = await runCapability("not-a-tool", {}, "test");
  assert.equal(outcome.status, "invalid");
  assert.notEqual(outcome.message, PRO_UNAVAILABLE_MESSAGE);
});

test("a mixed message separates the free part from the paid part", () => {
  resetRouteContext();
  const plan = splitMixed([freeId, proId], getRouteContext());
  assert.equal(plan.free.length, 1);
  assert.equal(plan.paid.length, 1);
  assert.equal(plan.free[0].capabilityId, freeId);
  assert.equal(plan.free[0].paid, false);
  assert.equal(
    plan.paid[0].paid,
    true,
    "a refused paid part is still paid work",
  );
  assert.equal(plan.paid[0].decision.action, "refuse");
  assert.equal(plan.chargeable, 0);
});

test("a billable part is counted before delivery, not after", async () => {
  proOnServer();
  await proxyConfigured();
  const plan = splitMixed([freeId, proId], getRouteContext());
  assert.equal(plan.paid.length, 1);
  assert.equal(plan.chargeable, 1);
  assert.equal(plan.free[0].decision.action, "run");
});

test("Pro reports unavailable until the platform proxy reports configured", async () => {
  resetProState();
  assert.equal(proAvailability(), "unavailable");
  assert.equal(proAvailable(), false);
  await proxyConfigured();
  assert.equal(proAvailability(), "awake");
  assert.equal(proAvailable(), true);
  await proxyHealth({ ok: false, configured: false });
  assert.equal(proAvailable(), false);
});

test("Pro metadata carries no file content and no document text", () => {
  const metadata = proRunMetadata("summarize-contract", 12, 1700000000000);
  assert.deepEqual(metadata, {
    capabilityId: "summarize-contract",
    pageCount: 12,
    startedAt: 1700000000000,
  });
  assert.deepEqual(Object.keys(metadata).sort(), [
    "capabilityId",
    "pageCount",
    "startedAt",
  ]);
});

test("no local engine claims a paid capability, even with an endpoint configured", async () => {
  proOnServer();
  await proxyConfigured();
  await ensureEngine();
  assert.equal(
    localResolveEngine(capabilityMenu.get(proId)),
    undefined,
    "the browser resolver must not hand a paid capability to Mini",
  );
  assert.equal(localResolveEngine(capabilityMenu.get(freeId))?.id, "pdf");

  const outcome = await runCapability(
    proId,
    { files: [{ name: "a.pdf", bytes: await makePdf(1) }] },
    "gate test",
  );
  assert.equal(outcome.ok, false);
  assert.equal(
    outcome.status,
    "unavailable",
    "with no Pro transport a paid capability cannot be answered at all",
  );
  assert.deepEqual(outcome.outputs, []);
});

test("a cancelled request stops being in flight and is never charged", () => {
  resetRouteContext();
  assert.equal(beginRequest(freeId), true);
  assert.equal(gate(freeId, getRouteContext()).action, "refuse");

  const cancelled = cancelRequest(freeId);
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.charge, false);
  assert.equal(gate(freeId, getRouteContext()).action, "run");
  assert.equal(cancelRequest(freeId).cancelled, false);
  endRequest(freeId);
});

test("closing a request before it starts delivers nothing", async () => {
  resetRouteContext();
  const controller = new AbortController();
  controller.abort();

  const outcome = await runCapability(
    freeId,
    { files: [{ name: "a.pdf", bytes: await makePdf(1) }] },
    "gate test",
    controller.signal,
  );
  assert.equal(outcome.status, "aborted");
  assert.equal(outcome.ok, false);
  assert.deepEqual(outcome.outputs, []);
  assert.equal(
    gate(freeId, getRouteContext()).action,
    "run",
    "a cancelled run leaves nothing behind that blocks the next one",
  );
});

test("a mixed request delivers the free part and names the paid part it did not", async () => {
  resetRouteContext();
  const result = await runMixedCapabilities(
    [
      {
        capabilityId: freeId,
        params: {
          files: [
            { name: "a.pdf", bytes: await makePdf(1) },
            { name: "b.pdf", bytes: await makePdf(1) },
          ],
        },
      },
      {
        capabilityId: proId,
        params: { files: [{ name: "a.pdf", bytes: await makePdf(1) }] },
      },
    ],
    "gate test",
  );

  const free = result.outcomes.find((item) => item.capabilityId === freeId);
  const paid = result.outcomes.find((item) => item.capabilityId === proId);
  assert.equal(free?.outcome.ok, true);
  assert.ok((free?.outcome.outputs.length ?? 0) > 0);
  assert.equal(paid?.outcome.ok, false);
  assert.deepEqual(paid?.outcome.outputs, []);
  assert.match(result.message ?? "", /free part was delivered \(1 of 1\)/);
  assert.match(result.message ?? "", new RegExp(proId));
  assert.match(result.message ?? "", /upgrade_required/);
});

test("a run that does not verify delivers no bytes", async () => {
  resetRouteContext();
  const { pdfEngine } = await import("../src/core/engines/pdfEngine.ts");
  unregisterEngine("pdf");
  registerEngine({
    id: "pdf",
    supports: (capability) => capability.id === freeId,
    execute: async () => ({
      ok: true,
      verified: false,
      outputs: [new Uint8Array([1, 2, 3])],
    }),
  });
  try {
    const outcome = await runCapability(
      freeId,
      {
        files: [
          { name: "a.pdf", bytes: await makePdf(1) },
          { name: "b.pdf", bytes: await makePdf(1) },
        ],
      },
      "gate test",
    );
    assert.equal(outcome.ok, false);
    assert.equal(outcome.status, "unverified");
    assert.deepEqual(
      outcome.outputs,
      [],
      "an unverified result is never handed to the caller",
    );
  } finally {
    unregisterEngine("pdf");
    registerEngine(pdfEngine);
  }
});
