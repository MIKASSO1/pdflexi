import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { PDFDocument, PDFName, StandardFonts } from "pdf-lib";
import registryJson from "../src/data/capabilities.json" with { type: "json" };
import { buildMenu } from "../src/core/capabilities/contract.mjs";
import {
  listEngines,
  registerEngine,
  resolveEngine,
} from "../src/core/engines/registry.ts";
import { pdfEngine } from "../src/core/engines/pdfEngine.ts";
import { protectPdf } from "../src/core/engines/pdfCrypto.ts";

const { menu } = buildMenu(registryJson);
if (!listEngines().includes(pdfEngine.id)) registerEngine(pdfEngine);

const runEngine = (capabilityId, params) =>
  pdfEngine.execute({
    capability: menu.get(capabilityId),
    order: { capabilityId, params, provenance: `direct ${capabilityId} test` },
  });

const extract = (file, params = {}) =>
  runEngine("extract-images", { files: [file], ...params });

// A real baseline JPEG, 6x4, written by libjpeg. The engine must hand these exact bytes
// back, so the fixture is the expected output as well as the input.
const JPEG = new Uint8Array(
  Buffer.from(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAEAAYDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwB/wZ/Z2+Ff9kn/AIkP/LMd19vaiiivIwmJrexj77+9n0/Amc5l/q/hv9on8P8APL/M/9k=",
    "base64",
  ),
);

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// Builds an image XObject holding exactly the bytes given, so the test knows both what
// goes into the PDF and what must come out of it.
const imageXObject = (
  doc,
  { bytes, filter, width, height, colorSpace = "DeviceRGB" },
) =>
  doc.context.register(
    doc.context.stream(bytes, {
      Type: "XObject",
      Subtype: "Image",
      Width: width,
      Height: height,
      ColorSpace: colorSpace,
      BitsPerComponent: 8,
      Filter: filter,
    }),
  );

const flateXObject = (
  doc,
  { samples, width, height, colorSpace = "DeviceRGB" },
) =>
  doc.context.register(
    doc.context.flateStream(samples, {
      Type: "XObject",
      Subtype: "Image",
      Width: width,
      Height: height,
      ColorSpace: colorSpace,
      BitsPerComponent: 8,
    }),
  );

const attach = (page, doc, refs) => {
  const resources = page.node.Resources();
  resources.set(
    PDFName.of("XObject"),
    doc.context.obj(
      Object.fromEntries(refs.map((ref, index) => [`Im${index + 1}`, ref])),
    ),
  );
};

const pixels = (width, height, channels) => {
  const samples = new Uint8Array(width * height * channels);
  for (let index = 0; index < samples.length; index += 1)
    samples[index] = (index * 37) % 256;
  return samples;
};

// The PDF this suite extracts from: page 1 holds a JPEG then a Flate bitmap, page 2 holds
// a Flate bitmap then the same JPEG again (a second page that reuses one picture).
const mixedPdf = async ({ pages = 2 } = {}) => {
  const doc = await PDFDocument.create();
  const jpeg = imageXObject(doc, {
    bytes: JPEG,
    filter: "DCTDecode",
    width: 6,
    height: 4,
  });
  const rgb = flateXObject(doc, {
    samples: pixels(2, 2, 3),
    width: 2,
    height: 2,
  });
  const gray = flateXObject(doc, {
    samples: pixels(3, 1, 1),
    width: 3,
    height: 1,
    colorSpace: "DeviceGray",
  });
  for (let page = 0; page < pages; page += 1) {
    const sheet = doc.addPage([240, 180]);
    attach(sheet, doc, page % 2 === 0 ? [jpeg, rgb] : [gray, jpeg]);
  }
  return { name: "mixed.pdf", bytes: new Uint8Array(await doc.save()) };
};

const textOnlyPdf = async () => {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc
    .addPage([320, 160])
    .drawText("no pictures here", { x: 24, y: 90, size: 14, font });
  return { name: "text.pdf", bytes: new Uint8Array(await doc.save()) };
};

test("extract-images is declared as one free local file in, files out", () => {
  const capability = menu.get("extract-images");
  assert.ok(capability, "extract-images is in the menu");
  assert.equal(resolveEngine(capability)?.id, "pdf");
  assert.equal(pdfEngine.supports(capability), true);
  assert.equal(capability.output, "files");
  assert.equal(
    capability.requiresAi,
    false,
    "reading stored bytes needs no model",
  );
  assert.deepEqual(
    { min: capability.params.files.min, max: capability.params.files.max },
    { min: 1, max: 1 },
    "one PDF per order",
  );
});

test("one embedded JPEG comes back as the same bytes, not a re-encoded picture", async () => {
  const file = await mixedPdf({ pages: 1 });
  const result = await extract(file);

  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.outputs.length, 2, "the page holds two images");
  const jpeg = result.outputs.find((output) => output.name.endsWith(".jpg"));
  assert.ok(jpeg, "the JPEG is named as a JPEG");
  assert.deepEqual(
    jpeg.bytes,
    JPEG,
    "every byte of the stored JPEG is handed back",
  );
  assert.equal(
    jpeg.name,
    "page-1-image-1.jpg",
    "page number, then position on the page",
  );

  const png = result.outputs.find((output) => output.name.endsWith(".png"));
  assert.ok(png);
  assert.deepEqual([...png.bytes.subarray(0, 8)], PNG_SIGNATURE);
});

