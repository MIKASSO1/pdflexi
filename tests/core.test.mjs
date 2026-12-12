import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildMenu,
  validateOrder,
  validateTicket,
  runTicket,
  redactOrder,
  CONTRACT_VERSION,
} from "../src/core/capabilities/contract.mjs";

const registry = JSON.parse(readFileSync(new URL("../src/data/capabilities.json", import.meta.url)));
const { menu, issues } = buildMenu(registry);

const order = (capabilityId, params, provenance = "merge my three PDFs into one") => ({
  capabilityId,
  params,
  provenance,
});

test("the menu binds every registry capability to exactly one engine operation", () => {
  assert.equal(menu.size, 41);
  assert.deepEqual(issues, []);
  for (const capability of menu.values()) {
    assert.ok(capability.engine, `${capability.id} needs an engine`);
    assert.ok(capability.op, `${capability.id} needs an operation`);
    assert.ok(capability.params, `${capability.id} needs a parameter contract`);
  }
  assert.equal([...menu.values()].filter((c) => c.tier === "free").length, 25);
  assert.equal([...menu.values()].filter((c) => c.tier === "pro").length, 16);
});

test("an unknown capability is refused instead of guessed", () => {
  const found = validateOrder(order("summarize-everything", {}), menu);
  assert.equal(found[0].code, "unknown_capability");
});

test("an order must quote the request that produced it", () => {
  const found = validateOrder(order("merge", { files: ["a", "b"] }, ""), menu);
  assert.ok(found.some((i) => i.code === "missing_provenance"));
});

test("parameters are checked against the capability contract", () => {
  assert.deepEqual(validateOrder(order("merge", { files: ["a", "b"] }), menu), []);
  assert.ok(validateOrder(order("merge", { files: ["a"] }), menu).some((i) => i.code === "invalid_param"));
  assert.ok(validateOrder(order("rotate", { files: ["a"], pages: [1], angle: 45 }), menu).some((i) => i.code === "invalid_param"));
  assert.deepEqual(validateOrder(order("rotate", { files: ["a"], pages: [1], angle: 90 }), menu), []);
  assert.ok(validateOrder(order("delete-pages", {}), menu).some((i) => i.code === "missing_param"));
  // compress used to reject files as an unknown parameter; it takes one input file now.
  assert.deepEqual(validateOrder(order("compress", { files: ["a"], level: "medium" }), menu), []);
  assert.ok(validateOrder(order("compress", { level: "medium" }), menu).some((i) => i.code === "missing_param"));
  assert.ok(validateOrder(order("rotate", { files: ["a"], pages: { from: 5, to: 2 }, angle: 90 }), menu).some((i) => i.code === "invalid_param"));
  assert.deepEqual(validateOrder(order("rotate", { files: ["a"], pages: { from: 2, to: 5 }, angle: 90 }), menu), []);
});

test("the six single-input pdf ops accept the file they act on", () => {
  const orders = {
    compress: { level: "medium" },
    "delete-pages": { pages: [1] },
    reorder: { order: [1] },
    sign: { signature: "K" },
    protect: { password: "s3cret" },
    unlock: { password: "s3cret" },
  };
  for (const [id, rest] of Object.entries(orders)) {
    const issues = validateOrder(order(id, { files: ["a"], ...rest }), menu);
    assert.equal(issues.some((i) => i.code === "unknown_param"), false, `${id} takes files`);
    assert.deepEqual(issues, [], `${id} is valid with a file`);
  }
});

test("a ticket refuses steps that depend on steps which have not run", () => {
  const ticket = {
    schemaVersion: CONTRACT_VERSION,
    goal: "merge then delete the last page of the second file",
    steps: [
      { id: "s2", capabilityId: "delete-pages", params: { pages: [3] }, provenance: "delete the last page", dependsOn: ["s1"] },
      { id: "s1", capabilityId: "merge", params: { files: ["a", "b"] }, provenance: "merge the files" },
    ],
  };
  const found = validateTicket(ticket, menu);
  assert.ok(found.some((i) => i.code === "out_of_order_dependency"));
});

test("a ticket without steps, goal or version is refused", () => {
  assert.ok(validateTicket({ schemaVersion: CONTRACT_VERSION, goal: "done", steps: [] }, menu).some((i) => i.code === "empty_ticket"));
  assert.ok(validateTicket({ schemaVersion: CONTRACT_VERSION, goal: "", steps: [order("merge", { files: ["a", "b"] })] }, menu).some((i) => i.code === "missing_goal"));
  const legacy = { goal: "merge", steps: [{ ...order("merge", { files: ["a", "b"] }), id: "s1" }] };
  assert.ok(validateTicket(legacy, menu).some((i) => i.code === "unsupported_version"));
});

