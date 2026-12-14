// The router is the only place that may answer "who does this work, and is it
// billable". These cases pin each branch of that decision, and the rule that a
// refusal never charges.
import test from "node:test";
import assert from "node:assert/strict";
import {
  SLOW_DEVICE_MESSAGE,
  WEAK_DEVICE_MESSAGE,
  WAKE_MESSAGE,
  freeServiceIds,
  proServiceIds,
  deviceTierOf,
  route,
  tierOf,
} from "../src/core/router/lexiRouter.ts";

const freeId = "merge"; // tier "free" in the catalogue
const proId = "summarize-contract"; // tier "pro" in the catalogue

const base = { capabilityId: freeId, plan: "free", mode: "server" };

test("a free service runs on Mini in the browser for a free account", () => {
  const decision = route({ ...base });
  assert.deepEqual(decision, {
    action: "run",
    engine: "mini",
    location: "browser",
    charge: false,
    wake: false,
    slow: false,
    message: null,
  });
});

test("a free service ignores the mode the picker is on", () => {
  for (const mode of ["server", "local"]) {
    const decision = route({ ...base, mode, device: "weak" });
    assert.equal(decision.action, "run");
    assert.equal(decision.engine, "mini");
    assert.equal(decision.charge, false);
  }
});

test("a Pro account asking for a paid service on Server runs Pro in the cloud", () => {
  const decision = route({ capabilityId: proId, plan: "pro", mode: "server" });
  assert.equal(decision.action, "run");
  assert.equal(decision.engine, "pro");
  assert.equal(decision.location, "cloud");
  assert.equal(decision.charge, true);
  assert.equal(decision.wake, false);
});

test("a sleeping Pro server still runs the work, and the user is told to wait", () => {
  const decision = route({
    capabilityId: proId,
    plan: "pro",
    mode: "server",
    proServer: "sleeping",
  });
  assert.equal(decision.action, "run");
  assert.equal(decision.wake, true);
  assert.equal(decision.message, WAKE_MESSAGE);
});

test("a paid service on a free account is refused with an upgrade message", () => {
  const decision = route({ capabilityId: proId, plan: "free", mode: "server" });
  assert.equal(decision.action, "refuse");
  assert.equal(decision.reason, "upgrade_required");
  assert.equal(decision.charge, false);
  assert.equal(decision.engine, null);
  assert.match(decision.message, /Upgrade to Pro/);
});

test("a Pro account on a strong device runs Pro locally, never in the cloud", () => {
  const decision = route({
    capabilityId: proId,
    plan: "pro",
    mode: "local",
    device: "strong",
  });
  assert.equal(decision.action, "run");
  assert.equal(decision.engine, "pro");
  assert.equal(decision.location, "device");
  assert.equal(decision.charge, true);
});

test("a weak device is steered to Server instead of running Pro locally", () => {
  const decision = route({
    capabilityId: proId,
    plan: "pro",
    mode: "local",
    device: "weak",
  });
  assert.equal(decision.action, "refuse");
  assert.equal(decision.reason, "device_too_weak");
  assert.equal(decision.message, WEAK_DEVICE_MESSAGE);
  assert.equal(decision.charge, false);
});

test("a failed verification refuses delivery and charges nothing", () => {
  for (const plan of ["free", "pro"]) {
    for (const mode of ["server", "local"]) {
      const decision = route({
        capabilityId: proId,
        plan,
        mode,
        device: "strong",
        verification: "failed",
      });
      assert.equal(decision.action, "refuse");
      assert.equal(decision.reason, "verification_failed");
      assert.equal(decision.charge, false);
      assert.match(decision.message, /nothing was charged/);
    }
  }
});

test("a failed verification refuses even a free service", () => {
  const decision = route({ ...base, verification: "failed" });
  assert.equal(decision.action, "refuse");
  assert.equal(decision.reason, "verification_failed");
  assert.equal(decision.charge, false);
});

test("verification passes without changing the route", () => {
  const decision = route({
    capabilityId: proId,
    plan: "pro",
    mode: "server",
    verification: "passed",
  });
  assert.equal(decision.action, "run");
  assert.equal(decision.engine, "pro");
});

