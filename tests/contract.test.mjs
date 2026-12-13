import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  CONTRACT_VERSION,
  buildMenu,
  validateOrder,
  validateTicket,
  redactOrder,
  runTicket,
} from "../src/core/capabilities/contract.mjs";

const capabilities = JSON.parse(
  readFileSync(
    new URL("../src/data/capabilities.json", import.meta.url),
    "utf8",
  ),
);
const { menu, issues: menuIssues } = buildMenu(capabilities);

const codes = (issues) => issues.map((issue) => issue.code);
const order = (overrides) => ({
  capabilityId: "merge",
  params: { files: ["a.pdf", "b.pdf"] },
  provenance: "merge these two",
  ...overrides,
});

test("the registry builds a menu with no binding problems", () => {
  assert.equal(CONTRACT_VERSION, 1);
  assert.equal(menu.size, capabilities.length);
  assert.deepEqual(menuIssues, []);
});

test("every executable capability declares engine, op and output", () => {
  for (const capability of menu.values()) {
    if (capability.params === null) continue;
    assert.equal(typeof capability.engine, "string", `${capability.id} engine`);
    assert.equal(typeof capability.op, "string", `${capability.id} op`);
    assert.ok(
      ["pdf", "files", "text", "json"].includes(capability.output),
      `${capability.id} output`,
    );
  }
});

test("a correct order passes validation", () => {
  assert.deepEqual(validateOrder(order(), menu), []);
});

test("an unknown capability is rejected", () => {
  assert.deepEqual(
    codes(validateOrder(order({ capabilityId: "teleport" }), menu)),
    ["unknown_capability"],
  );
});

test("a missing required parameter is rejected and names the parameter", () => {
  const issues = validateOrder(order({ params: {} }), menu);
  assert.deepEqual(codes(issues), ["missing_param"]);
  assert.equal(issues[0].param, "files");
});

test("a wrong value type is rejected", () => {
  assert.deepEqual(
    codes(validateOrder(order({ params: { files: "a.pdf" } }), menu)),
    ["invalid_param"],
  );
  assert.deepEqual(
    codes(
      validateOrder(
        {
          capabilityId: "rotate",
          params: { files: ["a.pdf"], pages: [1], angle: "90" },
          provenance: "rotate it",
        },
        menu,
      ),
    ),
    ["invalid_param"],
  );
  assert.deepEqual(
    codes(
      validateOrder(
        {
          capabilityId: "ocr",
          params: { files: ["a.pdf"], language: "AR" },
          provenance: "read the scan",
        },
        menu,
      ),
    ),
    ["invalid_param"],
  );
});

test("an unknown parameter key is rejected with its own code", () => {
  const issues = validateOrder(
    order({ params: { files: ["a.pdf", "b.pdf"], password: "x" } }),
    menu,
  );
  assert.deepEqual(codes(issues), ["unknown_param"]);
  assert.equal(issues[0].param, "password");
});

test("a missing or blank provenance is rejected", () => {
  assert.deepEqual(
    codes(validateOrder(order({ provenance: undefined }), menu)),
    ["missing_provenance"],
  );
  assert.deepEqual(codes(validateOrder(order({ provenance: "   " }), menu)), [
    "missing_provenance",
  ]);
});

test("values outside their range are rejected", () => {
  const eleven = Array.from({ length: 11 }, (_, index) => `p${index}.pdf`);
  assert.deepEqual(
    codes(validateOrder(order({ params: { files: eleven } }), menu)),
    ["invalid_param"],
  );
  assert.deepEqual(
    codes(
      validateOrder(
        {
          capabilityId: "watermark",
          params: { files: ["draft.pdf"], text: "draft", opacity: 2 },
          provenance: "stamp draft",
        },
        menu,
      ),
    ),
    ["invalid_param"],
  );
});

test("an empty list where items are required is rejected", () => {
  assert.deepEqual(
    codes(validateOrder(order({ params: { files: [] } }), menu)),
    ["invalid_param"],
  );
});

