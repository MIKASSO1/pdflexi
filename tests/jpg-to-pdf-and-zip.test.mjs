import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { unzipSync, zlibSync } from "fflate";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import {
  CONTRACT_VERSION,
  buildMenu,
  runTicket,
  validateOrder,
} from "../src/core/capabilities/contract.mjs";
import {
  listEngines,
  registerEngine,
  resolveEngine,
} from "../src/core/engines/registry.ts";
import { pdfEngine } from "../src/core/engines/pdfEngine.ts";
import { zipOutputs } from "../src/core/engines/zipOutputs.ts";

const { menu } = buildMenu(registryJson);

if (!listEngines().includes(pdfEngine.id)) registerEngine(pdfEngine);

const read = (...parts) =>
  readFileSync(new URL(`../${parts.join("/")}`, import.meta.url), "utf8");

// A real 1x1 JPEG, kept as bytes so the test never needs an image encoder.
const jpeg = new Uint8Array(
  Buffer.from(
    "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0a" +
      "HBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAA" +
      "AAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==",
    "base64",
  ),
);

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

const crc32 = (bytes) => {
  let c = 0xffffffff;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const pngChunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typed = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed));
  return Buffer.concat([length, typed, crc]);
};

// A real, valid PNG of any size, drawn as one flat colour.
const png = (width, height) => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const rowBytes = 1 + width * 3;
  const raw = Buffer.alloc(height * rowBytes);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width * 3; x += 1) raw[y * rowBytes + 1 + x] = 0x40;
  }
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngChunk("IHDR", header),
      pngChunk("IDAT", Buffer.from(zlibSync(new Uint8Array(raw)))),
      pngChunk("IEND", Buffer.alloc(0)),
    ]),
  );
};

const capability = (id) => {
  const found = menu.get(id);
  assert.ok(found, `${id} exists in the menu`);
  return found;
};

const imagesOrder = (files) => ({
  capabilityId: "jpg-to-pdf",
  params: {
    files: files.map((bytes, index) => ({ name: `image-${index + 1}`, bytes })),
  },
  provenance: "JPG to PDF from the tools list",
});

const pageSizes = async (bytes) => {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => [page.getWidth(), page.getHeight()]);
};

const makePdf = async (sizes) => {
  const doc = await PDFDocument.create();
  for (const [width, height] of sizes) doc.addPage([width, height]);
  return new Uint8Array(await doc.save());
};

test("jpg-to-pdf is bound to the pdf engine and its op", () => {
  const entry = capability("jpg-to-pdf");
  assert.equal(entry.engine, "pdf");
  assert.equal(entry.op, "imagesToPdf");
  assert.equal(entry.output, "pdf");
  assert.equal(entry.requiresAi, false);
  assert.equal(resolveEngine(entry)?.id, "pdf");
  assert.equal(pdfEngine.supports(entry), true);
});

test("jpg-to-pdf left the convert engine, which still serves the office tools", () => {
  const onConvert = [...menu.values()].filter(
    (entry) => entry.engine === "convert",
  );
  assert.deepEqual(onConvert.map((entry) => entry.id).sort(), [
    "excel-to-pdf",
    "pdf-to-excel",
    "pdf-to-word",
    "word-to-pdf",
  ]);
  assert.equal(capability("jpg-to-pdf").engine, "pdf");
});

test("jpg-to-pdf order keeps the required files rule", () => {
  assert.deepEqual(validateOrder(imagesOrder([jpeg]), menu), []);
  assert.deepEqual(validateOrder(imagesOrder([jpeg, png(4, 3)]), menu), []);
  const missing = validateOrder(
    { capabilityId: "jpg-to-pdf", params: {}, provenance: "x" },
    menu,
  );
  const missingFiles = missing.find((issue) => issue.param === "files");
  assert.ok(missingFiles, "a jpg-to-pdf order without files is refused");
  assert.equal(missingFiles.code, "missing_param");
  assert.notDeepEqual(validateOrder(imagesOrder([]), menu), []);
});

test("one JPEG becomes one page the size of the image", async () => {
  const result = await pdfEngine.execute({
    capability: capability("jpg-to-pdf"),
    order: imagesOrder([jpeg]),
  });
  assert.equal(result.ok, true);
  assert.equal(result.verified, true);
  assert.equal(result.outputs.length, 1);
  assert.deepEqual(await pageSizes(result.outputs[0]), [[1, 1]]);
});

test("JPEG and PNG keep the order they were given in", async () => {
  const result = await pdfEngine.execute({
    capability: capability("jpg-to-pdf"),
    order: imagesOrder([jpeg, png(6, 4)]),
  });
  assert.equal(result.ok, true);
  assert.deepEqual(await pageSizes(result.outputs[0]), [
    [1, 1],
    [6, 4],
  ]);

  const reversed = await pdfEngine.execute({
    capability: capability("jpg-to-pdf"),
    order: imagesOrder([png(6, 4), jpeg]),
  });
  assert.deepEqual(await pageSizes(reversed.outputs[0]), [
    [6, 4],
    [1, 1],
  ]);
});