test("the orchestrator runs verified steps in order and stops at the first failure", async () => {
  const calls = [];
  const engine = (behaviour) => ({
    id: "fake",
    supports: () => true,
    execute: async ({ order: step }) => {
      calls.push(step.capabilityId);
      return behaviour(step);
    },
  });
  const ticket = {
    schemaVersion: CONTRACT_VERSION,
    goal: "merge then number the pages",
    steps: [
      { id: "s1", capabilityId: "merge", params: { files: ["a", "b"] }, provenance: "merge the files" },
      { id: "s2", capabilityId: "page-numbers", params: { files: ["a"], start: 1 }, provenance: "number the pages", dependsOn: ["s1"] },
    ],
  };

  const done = await runTicket(ticket, { menu, resolveEngine: () => engine(() => ({ ok: true, verified: true, outputs: ["out.pdf"] })) });
  assert.equal(done.status, "ok");
  assert.deepEqual(calls, ["merge", "page-numbers"]);

  calls.length = 0;
  const failing = await runTicket(ticket, {
    menu,
    resolveEngine: () => engine((step) => (step.id === "s1" ? { ok: false, verified: false, outputs: [], error: { code: "broken", message: "no" } } : { ok: true, verified: true, outputs: [] })),
  });
  assert.equal(failing.status, "failed");
  assert.equal(failing.failedStep, "s1");
  assert.deepEqual(calls, ["merge"]);

  calls.length = 0;
  const unverified = await runTicket(ticket, { menu, resolveEngine: () => engine(() => ({ ok: true, verified: false, outputs: [] })) });
  assert.equal(unverified.status, "unverified");
  assert.deepEqual(calls, ["merge"]);
});

test("a ticket stops when the required engine is not installed", async () => {
  const ticket = {
    schemaVersion: CONTRACT_VERSION,
    goal: "rotate page one",
    steps: [{ id: "s1", capabilityId: "rotate", params: { files: ["a"], pages: [1], angle: 90 }, provenance: "rotate page one" }],
  };
  const outcome = await runTicket(ticket, { menu, resolveEngine: () => undefined });
  assert.equal(outcome.status, "unavailable");
});

test("invalid tickets never reach an engine", async () => {
  let called = false;
  const outcome = await runTicket(
    { schemaVersion: CONTRACT_VERSION, goal: "bad", steps: [{ id: "s1", capabilityId: "merge", params: { files: [] }, provenance: "" }] },
    { menu, resolveEngine: () => ({ execute: async () => { called = true; return { ok: true, verified: true, outputs: [] }; } }) },
  );
  assert.equal(outcome.status, "invalid");
  assert.equal(called, false);
});

test("secrets are redacted before an order is shown", () => {
  const shown = redactOrder(order("protect", { password: "my-secret" }));
  assert.equal(shown.params.password, "••••••");
  assert.equal(order("protect", { password: "my-secret" }).params.password, "my-secret");
});

test("the four convert capabilities take exactly one file", () => {
  for (const id of ["pdf-to-word", "word-to-pdf", "pdf-to-excel", "excel-to-pdf"]) {
    // these used to declare no params at all: a validated order was refused with unknown_param
    assert.deepEqual(validateOrder(order(id, { files: ["a.docx"] }), menu), [], id);
    assert.ok(validateOrder(order(id, {}), menu).some((i) => i.code === "missing_param"), id);
    assert.ok(validateOrder(order(id, { files: ["a", "b"] }), menu).some((i) => i.code === "invalid_param"), id);
  }
});

test("the convert engine is registered and an unimplemented convert op answers not_implemented", async () => {
  const { ensureEngine } = await import("../src/core/engines/setup.ts");
  const { listEngines, resolveEngine } = await import("../src/core/engines/registry.ts");
  await ensureEngine();
  assert.ok(listEngines().includes("convert"), "convert engine is registered");
  // All four convert ops are implemented now, so word-to-pdf reaches its own reader
  // instead of answering not_implemented; an order with a name but no bytes fails
  // the input guard rather than the dispatcher's "unavailable".
  const outcome = await runTicket(
    {
      schemaVersion: CONTRACT_VERSION,
      goal: "convert my word document to pdf",
      steps: [{ id: "s1", capabilityId: "word-to-pdf", params: { files: ["a.docx"] }, provenance: "convert my word document to pdf" }],
    },
    { menu, resolveEngine },
  );
  assert.equal(outcome.status, "failed");
  assert.equal(outcome.failedStep, "s1");
  const step = outcome.results?.[0]?.result;
  assert.equal(step?.error?.code, "invalid_files");
});