test("a blank secret is rejected", () => {
  assert.deepEqual(
    codes(
      validateOrder(
        {
          capabilityId: "protect",
          params: { files: ["in.pdf"], password: "   " },
          provenance: "lock it",
        },
        menu,
      ),
    ),
    ["invalid_param"],
  );
});

test("a page selection accepts a list or a range and rejects the rest", () => {
  const pages = (value) =>
    codes(
      validateOrder(
        {
          capabilityId: "delete-pages",
          params: { files: ["in.pdf"], pages: value },
          provenance: "drop the cover",
        },
        menu,
      ),
    );
  assert.deepEqual(pages([1, 2]), []);
  assert.deepEqual(pages({ from: 2, to: 4 }), []);
  assert.deepEqual(pages([]), ["invalid_param"]);
  assert.deepEqual(pages({ from: 4, to: 2 }), ["invalid_param"]);
});

test("redaction hides secrets and leaves the original order untouched", () => {
  const locked = {
    capabilityId: "protect",
    params: { password: "s3cret" },
    provenance: "lock it",
  };
  const redacted = redactOrder(locked);
  assert.equal(redacted.params.password, "••••••");
  assert.equal(locked.params.password, "s3cret");
});

test("redaction keeps orders without secrets unchanged", () => {
  const plain = order();
  assert.deepEqual(redactOrder(plain), plain);
});

test("a valid ticket of ordered steps passes", () => {
  const ticket = {
    schemaVersion: 1,
    goal: "clean up the contract",
    steps: [
      {
        id: "one",
        capabilityId: "merge",
        params: { files: ["a.pdf", "b.pdf"] },
        provenance: "merge them",
      },
      {
        id: "two",
        capabilityId: "compress",
        params: { files: ["in.pdf"], level: "high" },
        provenance: "then shrink it",
        dependsOn: ["one"],
      },
    ],
  };
  assert.deepEqual(validateTicket(ticket, menu), []);
});

test("a ticket with an unsupported schema version is rejected", () => {
  const ticket = {
    schemaVersion: 2,
    goal: "x y z",
    steps: [
      {
        id: "a",
        capabilityId: "repair",
        params: { files: ["in.pdf"] },
        provenance: "fix it",
      },
    ],
  };
  assert.ok(
    codes(validateTicket(ticket, menu)).includes("unsupported_version"),
  );
});

test("an empty ticket is rejected", () => {
  assert.deepEqual(
    codes(
      validateTicket(
        { schemaVersion: 1, goal: "do something", steps: [] },
        menu,
      ),
    ),
    ["empty_ticket"],
  );
});

test("duplicate step ids are rejected", () => {
  const ticket = {
    schemaVersion: 1,
    goal: "twice",
    steps: [
      { id: "same", capabilityId: "repair", provenance: "fix it" },
      { id: "same", capabilityId: "repair", provenance: "fix it again" },
    ],
  };
  assert.ok(codes(validateTicket(ticket, menu)).includes("duplicate_step"));
});

test("a dependency on a later step is rejected", () => {
  const ticket = {
    schemaVersion: 1,
    goal: "out of order",
    steps: [
      {
        id: "first",
        capabilityId: "repair",
        provenance: "fix it",
        dependsOn: ["second"],
      },
      { id: "second", capabilityId: "repair", provenance: "fix it" },
    ],
  };
  assert.ok(
    codes(validateTicket(ticket, menu)).includes("out_of_order_dependency"),
  );
});

test("a self dependency and a missing dependency are rejected", () => {
  const self = {
    schemaVersion: 1,
    goal: "loop",
    steps: [
      {
        id: "a",
        capabilityId: "repair",
        provenance: "fix it",
        dependsOn: ["a"],
      },
    ],
  };
  assert.ok(codes(validateTicket(self, menu)).includes("bad_dependency"));
  const missing = {
    schemaVersion: 1,
    goal: "ghost",
    steps: [
      {
        id: "a",
        capabilityId: "repair",
        provenance: "fix it",
        dependsOn: ["ghost"],
      },
    ],
  };
  assert.ok(
    codes(validateTicket(missing, menu)).includes("out_of_order_dependency"),
  );
});