test("an image PDF runs through a ticket end to end", async () => {
  const outcome = await runTicket(
    {
      schemaVersion: CONTRACT_VERSION,
      goal: "JPG to PDF from the tools list",
      steps: [
        {
          id: "images",
          capabilityId: "jpg-to-pdf",
          params: imagesOrder([png(5, 7), jpeg]).params,
          provenance: "JPG to PDF from the tools list",
        },
      ],
    },
    { menu, resolveEngine },
  );
  assert.equal(outcome.status, "ok");
  assert.equal(outcome.ok, true);
  assert.deepEqual(await pageSizes(outcome.results[0].result.outputs[0]), [
    [5, 7],
    [1, 1],
  ]);
});

test("a file that is not a JPEG or PNG is refused, not embedded", async () => {
  const result = await pdfEngine.execute({
    capability: capability("jpg-to-pdf"),
    order: imagesOrder([
      new Uint8Array(Buffer.from("just some text, not an image")),
    ]),
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "unsupported_image");
  assert.deepEqual(result.outputs, []);

  const pdfBytes = await makePdf([[10, 10]]);
  const asPdf = await pdfEngine.execute({
    capability: capability("jpg-to-pdf"),
    order: imagesOrder([pdfBytes]),
  });
  assert.equal(asPdf.ok, false);
  assert.equal(asPdf.error.code, "unsupported_image");
  assert.match(asPdf.error.message, /image 1/);
});

test("a whole-document split zips to one archive of readable PDFs", async () => {
  const split = await pdfEngine.execute({
    capability: capability("split"),
    order: {
      capabilityId: "split",
      params: {
        files: [
          {
            name: "report",
            bytes: await makePdf([
              [10, 10],
              [20, 20],
              [30, 30],
            ]),
          },
        ],
        mode: "each",
      },
      provenance: "Split PDF from the tools list",
    },
  });
  assert.equal(split.ok, true);
  assert.equal(split.outputs.length, 3);

  const archive = await zipOutputs(
    split.outputs.map((bytes, index) => ({
      name: `page-${index + 1}.pdf`,
      bytes,
    })),
  );
  assert.equal(archive.type, "application/zip");
  const entries = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  assert.deepEqual(Object.keys(entries).sort(), [
    "page-1.pdf",
    "page-2.pdf",
    "page-3.pdf",
  ]);
  for (const [index, name] of [
    "page-1.pdf",
    "page-2.pdf",
    "page-3.pdf",
  ].entries()) {
    assert.deepEqual(
      await pageSizes(entries[name]),
      [[(index + 1) * 10, (index + 1) * 10]],
      `${name} is the matching page`,
    );
  }
});

test("repeated names inside one archive get a numeric suffix", async () => {
  const first = new Uint8Array([1, 2, 3]);
  const second = new Uint8Array([4, 5]);
  const third = new Uint8Array([6]);
  const archive = await zipOutputs([
    { name: "page-1.pdf", bytes: first },
    { name: "page-1.pdf", bytes: second },
    { name: "page-1.pdf", bytes: third },
    { name: "notes", bytes: second },
    { name: "notes", bytes: third },
  ]);
  const entries = unzipSync(new Uint8Array(await archive.arrayBuffer()));
  assert.deepEqual(Object.keys(entries).sort(), [
    "notes",
    "notes-2",
    "page-1-2.pdf",
    "page-1-3.pdf",
    "page-1.pdf",
  ]);
  assert.deepEqual([...entries["page-1.pdf"]], [1, 2, 3]);
  assert.deepEqual([...entries["page-1-2.pdf"]], [4, 5]);
  assert.deepEqual([...entries["page-1-3.pdf"]], [6]);
  assert.deepEqual([...entries["notes-2"]], [6]);
});

test("fflate is a runtime dependency and is never imported at the top of a module", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.ok(pkg.dependencies.fflate, "fflate is in dependencies");
  assert.equal(
    pkg.devDependencies?.fflate,
    undefined,
    "fflate is not a dev dependency",
  );

  const sources = [
    "src/core/engines/zipOutputs.ts",
    "src/features/home/mergeTool.ts",
  ];
  for (const path of sources) {
    const source = read(path);
    assert.doesNotMatch(
      source,
      /^\s*import[^;]*from\s+["']fflate["']/m,
      `${path} has no top-level fflate import`,
    );
  }
  const zipper = read("src/core/engines/zipOutputs.ts");
  assert.match(
    zipper,
    /await import\(["']fflate["']\)/,
    "zipOutputs imports fflate dynamically",
  );
  assert.match(
    zipper,
    /zipSync\([^)]*\{\s*level:\s*0\s*\}/,
    "zipSync stores entries without recompressing",
  );
});

test("the tools list runs JPG to PDF and zips a multi-file split", () => {
  const source = read("src/features/home/mergeTool.ts");
  assert.match(source, /"jpg-to-pdf"/, "jpg-to-pdf is a runnable tool");
  assert.match(source, /runImagesToPdf/, "the image picker has its own path");
  assert.match(
    source,
    /image\/jpeg,image\/png/,
    "the picker offers JPEG and PNG only",
  );
  assert.match(
    source,
    /zipOutputs/,
    "a multi-file result goes into one archive",
  );
  assert.match(
    source,
    /outcome\.outputs\.length > 1/,
    "only several outputs are zipped",
  );
});
