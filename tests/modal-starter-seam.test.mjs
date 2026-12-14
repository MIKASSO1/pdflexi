// The Modal Starter seam. No real endpoint is configured in this build and none is
// invented: the seam exists so the owner can point the app at their Modal deployment
// with one env var, and until then every paid request is refused as unavailable.
// The URL is not a secret; the Modal token lives server-side and never reaches
// this code, this repo or this chat.

import test from "node:test";
import assert from "node:assert/strict";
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