test("an invalid step carries its step id on every issue", () => {
  const ticket = {
    schemaVersion: 1,
    goal: "bad step",
    steps: [
      {
        id: "broken",
        capabilityId: "merge",
        params: {},
        provenance: "merge nothing",
      },
    ],
  };
  const issues = validateTicket(ticket, menu);
  assert.ok(issues.length > 0);
  assert.ok(issues.every((issue) => issue.stepId === "broken"));
});

test("an invalid ticket never runs", async () => {
  const outcome = await runTicket(
    { schemaVersion: 1, goal: "x y z", steps: [] },
    { menu },
  );
  assert.equal(outcome.status, "invalid");
  assert.equal(outcome.ok, false);
});

test("a step with no engine is unavailable rather than an exception", async () => {
  const ticket = {
    schemaVersion: 1,
    goal: "merge them",
    steps: [
      {
        id: "a",
        capabilityId: "merge",
        params: { files: ["a.pdf", "b.pdf"] },
        provenance: "merge them",
      },
    ],
  };
  const outcome = await runTicket(ticket, {
    menu,
    resolveEngine: () => undefined,
  });
  assert.equal(outcome.status, "unavailable");
  assert.equal(outcome.failedStep, "a");
});

test("an engine that does not verify fails the step", async () => {
  const ticket = {
    schemaVersion: 1,
    goal: "merge them",
    steps: [
      {
        id: "a",
        capabilityId: "merge",
        params: { files: ["a.pdf", "b.pdf"] },
        provenance: "merge them",
      },
    ],
  };
  const outcome = await runTicket(ticket, {
    menu,
    resolveEngine: () => ({
      id: "fake",
      supports: () => true,
      execute: async () => ({ ok: true, verified: false, outputs: [] }),
    }),
  });
  assert.equal(outcome.status, "unverified");
  assert.equal(outcome.results.length, 1);
});

test("an engine error stops the ticket at the failing step", async () => {
  const calls = [];
  const engine = {
    id: "fake",
    supports: () => true,
    execute: async ({ order: step }) => {
      calls.push(step.capabilityId);
      return step.capabilityId === "repair"
        ? {
            ok: false,
            verified: false,
            outputs: [],
            error: { code: "broken", message: "no" },
          }
        : { ok: true, verified: true, outputs: ["x"] };
    },
  };
  const ticket = {
    schemaVersion: 1,
    goal: "two steps",
    steps: [
      {
        id: "a",
        capabilityId: "repair",
        params: { files: ["in.pdf"] },
        provenance: "fix it",
      },
      {
        id: "b",
        capabilityId: "compress",
        params: { files: ["in.pdf"], level: "low" },
        provenance: "then shrink it",
        dependsOn: ["a"],
      },
    ],
  };
  const outcome = await runTicket(ticket, {
    menu,
    resolveEngine: () => engine,
  });
  assert.equal(outcome.status, "failed");
  assert.equal(outcome.failedStep, "a");
  assert.deepEqual(calls, ["repair"]);
});

test("an aborted signal stops the ticket before the next step", async () => {
  const controller = new AbortController();
  const engine = {
    id: "fake",
    supports: () => true,
    execute: async () => {
      controller.abort();
      return { ok: true, verified: true, outputs: [] };
    },
  };
  const ticket = {
    schemaVersion: 1,
    goal: "two steps",
    steps: [
      {
        id: "a",
        capabilityId: "repair",
        params: { files: ["in.pdf"] },
        provenance: "fix it",
      },
      {
        id: "b",
        capabilityId: "repair",
        params: { files: ["in.pdf"] },
        provenance: "fix it",
      },
    ],
  };
  const outcome = await runTicket(ticket, {
    menu,
    resolveEngine: () => engine,
    signal: controller.signal,
  });
  assert.equal(outcome.status, "aborted");
  assert.equal(outcome.failedStep, "b");
});

