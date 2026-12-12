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

// Name objects must come from the package whose context they are used with.
const { PDFName: CantooPdfName } = await import("@cantoo/pdf-lib");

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

// compress: a real product streams images and content as FlateDecode, so build one
// that way (context.stream, not flateStream — the latter would compress twice).
test("compress shrinks a file with embedded FlateDecode streams", async () => {
  const { PDFName, PDFRawStream } = await import("pdf-lib");
  const { default: pako } = await import("pako");
  const doc = await PDFDocument.create();
  const page = doc.addPage([300, 300]);
  // 256x256 DeviceGray image, built the way producers ship it: an image under
  // Resources/XObject whose FlateDecode stream was compressed cheaply (level 1).
  const width = 256;
  const height = 256;
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      pixels[y * width + x] = (((x >> 3) + (y >> 3)) % 16) * 16;
    }
  }
  const streamRef = doc.context.stream(pako.deflate(pixels, { level: 1 }), {
    Filter: "FlateDecode",
    Type: "XObject",
    Subtype: "Image",
    Width: width,
    Height: height,
    BitsPerComponent: 8,
    ColorSpace: "DeviceGray",
  });
  page.node
    .Resources()
    .set(PDFName.of("XObject"), doc.context.obj({ Im0: streamRef }));
  const fat = new Uint8Array(await doc.save());
  const docAgain = await PDFDocument.load(fat);
  assert.ok(docAgain.context.lookup(streamRef, PDFRawStream));

  const result = await runEngine("compress", {
    files: [{ name: "a.pdf", bytes: fat }],
  });

  assert.equal(result.ok, true);
  assert.equal(result.verified, true);
  assert.ok(
    result.outputs[0].length < fat.length,
    `expected ${result.outputs[0].length} < ${fat.length}`,
  );
  const round = await PDFDocument.load(result.outputs[0]);
  assert.equal(round.getPageCount(), 1);
});

// unlock: outlines (bookmarks) point at pages by ref, so a shallow copy loses
// their titles; the deep copy must carry them over.
test("unlock carries the outlines tree into the unlocked file", async () => {
  const source = await SecureDocument.load(await threePages());
  const outlines = source.context.obj({ Type: "Outlines" });
  const first = source.context.obj({ Title: "Chapter 1" });
  outlines.set(CantooPdfName.of("First"), source.context.register(first));
  first.set(CantooPdfName.of("Parent"), source.context.register(outlines));
  source.catalog.set(
    CantooPdfName.of("Outlines"),
    source.context.register(outlines),
  );
  const locked = await runEngine("protect", {
    files: [{ name: "a.pdf", bytes: new Uint8Array(await source.save()) }],
    password: PROTECTED,
  });
  assert.equal(locked.ok, true);

  const result = await runEngine("unlock", {
    files: [{ name: "a.pdf", bytes: locked.outputs[0] }],
    password: PROTECTED,
  });
  assert.equal(result.ok, true);
  assert.equal(
    result.warnings.some((w) => w.includes("Outlines")),
    true,
  );

  const plain = await PDFDocument.load(result.outputs[0]);
  const { PDFName: LibName } = await import("pdf-lib");
  const tree = plain.catalog.lookup(LibName.of("Outlines"));
  assert.ok(tree, "outlines tree present after unlock");
  const firstEntry = plain.context.lookup(tree.get(LibName.of("First")));
  assert.equal(String(firstEntry.get(LibName.of("Title"))), "/Chapter#201");
  assert.ok(
    plain.context.lookup(firstEntry.get(LibName.of("Parent"))),
    "parent link survives",
  );
});

// protect: an owner password may differ from the opening password.
test("protect keeps the owner password apart from the opening one", async () => {
  const result = await runEngine("protect", {
    files: [{ name: "a.pdf", bytes: await threePages() }],
    password: PROTECTED,
    ownerPassword: "owner-only-secret",
  });
  assert.equal(result.ok, true);
  assert.equal(
    result.warnings.some((w) => w.includes("separate owner password")),
    true,
  );

  const reopened = await SecureDocument.load(result.outputs[0], {
    password: PROTECTED,
  });
  assert.equal(reopened.getPageCount(), 3);
  const owner = await SecureDocument.load(result.outputs[0], {
    password: "owner-only-secret",
  });
  assert.equal(owner.getPageCount(), 3);
});