test("exhausted credits are reported before any work starts", () => {
  const decision = route({
    capabilityId: proId,
    plan: "pro",
    mode: "server",
    credits: 0,
  });
  assert.equal(decision.action, "refuse");
  assert.equal(decision.reason, "out_of_credits");
  assert.equal(decision.charge, false);
});

test("credits that were never checked do not block a paid run", () => {
  const decision = route({
    capabilityId: proId,
    plan: "pro",
    mode: "server",
    credits: undefined,
  });
  assert.equal(decision.action, "run");
  assert.equal(decision.charge, true);
});

test("an id outside the catalogue starts no work", () => {
  const decision = route({
    capabilityId: "not-a-tool",
    plan: "pro",
    mode: "server",
  });
  assert.equal(decision.action, "refuse");
  assert.equal(decision.reason, "unknown_capability");
  assert.equal(decision.charge, false);
});

test("no refusal ever carries a charge", () => {
  const refusals = [
    { capabilityId: "not-a-tool", plan: "pro", mode: "server" },
    { capabilityId: proId, plan: "free", mode: "server" },
    { capabilityId: proId, plan: "pro", mode: "server", credits: 0 },
    { capabilityId: proId, plan: "pro", mode: "local", device: "weak" },
    {
      capabilityId: proId,
      plan: "pro",
      mode: "server",
      verification: "failed",
    },
  ];
  for (const request of refusals) {
    const decision = route(request);
    assert.equal(decision.action, "refuse", JSON.stringify(request));
    assert.equal(decision.charge, false);
  }
});

test("only a Pro run on a Pro account is billable", () => {
  const billable = [];
  for (const capabilityId of [...freeServiceIds, ...proServiceIds]) {
    for (const plan of ["free", "pro"]) {
      for (const mode of ["server", "local"]) {
        const decision = route({ capabilityId, plan, mode, device: "strong" });
        if (decision.charge) billable.push(`${capabilityId}/${plan}/${mode}`);
        if (decision.charge) {
          assert.equal(decision.action, "run");
          assert.equal(decision.engine, "pro");
          assert.equal(plan, "pro");
          assert.ok(proServiceIds.includes(capabilityId));
        }
      }
    }
  }
  assert.equal(billable.length, proServiceIds.length * 2);
});

test("the catalogue still splits into 25 free and 17 paid services", () => {
  assert.equal(freeServiceIds.length, 25);
  assert.equal(proServiceIds.length, 17);
  assert.equal(tierOf(freeId), "free");
  assert.equal(tierOf(proId), "pro");
  assert.equal(tierOf("not-a-tool"), null);
});

test("a device is strong only at 16 GB and 8 cores, and unmeasured is never strong", () => {
  assert.equal(deviceTierOf({ memoryGB: 16, cores: 8 }), "strong");
  assert.equal(deviceTierOf({ memoryGB: 32, cores: 12 }), "strong");
  assert.equal(deviceTierOf({ memoryGB: 8, cores: 8 }), "borderline");
  assert.equal(deviceTierOf({ memoryGB: 15, cores: 8 }), "borderline");
  assert.equal(deviceTierOf({ memoryGB: 4, cores: 8 }), "weak");
  assert.equal(deviceTierOf({ memoryGB: 16, cores: 4 }), "weak");
  assert.equal(deviceTierOf({}), "unknown");
  assert.equal(deviceTierOf({ memoryGB: 32 }), "unknown");
});

test("a borderline device may run Local, is told it may be slow, and can switch", () => {
  const decision = route({
    capabilityId: proId,
    plan: "pro",
    mode: "local",
    device: "borderline",
  });
  assert.equal(decision.action, "run");
  assert.equal(decision.location, "device");
  assert.equal(decision.slow, true);
  assert.equal(decision.message, SLOW_DEVICE_MESSAGE);
});

test("an unmeasured device is offered Server by default and warned if it insists on Local", () => {
  const asChosen = route({ capabilityId: proId, plan: "pro", mode: "local" });
  assert.equal(asChosen.action, "run");
  assert.equal(asChosen.slow, true);

  // The picker's own default is Server, so an unmeasured device costs nothing.
  const byDefault = route({
    capabilityId: proId,
    plan: "pro",
    mode: "server",
    device: "unknown",
  });
  assert.equal(byDefault.action, "run");
  assert.equal(byDefault.location, "cloud");
  assert.equal(byDefault.slow, false);
});