test("several images from several pages keep page order, then position, every run", async () => {
  const file = await mixedPdf({ pages: 4 });
  const first = await extract(file);
  const second = await extract(file);

  assert.equal(first.ok, true, first.error?.message);
  assert.deepEqual(
    first.outputs.map((output) => output.name),
    [
      "page-1-image-1.jpg",
      "page-1-image-2.png",
      "page-2-image-1.png",
      "page-2-image-2.jpg",
      "page-3-image-1.jpg",
      "page-3-image-2.png",
      "page-4-image-1.png",
      "page-4-image-2.jpg",
    ],
  );
  assert.deepEqual(
    second.outputs.map((output) => output.name),
    first.outputs.map((output) => output.name),
    "the same PDF yields the same names",
  );
  assert.deepEqual(
    second.outputs.map((output) => [...output.bytes]),
    first.outputs.map((output) => [...output.bytes]),
    "and the same bytes",
  );
});

test("the source PDF is never written to, and outputs are copies of it", async () => {
  const file = await mixedPdf();
  const before = file.bytes.slice();
  const result = await extract(file);

  assert.equal(result.ok, true, result.error?.message);
  assert.deepEqual(
    file.bytes,
    before,
    "the caller's buffer is byte-for-byte unchanged",
  );
  result.outputs[0].bytes[0] ^= 0xff;
  assert.deepEqual(
    file.bytes,
    before,
    "editing an output does not reach the source",
  );
});

test("a Flate bitmap becomes a PNG holding the same samples, losslessly", async () => {
  const doc = await PDFDocument.create();
  const samples = Uint8Array.from([
    10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120,
  ]);
  const ref = flateXObject(doc, { samples, width: 2, height: 2 });
  attach(doc.addPage([120, 120]), doc, [ref]);
  const file = { name: "rgb.pdf", bytes: new Uint8Array(await doc.save()) };

  const result = await extract(file);
  assert.equal(result.ok, true, result.error?.message);
  assert.equal(result.outputs.length, 1);
  const [output] = result.outputs;
  assert.equal(output.name, "page-1-image-1.png");

  const view = new DataView(
    output.bytes.buffer,
    output.bytes.byteOffset,
    output.bytes.byteLength,
  );
  assert.equal(view.getUint32(16), 2, "width is kept");
  assert.equal(view.getUint32(20), 2, "height is kept");
  assert.equal(output.bytes[25], 2, "truecolour, no alpha added");

  const idatLength = view.getUint32(33);
  const idat = output.bytes.subarray(41, 41 + idatLength);
  const raw = new Uint8Array(zlib.inflateSync(Buffer.from(idat)));
  const stride = 6;
  const read = new Uint8Array(samples.length);
  for (let row = 0; row < 2; row += 1) {
    assert.equal(
      raw[row * (stride + 1)],
      0,
      "no PNG filter is applied to the samples",
    );
    read.set(
      raw.subarray(row * (stride + 1) + 1, (row + 1) * (stride + 1)),
      row * stride,
    );
  }
  assert.deepEqual(read, samples, "each pixel is the pixel stored in the PDF");
});

test("a chosen page extracts only its own images", async () => {
  const file = await mixedPdf({ pages: 3 });
  const result = await extract(file, { pages: [2] });

  assert.equal(result.ok, true, result.error?.message);
  assert.deepEqual(
    result.outputs.map((output) => output.name),
    ["page-2-image-1.png", "page-2-image-2.jpg"],
  );
});

test("a corrupt file is refused as unreadable, with no output", async () => {
  const file = {
    name: "broken.pdf",
    bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00, 0x01]),
  };
  const result = await extract(file);

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "unreadable_pdf");
  assert.ok(result.outputs.length === 0, "nothing was written");
});

test("a PDF with no embedded image is refused, not answered with an empty file", async () => {
  const result = await extract(await textOnlyPdf());

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "no_images");
  assert.match(result.error.message, /nothing to extract/);
  assert.equal(result.outputs.length, 0);
});

test("a password-protected PDF is refused and the message says to unlock it first", async () => {
  const file = await mixedPdf({ pages: 1 });
  const sealed = await protectPdf(file.bytes, {
    password: "open-sesame",
    ownerPassword: "open-sesame",
  });
  const result = await extract({ name: "locked.pdf", bytes: sealed.bytes });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "unreadable_pdf");
  assert.match(result.error.message, /unlock it first/);
  assert.equal(result.outputs.length, 0);
});

test("pages that do not exist are refused before any image is read", async () => {
  const file = await mixedPdf({ pages: 1 });
  const result = await extract(file, { pages: [7] });

  assert.equal(result.ok, false);
  assert.equal(result.error.code, "invalid_pages");
  assert.equal(result.outputs.length, 0);
});