test("a successful ticket reports every step and its events in order", async () => {
  const events = [];
  const engine = {
    id: "fake",
    supports: () => true,
    execute: async () => ({ ok: true, verified: true, outputs: ["x"] }),
  };
  const ticket = {
    schemaVersion: 1,
    goal: "two steps",
    steps: [
      {
        id: "a",
        capabilityId: "repair",
        params: { files: ["in.pdf"] },
        provenance: "fix it",
      },
      {
        id: "b",
        capabilityId: "compress",
        params: { files: ["in.pdf"], level: "low" },
        provenance: "then shrink it",
        dependsOn: ["a"],
      },
    ],
  };
  const outcome = await runTicket(ticket, {
    menu,
    resolveEngine: () => engine,
    onStep: (event) => events.push(`${event.step.id}:${event.state}`),
  });
  assert.equal(outcome.status, "ok");
  assert.equal(outcome.ok, true);
  assert.deepEqual(
    outcome.results.map((result) => result.stepId),
    ["a", "b"],
  );
  assert.deepEqual(events, ["a:running", "a:done", "b:running", "b:done"]);
});

const SINGLE_FILE_PDF_TOOLS = {
  "pdf-to-json": {},
  "auto-rename": {},
  "extract-images": {},
  "extract-tables-basic": {},
  "redact-basic": {
    rects: [{ page: 1, x: 10, y: 10, width: 100, height: 20 }],
  },
  "edit-text": { find: "ACME", replace: "Beta" },
};

test("the six single-file PDF tools declare one file and accept it, exactly like compress", () => {
  const expected = menu.get("compress").params.files;
  for (const [id, extra] of Object.entries(SINGLE_FILE_PDF_TOOLS)) {
    const capability = menu.get(id);
    assert.ok(capability, `${id} exists`);
    assert.deepEqual(capability.params.files, expected, `${id} files`);
    const accepted = validateOrder(
      order({ capabilityId: id, params: { files: ["a.pdf"], ...extra } }),
      menu,
    );
    assert.deepEqual(accepted, [], `${id} accepts one file`);
    const missing = validateOrder(
      order({ capabilityId: id, params: { ...extra } }),
      menu,
    );
    assert.equal(codes(missing)[0], "missing_param", `${id} requires the file`);
    assert.equal(missing[0].param, "files", `${id} names the missing file`);
  }
});

const STAMP_STYLE = {
  position: "center",
  size: 24,
  opacity: 1,
  color: "#000000",
  rotation: 0,
};

test("batch-stamp takes one to ten files and every style value from the order", () => {
  const files = menu.get("batch-stamp").params.files;
  assert.equal(files.min, 1);
  assert.equal(files.max, 10);
  const one = validateOrder(
    order({
      capabilityId: "batch-stamp",
      params: { files: ["a.pdf"], text: "PAID", ...STAMP_STYLE },
    }),
    menu,
  );
  assert.deepEqual(codes(one), []);
  const many = Array.from({ length: 10 }, (_, index) => `doc-${index + 1}.pdf`);
  assert.deepEqual(
    codes(
      validateOrder(
        order({
          capabilityId: "batch-stamp",
          params: { files: many, text: "PAID", ...STAMP_STYLE },
        }),
        menu,
      ),
    ),
    [],
    "10 files are accepted",
  );
  assert.deepEqual(
    codes(
      validateOrder(
        order({
          capabilityId: "batch-stamp",
          params: {
            files: [...many, "doc-11.pdf"],
            text: "PAID",
            ...STAMP_STYLE,
          },
        }),
        menu,
      ),
    ),
    ["invalid_param"],
    "11 files are refused",
  );
  for (const key of Object.keys(STAMP_STYLE)) {
    const rest = { ...STAMP_STYLE };
    delete rest[key];
    const issues = validateOrder(
      order({
        capabilityId: "batch-stamp",
        params: { files: ["a.pdf"], text: "PAID", ...rest },
      }),
      menu,
    );
    assert.equal(codes(issues)[0], "missing_param", `${key} is required`);
    assert.equal(issues[0].param, key);
  }
});

test("an unrecognised param on a PDF tool is still refused as unknown_param", () => {
  const issues = validateOrder(
    order({
      capabilityId: "pdf-to-json",
      params: { files: ["a.pdf"], colour: "red" },
    }),
    menu,
  );
  assert.deepEqual(codes(issues), ["unknown_param"]);
  assert.equal(issues[0].param, "colour");
});
