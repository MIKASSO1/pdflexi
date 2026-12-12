# The convert engine

The four document-format conversions the contract binds to engine `convert`.
Step 1 registers the engine and tells the truth: the ops exist in the contract,
the engine answers them with `not_implemented` until Step 2 lands.

- `src/core/engines/convertEngine.ts` — the dispatcher: `supports` answers only
  the four ops, `execute` refuses with its own code for now.
- `src/core/engines/convertLib.ts` — the single library boundary, the same rule
  `pdfCrypto.ts` applies to `@cantoo/pdf-lib`: every archive read/write and
  format scan in `src/` imports from here and nowhere else.
- `src/core/engines/setup.ts` — registers the engine beside the PDF engine on
  first use (own dynamic-import chunk, so neither loads with the page).

A convert call goes the same path as a PDF call: picker or workspace →
`runCapability()` → `runTicket()` → `resolveEngine()` → `convertEngine.execute`.
Before Step 1 a convert order died as status `unavailable` (no engine registered);
now it fails with a code that says the op is registered but not implemented.

## The operations

| Contract id    | Op           | Takes                   | Returns | Status          |
| -------------- | ------------ | ----------------------- | ------- | --------------- |
| `pdf-to-word`  | `pdfToWord`  | one file (`files` 1..1) | `files` | not implemented |
| `word-to-pdf`  | `wordToPdf`  | one file (`files` 1..1) | `pdf`   | not implemented |
| `pdf-to-excel` | `pdfToExcel` | one file (`files` 1..1) | `files` | not implemented |
| `excel-to-pdf` | `excelToPdf` | one file (`files` 1..1) | `pdf`   | not implemented |

The `files` rules went in with Step 1: before them the contract accepted a
convert order with no document at all and refused one that carried a file with
`unknown_param`.

## The library decision (and what was rejected)

No new dependency. The reader/writer is narrow OOXML over the two packages
already installed, both imported only through `convertLib.ts`:

- `fflate` 0.8.4 — unzip and zip. MIT, zero dependencies, the one advisory
  against it (GHSA-px8p-9vwx-vf98, infinite loop on malformed ZIP64) is fixed
  in 0.8.3, and the installed version is above it.
- `pdf-lib` 1.17.1 — the PDF side of both PDF→… and …→PDF, already the PDF
  engine's own library.

Rejected, with the numbers that decided it:

- `xlsx` (SheetJS): the newest version on npm is 0.18.5, published 2022-03-24.
  Two high advisories affect it — GHSA-4r6h-8v6p-xvw6 (fixed 0.19.3) and
  GHSA-5pgg-2g8v-p4x9 (fixed 0.20.2) — and neither fixed version is published
  on npm, so no upgrade clears them.
- `mammoth` 1.13.1: reads .docx only, writes nothing; Word→PDF would still need
  our own pagination on top.
- `docx` 9.16.2: writes .docx only, reads nothing.
- `exceljs` 4.4.0: Excel only, last published 2024-12-20, and drags in ten
  dependencies (`archiver`, `unzipper`, `tmp`…) this engine would never call.

## What convert will and will not preserve (the Step 2 promise)

- Refuses and reports, never silently drops: images, styles, complex or merged
  tables, fonts outside the standard set. A conversion that would lose one of
  these fails with a code that names it, or returns with a warning that does.
- `word-to-pdf` and `excel-to-pdf` paginate through `pdf-lib`, so the output is
  a real PDF the same way the PDF engine's own outputs are — verified by
  reopening, not by trusting the write.
- `pdf-to-word` and `pdf-to-excel` build on the text layer; the known
  text-layer defects live in `docs/TECH_DEBT.md` and bound what they can claim.
- Local processing only: no AI model, no network call, same as the PDF engine.
