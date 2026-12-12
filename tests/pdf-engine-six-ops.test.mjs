import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { PDFDocument as SecureDocument } from "@cantoo/pdf-lib";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import { buildMenu } from "../src/core/capabilities/contract.mjs";
import {
  listEngines,
  registerEngine,
  resolveEngine,
} from "../src/core/engines/registry.ts";
import { pdfEngine } from "../src/core/engines/pdfEngine.ts";

const { menu } = buildMenu(registryJson);
if (!listEngines().includes(pdfEngine.id)) registerEngine(pdfEngine);

// These ops read params.files, but their contract bindings do not declare it yet
// (recorded in docs/TECH_DEBT.md), so the engine is exercised directly.
const runEngine = (capabilityId, params) =>
  pdfEngine.execute({
    capability: menu.get(capabilityId),
    order: { capabilityId, params, provenance: `direct ${capabilityId} test` },
  });

const makePdf = async (sizes) => {
  const doc = await PDFDocument.create();
  for (const [width, height] of sizes) doc.addPage([width, height]);
  return new Uint8Array(await doc.save());
};

const threePages = () =>
  makePdf([
    [100, 100],
    [200, 200],
    [300, 300],
  ]);

const sizesOf = async (bytes) => {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => page.getWidth());
};

const PROTECTED = "correct horse battery staple";

test("the six pdf ops resolve to the pdf engine", () => {
  for (const id of [
    "compress",
    "delete-pages",
    "reorder",
    "sign",
    "protect",
    "unlock",
  ]) {
    const capability = menu.get(id);
    assert.ok(capability, `${id} is in the menu`);
    assert.equal(resolveEngine(capability)?.id, "pdf", `${id} resolves`);
    assert.equal(pdfEngine.supports(capability), true, `${id} is supported`);
  }
});

test("delete-pages removes only the selected page and keeps the order", async () => {
  const result = await runEngine("delete-pages", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    pages: [2],
  });

  assert.equal(result.ok, true);
  assert.equal(result.verified, true);
  assert.deepEqual(await sizesOf(result.outputs[0]), [100, 300]);
});

test("delete-pages refuses a selection that would leave no page", async () => {
  const result = await runEngine("delete-pages", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    pages: [1, 2, 3],
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "empty_document");
});

test("reorder rewrites the pages in the requested order", async () => {
  const result = await runEngine("reorder", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    order: [3, 1, 2],
  });

  assert.equal(result.ok, true);
  assert.equal(result.verified, true);
  assert.deepEqual(await sizesOf(result.outputs[0]), [300, 100, 200]);
});

test("reorder refuses a list that repeats or drops a page", async () => {
  const result = await runEngine("reorder", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    order: [1, 1, 2],
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "invalid_order");
});

test("sign draws the signature and keeps every page", async () => {
  const before = await threePages();
  const result = await runEngine("sign", {
    files: [{ name: "a.pdf", bytes: before }],
    signature: "Kamal H.",
    page: 1,
  });

  assert.equal(result.ok, true);
  assert.equal(result.verified, true);
  assert.deepEqual(await sizesOf(result.outputs[0]), [100, 200, 300]);
  assert.ok(
    result.outputs[0].length > before.length,
    "the signature added bytes to the file",
  );
});

test("sign refuses an empty signature", async () => {
  const result = await runEngine("sign", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    signature: "   ",
  });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "invalid_text");
});

test("compress rewrites the file and keeps every page", async () => {
  const result = await runEngine("compress", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    level: "high",
  });

  assert.equal(result.ok, true);
  assert.equal(result.verified, true);
  assert.equal((await sizesOf(result.outputs[0])).length, 3);
  assert.ok(
    result.warnings.length >= 1,
    "the run says it rewrites the structure only",
  );
});

test("protect locks the file: it opens with the password and refuses without it", async () => {
  const result = await runEngine("protect", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    password: PROTECTED,
  });

  assert.equal(result.ok, true);
  assert.equal(result.verified, true);

  const opened = await SecureDocument.load(result.outputs[0], {
    password: PROTECTED,
  });
  assert.equal(opened.getPageCount(), 3);
  assert.equal(
    opened.isEncrypted,
    false,
    "opening with the password decrypts the content",
  );

  await assert.rejects(
    () => SecureDocument.load(result.outputs[0]),
    /encrypted/i,
    "the file cannot be opened without the password",
  );
  await assert.rejects(
    () =>
      SecureDocument.load(result.outputs[0], { password: "not-the-password" }),
    /password/i,
    "a different password does not open the file",
  );
});

test("protect refuses an empty password and an already protected file", async () => {
  const empty = await runEngine("protect", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    password: "",
  });
  assert.equal(empty.ok, false);
  assert.equal(empty.error.code, "invalid_password");

  const protectedOnce = await runEngine("protect", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    password: PROTECTED,
  });
  const again = await runEngine("protect", {
    files: [{ name: "a.pdf", bytes: protectedOnce.outputs[0] }],
    password: PROTECTED,
  });
  assert.equal(again.ok, false);
  assert.equal(again.error.code, "already_encrypted");
});

test("unlock removes the password and keeps every page", async () => {
  const locked = await runEngine("protect", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    password: PROTECTED,
  });
  assert.equal(locked.ok, true);

  const result = await runEngine("unlock", {
    files: [{ name: "a.pdf", bytes: locked.outputs[0] }],
    password: PROTECTED,
  });

  assert.equal(result.ok, true);
  assert.equal(result.verified, true);
  const plain = await PDFDocument.load(result.outputs[0]);
  assert.equal(plain.getPageCount(), 3);
  assert.deepEqual(await sizesOf(result.outputs[0]), [100, 200, 300]);
});

test("unlock refuses a wrong password and a file that is not protected", async () => {
  const locked = await runEngine("protect", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    password: PROTECTED,
  });
  const wrong = await runEngine("unlock", {
    files: [{ name: "a.pdf", bytes: locked.outputs[0] }],
    password: "the-wrong-one",
  });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.error.code, "wrong_password");

  const plain = await runEngine("unlock", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    password: PROTECTED,
  });
  assert.equal(plain.ok, false);
  assert.equal(plain.error.code, "not_encrypted");
});
