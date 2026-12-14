// Every run goes through the gate: the router decides, the gate adds whether the
// Pro pool exists and whether the same request is already running. These cases
// pin that no paid service is ever answered by Mini.
import test from "node:test";
import assert from "node:assert/strict";
import { runCapability } from "../src/core/engines/setup.ts";
import {
  PRO_UNAVAILABLE_MESSAGE,
  configurePro,
  proAvailable,
  proRunMetadata,
  proAvailability,
} from "../src/core/engines/proEngine.ts";
import {
  DUPLICATE_MESSAGE,
  beginRequest,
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

const freeId = "merge";
const proId = "summarize-contract";

const proOnServer = () => {
  resetRouteContext();
  setRouteContext({ plan: "pro", mode: "server", device: "unknown" });
};

test.afterEach(() => {
  resetRouteContext();
  resetInFlight();
  configurePro(null);
});

test("a free service passes the gate and runs on Mini", () => {
  const decision = gate(freeId, getRouteContext());
  assert.equal(decision.action, "run");
  assert.equal(decision.decision.engine, "mini");
});

test("a paid service is refused while no Pro pool is configured", () => {
  proOnServer();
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

test("a billable part is counted before delivery, not after", () => {
  proOnServer();
  configurePro("https://pro.invalid");
  const plan = splitMixed([freeId, proId], getRouteContext());
  assert.equal(plan.paid.length, 1);
  assert.equal(plan.chargeable, 1);
  assert.equal(plan.free[0].decision.action, "run");
});

test("Pro reports unavailable until an endpoint is configured", () => {
  assert.equal(proAvailability(), "unavailable");
  assert.equal(proAvailable(), false);
  configurePro("https://pro.invalid");
  assert.equal(proAvailability(), "awake");
  assert.equal(proAvailable(), true);
  configurePro(null);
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
