# The convert engine

The four document-format conversions the contract binds to engine `convert`.
All four are implemented: `pdf-to-word` and `pdf-to-excel` write OOXML from the
pdf.js text layer, `word-to-pdf` and `excel-to-pdf` read the narrow OOXML subset
described below and paginate it through `pdf-lib`.

- `src/core/engines/convertEngine.ts` — the dispatcher and the four operations:
  `supports` answers only the four ops, `execute` refuses anything else with
  `unsupported_op`.
- `src/core/engines/convertLib.ts` — the single library boundary, the same rule
  `pdfCrypto.ts` applies to `@cantoo/pdf-lib`: every archive read/write and
  format scan in `src/` imports from here and nowhere else.
- `src/core/engines/setup.ts` — registers the engine beside the PDF engine on
  first use (own dynamic-import chunk, so neither loads with the page).

A convert call goes the same path as a PDF call: picker or workspace →
`runCapability()` → `runTicket()` → `resolveEngine()` → `convertEngine.execute`.
The original file is only read: the engine returns new bytes and never writes
over its input, so a refusal costs the user nothing but the message.

## The operations

| Contract id    | Op           | Takes                   | Returns | Status      |
| -------------- | ------------ | ----------------------- | ------- | ----------- |
| `pdf-to-word`  | `pdfToWord`  | one file (`files` 1..1) | `files` | implemented |
| `word-to-pdf`  | `wordToPdf`  | one file (`files` 1..1) | `pdf`   | implemented |
| `pdf-to-excel` | `pdfToExcel` | one file (`files` 1..1) | `files` | implemented |
| `excel-to-pdf` | `excelToPdf` | one file (`files` 1..1) | `pdf`   | implemented |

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

## What each implemented op keeps, refuses and drops

`pdf-to-word` reads the pdf.js text layer page by page and writes a Word
document with one paragraph per block of text, in reading order, with page
breaks between pages.

- **Kept:** all text, its order, paragraph boundaries (a vertical gap or an
  indent starts a new paragraph), page breaks as page breaks, bold and italic
  where the PDF's own font name says so.
- **Refused, with a code and no file:** a page that carries an image
  (`images_present`, names the page), a page laid out in several columns
  (`layout_not_supported`), a PDF with no text layer at all (`no_text_layer`,
  points at OCR), a password-protected PDF (`password_protected`), and anything
  that is not a PDF or is corrupt (`unreadable_pdf`).
- **Not carried over, stated in the warning on every successful run:** the
  visual layout (line breaks inside a paragraph are reflowed), tables (their
  text comes through as text lines in one column), fonts and sizes, lists and
  numbering, links, colours and all page furniture.

`pdf-to-excel` reads the same text layer and rebuilds a table from where the text
sits: rows are lines, columns are the clustered left edges of the cells.

- **Kept:** the table's rows and columns, cell text, row order, page breaks as
  a blank row. A cell whose text is a plain decimal stays a number; anything
  else (leading zeros, currency, `1,200`) stays text, because guessing would
  change what the cell says.
- **Refused, with a code and no file:** a page with an image (`images_present`),
  text that falls between the reconstructed columns (`table_not_reconstructable`
  — the grid is irregular and guessing the borders would invent a table), a page
  with fewer than two columns or fewer than two rows (`no_table`), and the same
  PDF-level refusals as above.
- **Not carried over, stated in the warning:** merged cells, borders, styling,
  column widths, formulas, multiple sheets (everything lands on one sheet).

`word-to-pdf` reads `word/document.xml` from the .docx archive and lays the
paragraphs out on A4 through `pdf-lib`: one paragraph per block, wrapped to the
text column, page breaks where the document has them.

- **Kept:** all paragraph text in document order, paragraph boundaries, bold and
  italic runs (as Helvetica / Helvetica-Bold / Helvetica-Oblique), explicit page
  breaks (`w:br w:type="page"`) and `w:pageBreakBefore`.
- **Refused, with a code, the paragraph number and no file:** a paragraph with a
  picture (`images_present`), a table (`table_present`), an embedded object or
  `altChunk` (`unsupported_object`); a file that is not a .docx or has no
  `word/document.xml` (`invalid_docx`); a document with no readable text
  (`no_text_layer`); a corrupt archive (`invalid_archive`).
