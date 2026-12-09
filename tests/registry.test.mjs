import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  allowedExtensions,
  MAX_FILES,
  MAX_FILE_BYTES,
  validateMetadata,
  fileKey,
  formatBytes,
} from "../src/lib/files.mjs";
const registry = JSON.parse(
  await readFile(new URL("../src/data/capabilities.json", import.meta.url)),
);
test("exactly 41 unique capabilities: 25 free, 16 Pro", () => {
  assert.equal(registry.length, 41);
  assert.equal(new Set(registry.map((c) => c.id)).size, 41);
  assert.equal(registry.filter((c) => c.tier === "free").length, 25);
  assert.equal(registry.filter((c) => c.tier === "pro").length, 16);
});
test("every capability has English, Arabic, French names, prompts and descriptions", () => {
  for (const c of registry)
    for (const locale of ["en", "ar", "fr"])
      for (const key of ["name", "description", "prompt"])
        assert.ok(c[key][locale].trim(), `${c.id} ${key} ${locale}`);
});
test("OCR remains in the 20 free capabilities", () =>
  assert.equal(registry.find((c) => c.id === "ocr").tier, "free"));
test("metadata validation rejects dangerous extensions and empty files", () => {
  assert.equal(
    validateMetadata({ name: "payload.html", size: 100 }),
    "badFormat",
  );
  assert.equal(validateMetadata({ name: "zero.pdf", size: 0 }), "readError");
  assert.equal(allowedExtensions.has("svg"), false);
});
test("size and file count limits are explicit", () => {
  assert.equal(MAX_FILES, 10);
  assert.equal(MAX_FILE_BYTES, 20 * 1024 * 1024);
  assert.equal(
    validateMetadata({ name: "big.pdf", size: MAX_FILE_BYTES + 1 }),
    "tooLarge",
  );
  assert.equal(
    validateMetadata({ name: "ok.PDF", size: MAX_FILE_BYTES }),
    null,
  );
});
test("file duplicate key uses name, size, and lastModified", () => {
  const f = { name: "a.pdf", size: 123, lastModified: 42 };
  assert.equal(fileKey(f), fileKey({ ...f }));
  assert.notEqual(fileKey(f), fileKey({ ...f, name: "b.pdf" }));
});
test("readable file size formatting", () => {
  assert.equal(formatBytes(2048), "2 KB");
  assert.equal(formatBytes(1048576), "1.0 MB");
});

// Engine registry (src/core/engines/registry.ts) is imported directly, the same way
// tests/pdf-merge.test.mjs does.
const { registerEngine, unregisterEngine, resolveEngine, listEngines } =
  await import("../src/core/engines/registry.ts");
const capability = (overrides) => ({
  id: "merge",
  tier: "free",
  engine: "pdf-engine-test",
  op: "merge",
  output: "pdf",
  requiresAi: false,
  params: {},
  ...overrides,
});
const engine = (id, supported = () => true) => ({
  id,
  supports: supported,
  execute: async () => ({ ok: true, verified: true, outputs: [] }),
});

test("a registered engine is listed and resolved for a capability it supports", () => {
  registerEngine(engine("pdf-engine-test"));
  try {
    assert.ok(listEngines().includes("pdf-engine-test"));
    assert.equal(resolveEngine(capability())?.id, "pdf-engine-test");
  } finally {
    unregisterEngine("pdf-engine-test");
  }
});

test("registering the same id twice throws", () => {
  registerEngine(engine("pdf-engine-twice"));
  try {
    assert.throws(
      () => registerEngine(engine("pdf-engine-twice")),
      /already registered/,
    );
  } finally {
    unregisterEngine("pdf-engine-twice");
  }
});

test("a capability is not resolved by an engine that does not support it", () => {
  registerEngine(engine("pdf-engine-picky", () => false));
  try {
    assert.equal(
      resolveEngine(capability({ engine: "pdf-engine-picky" })),
      undefined,
    );
  } finally {
    unregisterEngine("pdf-engine-picky");
  }
});

test("a capability without an engine, or with an unknown one, resolves to nothing", () => {
  assert.equal(resolveEngine(capability({ engine: null })), undefined);
  assert.equal(
    resolveEngine(capability({ engine: "no-such-engine" })),
    undefined,
  );
});

test("unregistering removes the engine and resolving returns nothing afterwards", () => {
  registerEngine(engine("pdf-engine-gone"));
  unregisterEngine("pdf-engine-gone");
  assert.equal(listEngines().includes("pdf-engine-gone"), false);
  assert.equal(
    resolveEngine(capability({ engine: "pdf-engine-gone" })),
    undefined,
  );
});

test("unregistering an unknown id does not throw", () => {
  assert.doesNotThrow(() => unregisterEngine("never-registered"));
});