- **Not carried over, stated in the warning on every successful run:** page size
  and margins, fonts and sizes, colours, images, tables, lists and numbering,
  columns, headers and footers, links.

`excel-to-pdf` reads the workbook's single-sheet XML, places every cell by its own
reference, and lays each sheet out as text rows on A4 — the sheet name as a
heading, the first row in bold, numbers right-aligned in their column the way a
spreadsheet shows them.

- **Kept:** every cell's text and its row/column position (a gap in a row stays a
  gap), numbers as numbers and text as text (`007` is not turned into `7`), sheet
  order, one PDF page break every time the page fills.
- **Refused, with a code, the sheet name and no file:** merged cells
  (`merged_cells`), a drawing or picture (`images_present`), a formula
  (`formula_present`), a sheet with no readable cells (`no_text_layer`), a file
  that is not a .xlsx or has no readable sheet (`invalid_xlsx`), a corrupt archive
  (`invalid_archive`).
- **Not carried over, stated in the warning:** borders, fills, column widths,
  number formats, formulas, multiple sheets per page (each sheet starts a new
  page).

## Safety guards in the library boundary

Every one of these is enforced in `convertLib.ts`, before the data is trusted:

- **Input size:** 25 MB per file (`file_too_large`).
- **Archive shape:** at most 512 entries and 64 MB expanded, checked against
  each entry's declared uncompressed size _before_ it is inflated, so a zip bomb
  is refused (`archive_too_large`) instead of expanding in memory.
- **Archive paths:** absolute paths, drive letters, backslashes and any `..`
  segment are refused (`unsafe_archive_entry`).
- **PDF bytes:** must start with `%PDF-` within the first 1 KB and be at least
  8 bytes (`unreadable_pdf`), checked before pdf.js is loaded.
- **Office bytes:** the same archive guard runs on every .docx/.xlsx, so a file
  whose entries are unsafe or expand past the budget is refused before any part
  is parsed (`unsafe_archive_entry`, `archive_too_large`, `invalid_archive`).
- **Output:** the docx/xlsx is reopened and its mandatory parts are checked
  (`output_invalid`) before it is reported as written — a zip that saved but
  cannot be read back is a failure, not a file. A PDF output is reopened with
  pdf.js: the page count must match and the text layer must not be empty
  (`output_invalid`), otherwise no file is returned.

## How the output is verified

- Every conversion reopens its own output: `verifyDocx`/`verifyXlsx` for the
  OOXML side, `verifyPdfOutput` (pdf.js, page count plus a non-empty text layer)
  for the PDF side. A failed check is a failure with no file.
- `tests/convert-engine.test.mjs` builds real PDFs with pdf-lib and real (small)
  .docx/.xlsx archives with fflate, then asserts both directions: a clean PDF
  yields a docx whose paragraphs keep their order and an xlsx whose cells land in
  the right references (`A1` = `Region`, `B2` = `1200` stays numeric); a
  two-paragraph docx yields a PDF that reopens with both paragraphs in order; a
  sheet with `1200` and `007` yields a PDF that keeps both as written; a paragraph
  with a picture is refused with `images_present` and `paragraph 2`, merged cells
  with `merged_cells` and the sheet name; a docx without `word/document.xml` is
  `invalid_docx`; a non-archive is `invalid_archive`; a page with an image is
  refused with `images_present`; a corrupt PDF and a non-PDF are refused with
  `unreadable_pdf`; the archive guard refuses traversal, entry count and
  expansion. Every refusal asserts zero outputs.

## What convert will and will not preserve (the full promise)

- Refuses and reports, never silently drops: images, multi-column layouts and
  tables the grid cannot be rebuilt from on the way out of PDF; pictures, tables,
  embedded objects, merged cells and formulas on the way in. A conversion that
  would lose one of these fails with a code that names it (and the paragraph or
  sheet); what it does drop is named in the warning attached to every successful
  run.
- `word-to-pdf` and `excel-to-pdf` paginate through `pdf-lib`, so the output is a
  real PDF the same way the PDF engine's own outputs are — verified by reopening
  with pdf.js, not by trusting the write.
- `pdf-to-word` and `pdf-to-excel` build on the text layer; the known
  text-layer defects live in `docs/TECH_DEBT.md` and bound what they can claim.
- Local processing only: no AI model, no network call, same as the PDF engine.
  The file never leaves the device.
