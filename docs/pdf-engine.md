# The PDF engine

Everything a Lexi user can do to a PDF runs here. The engine is a single
dispatcher: the contract (`src/core/capabilities/contract.mjs`) says what a
capability takes and returns, and the engine performs one of nineteen operations.

- `src/core/engines/pdfEngine.ts` — the nineteen ops: pdf-lib for writing, pdf.js for the
  read-backs, for `pdf-to-json` and for the first text line `auto-rename` reads.
- `src/core/engines/pdfCrypto.ts` — protect and unlock, plus the encryption-capable
  fork they need. Every `@cantoo/pdf-lib` import in `src/` lives in this one file.
- `src/core/engines/pdfPageRenderer.ts` — pdf.js rendering for PDF to images.
- `src/core/engines/zipOutputs.ts` — the ZIP a split or an image pass comes back in.
- `src/core/engines/setup.ts` — loads the engine on first use and runs a ticket.

A call goes: picker or workspace → `runCapability()` → `runTicket()` → `resolveEngine()`
→ `pdfEngine.execute(order, capability)`. The engine never trusts its own output: each
operation opens what it produced and returns `verified: true` only after the check passes.
A check that fails returns `ok: false` with a code, never a half-written file.

## The operations

| Contract id            | Op                   | Takes                            | Refuses                                                                            |
| ---------------------- | -------------------- | -------------------------------- | ---------------------------------------------------------------------------------- |
| `merge`                | `merge`              | 2+ PDFs                          | fewer than two                                                                     |
| `split`                | `split`              | one PDF, pages or `each`         | a range outside the document                                                       |
| `rotate`               | `rotate`             | one PDF, pages, 90/180/270       | any other angle                                                                    |
| `watermark`            | `watermark`          | one PDF, text (100 chars)        | empty or over-long text                                                            |
| `page-numbers`         | `pageNumbers`        | one PDF                          | a zero-page document                                                               |
| `repair`               | `repair`             | one PDF                          | a file pdf-lib cannot parse                                                        |
| `jpg-to-pdf`           | `imagesToPdf`        | images in reading order          | bytes that are not PNG or JPEG                                                     |
| `pdf-to-jpg`           | `pdfToImages`        | one PDF                          | a page pdf.js cannot render                                                        |
| `delete-pages`         | `deletePages`        | one PDF, pages                   | deleting every page                                                                |
| `reorder`              | `reorder`            | one PDF, full 1..n order         | a partial or duplicated order                                                      |
| `sign`                 | `sign`               | one PDF, signature text          | empty text, a page out of range                                                    |
| `compress`             | `compress`           | one PDF, level low/medium/high   | a zero-page document                                                               |
| `protect`              | `protect`            | one PDF, password                | an already-encrypted file, a password outside 1..128 characters                    |
| `unlock`               | `unlock`             | one PDF, its password            | an unencrypted file, the wrong password                                            |
| `edit-text`            | `editText`           | one PDF, find and replace text   | an empty replacement, text it cannot find, an encoding that cannot hold it         |
| `pdf-to-json`          | `pdfToJson`          | one PDF, pages or none           | a file that is not a PDF, a page set with no text layer                            |
| `auto-rename`          | `autoRename`         | one PDF                          | a file that is not a PDF, a document with no title, text or usable name            |
| `extract-images`       | `extractImages`      | one PDF, pages or none           | a file that is not a PDF, a page set with no image                                 |
| `extract-tables-basic` | `extractTablesBasic` | one PDF, pages or none           | a file that is not a PDF, a page set with no table structure                       |
| `batch-stamp`          | `batchStamp`         | 1..10 PDFs, text and full style  | a file that is not a PDF, a style value the page cannot hold                       |
| `redact-basic`         | `redactBasic`        | one PDF, 1..100 rectangles       | a rotated page, a font or form it cannot rewrite, a rectangle that removes nothing |
| `ocr`                  | `extractText`        | one PDF, pages or none, language | a file that is not a PDF, a protected file, an empty page, a changed source        |

The operations that act on one existing document — `split`, `compress`, `delete-pages`,
`rotate`, `reorder`, `watermark`, `page-numbers`, `protect`, `unlock`, `sign`, `repair`,
`edit-text`, `pdf-to-json`, `auto-rename`, `extract-images`, `extract-tables-basic` and
`redact-basic` — declare `files` (1..1, required) in the contract, so a validated order
carries the document it acts on. `ocr` declares the same input in its own engine.

## Compress

Rewrites every embedded `FlateDecode` stream at zlib level 6 (`low`) or 9 (`medium`,
`high`) and unregisters the old stream so both copies are not kept. `high` also clears
title, author, subject and keywords and sets producer and creator to `PDFlexi`.

It does not touch `DCTDecode` (JPEG) bytes, does not downscale images, and cannot help a
file whose streams are already packed at 9 — the warning reports how many streams were
recompressed so a no-op is visible. Verified by re-opening the output and comparing page
counts; the size saving is reported, not asserted.

## Sign

Draws the signature text and the signing date on the chosen page (`page`, default last)
at `x`/`y` as fractions of the page box (default 0.55 / 0.12, near the foot of the page),
in Helvetica Oblique. Verified by re-opening the output, checking the page count, and
requiring the file to be larger than the input — a signature that drew nothing is refused
as `unsigned_output`.

This is a visible signature, not a cryptographic one: it proves nothing about who signed
and any editor can remove it. A certificate signature is a separate capability.

## Protect

Encrypts with AES-256 through `@cantoo/pdf-lib`. The order carries `password`; an optional
`ownerPassword` controls permissions and defaults to `password`, and the run warns when the
two are the same. The output is opened with the password before it is handed over, and it
must refuse a password it was not saved with; either failure is `encryption_failed`.

There are no fine-grained permissions (no print/copy toggles) and the password is not
stored anywhere. AES-256 needs a recent viewer, so the run always warns to keep an
unprotected copy of a file that may need editing.

## Unlock

Removes a password the user already knows. It does not guess one: a wrong password is
`wrong_password` after a single attempt.

The decrypted pages are copied into a fresh document instead of re-saving the decrypted
context, because saving that context keeps the source `/Encrypt` dictionary and the file
stays locked. A page copy takes the pages only, so the four document-level trees are
carried across explicitly, one function each, and each checks that what it expected to
arrive did:

| Function         | Tree             | Checked                                 |
| ---------------- | ---------------- | --------------------------------------- |
| `copyOutlines`   | `Outlines`       | first and last outline links present    |
| `copyNames`      | `Names`          | every name tree present                 |
| `copyAcroForm`   | `AcroForm`       | field count matches the source          |
| `copyStructTree` | `StructTreeRoot` | structure kids count matches the source |

A tree that loses entries raises `tree_copy_failed` rather than shipping a file that looks
complete. Trees the source did not have are reported as left behind, not as copied.

Still lost: page annotations, which the page copy drops. Recorded in `docs/TECH_DEBT.md`.

## Edit text

`edit-text` replaces exact text: `find` (1..200 chars) with `replace` (1..200 chars),
optionally limited to `pages`. An empty `replace` is refused as `invalid_param`: removing
text is an explicit operation of its own, never the by-product of an empty field. It is free
and local, `requiresAi: false` — a plain string substitution needs no model. The deciding
document is `docs/edit-text-decision.md`; the AI twin, `edit-text-ai`, is designed there and
not built yet.

What it does: for each chosen page it decodes the content stream (Flate or uncompressed),
tokenizes it just far enough to find the strings that are operands of `Tj`, `TJ`, `'` and
`"`, decodes each as UTF-16BE when it carries that BOM and as Latin-1 otherwise, and
replaces the target inside those strings with the same string type it found (literal or
hex). Pages it changed are written back as one Flate stream; pages it did not change are
left exactly as they were. The input file is never modified; the output is a new PDF.

What it does not do: it does not re-flow, re-wrap or resize text, does not change fonts,
and does not guess — a phrase split across two text-showing operators, or one stored in an
encoding that cannot express the replacement, is refused (`text_not_found`,
`unsupported_encoding`) rather than half-edited. A content stream it cannot decode raises
`unsupported_content`. After saving, the new file is re-opened and its text layer read with
pdf.js: if the old text is still there or the replacement is not, the result is
`edit_failed` and no file is returned.

The read-back points pdf.js at the standard-font and cMap files that ship with the app
(`public/pdfjs/` in the browser, `node_modules/pdfjs-dist/` under Node) instead of letting
it fetch them on demand. That is not a performance detail: pdf.js maps a non-embedded
standard font differently while that data is missing, so the same file could read back as
edited on one run and unedited on the next.

## pdf-to-json

`pdf-to-json` exports the text layer of a PDF as one UTF-8 JSON file. It takes one file
(`files` 1..1, optional `pages`), is free and local, and has no model behind it:
`requiresAi: false`. It reads the file twice — pdf-lib for page boxes, rotation and
document metadata, pdf.js for the text itself — and never writes to the input.

What the JSON holds (`schema: "pdf-to-json/1"`):

- `source`: the file name it was given, its byte size, and the page count of the whole
  document (not just the exported pages).
- `metadata`: `title`, `author`, `subject`, `keywords`, `creator`, `producer`,
  `creationDate`, `modificationDate`, exactly as the file records them. A field the file
  does not carry is `null`; nothing is filled in.
- `pages`: one entry per exported page, in order, with `number`, `width`, `height`,
  `rotation` (degrees, normalised to 0–359), `items` and `text`. Each item is
  `{ text, x, y, width, height }`, in PDF points from the page's bottom-left corner,
  rounded to a thousandth, in the order pdf.js reads the page. `text` joins those items in
  that same order: a line break where pdf.js ends a line, one space between items on the
  same line.

Why the original never changes: the bytes are copied before pdf-lib or pdf.js sees them
(pdf.js is allowed to transfer a buffer it owns), and pdf-lib loads with
`updateMetadata: false` so it does not stamp the current clock over the file's own
modification date. The result is a new `.json` file; nothing is written back.

When it refuses, it writes nothing:

- a file that is not a PDF, or is truncated past reading, raises `unreadable_pdf`;
- a password-protected file raises `unreadable_pdf` with a message saying to unlock it first;
- a chosen page set that matches no page raises `invalid_pages`;
- selected pages with no text layer at all — a scan, an empty page — raise
  `unsupported_encoding` with a message saying this build does not OCR. An image-only page
  inside a document that has text elsewhere is not a refusal: it is listed with empty
  `items` and an empty `text`, and a warning names it.

What it does not do: no OCR, no table or form-field reconstruction, no reading order
beyond what pdf.js reports, no font names (pdf.js resolves those asynchronously, so a name
could differ between two runs over the same file). The output is checked before it is
handed back: the emitted bytes are parsed again and every page's number, item count and
text are compared with what was read — a mismatch is `json_invalid` and no file is
returned. Like the edit-text read-back, pdf.js is pointed at the local standard-font and
cMap files and the document is destroyed in `finally`, so two runs over the same file
produce identical bytes.

Form-field extraction is not in this version: it is a separate capability, deferred to
a later batch, and not part of PR #41.

## auto-rename

`auto-rename` suggests a file name for a PDF and hands the file back under it. It takes one
file (`files` 1..1), is free and local, and has no model behind it (`requiresAi: false`).

Where the name comes from, in this order — the first source that yields a name wins, and
the result says which one it was in `warnings`:

1. the document's title metadata (`setTitle` / the `Title` entry of the info dictionary);
2. otherwise the first line of the text layer with something in it, read with pdf.js from
   the pages in order, looking at the first 10 pages at most (a cover page can be a scan);
   the warning names the page the line came from;
3. otherwise the file name it arrived with, with the directory and the `.pdf` extension
   removed.

The name is cleaned before it is used: Unicode NFKC, every character a file name cannot
carry on the app's platforms (`< > : " / \ | ? *` and the control characters) replaced by a
space, runs of whitespace collapsed, a leading dot removed (it would hide the file) and a
trailing dot or space removed (Windows refuses those), then the stem clipped to 80
characters and `.pdf` appended. A clip is reported as a warning, never silent. The finished
name is checked again as a name — extension, length, illegal characters, and that a second
clean-up pass leaves it unchanged — so a bug in the clean-up cannot hand out a name a
filesystem would refuse.

Why the content never changes: nothing is written. The result's `bytes` are a copy of the
input bytes and `verified: true` is only returned after that copy has been compared with the
input byte for byte; the caller's own buffer is never opened for writing, and pdf.js is given
its own copy. The only thing the operation produces is the name.

What comes back: one output, `{ name, bytes }` — the derived name and the unchanged file —
because a rename has no document to rebuild. This is the one place the engine hands out a
named output instead of bare bytes; the runner keeps `Uint8Array` outputs only, and wiring
`auto-rename` to a screen is a separate batch, so this op is not on the runnable list yet.

When it refuses, it writes nothing:

- a file that is not a PDF, or is truncated past reading, raises `unreadable_pdf`;
- a password-protected file raises `unreadable_pdf` with a message saying to unlock it first;
- a document with no title, no text layer line in the pages it reads, and no usable file
  name raises `no_name_derivable` — there is nothing to derive a name from;
- a name that survives no clean-up (no letters or digits, or one that breaks an edge case
  above) raises `invalid_name`.

What it does not do: it does not rename the file in place (a browser cannot), does not
touch the bytes, does not read past page 10 looking for a line, does not translate the
title, and does not judge whether the name is a good one — `Untitled` stays `Untitled`.

## extract-images

`extract-images` pulls the pictures embedded in a PDF out as files. One file in
(`files` 1..1), free, local, no model (`requiresAi: false`); `pages` selects a list or a
`{from, to}` range, and leaving it out takes every page.

What comes out is the image as the PDF stores it, not a picture of the page and not a
re-encoded copy:

- a `DCTDecode` stream is a complete JPEG file, so its bytes are written to `.jpg`
  unchanged — same quality, same size, no second compression;
- a `JPXDecode` stream is a complete JPEG 2000 file, written to `.jp2` unchanged;
- a `FlateDecode` or `LZWDecode` bitmap is raw pixel samples rather than a file, so those
  samples are wrapped in a PNG container (8-bit, grayscale or truecolour, no alpha and no
  colour profile): the pixels are the stored pixels, byte for byte, and the container is
  read back to prove it before the file is handed over. Nothing is resampled, no colour
  conversion is applied, and the picture is never rendered.

Names are deterministic: `page-<page>-image-<position>.<ext>`, where `<page>` is the page
number in the document and `<position>` counts the images on that page in the order the
page's XObject dictionary lists them (form XObjects are walked into, so a picture drawn
through a form still counts once). Numbers are zero-padded to the width of the largest
number in the run, so sorting the names as text gives the reading order. The output list is
in that same order: page by page, then position. The same PDF always yields the same names
and the same bytes.

Why the original never changes: the engine reads the streams of a copy and every output is
a fresh buffer. The snapshot of the input is compared with the caller's bytes after the
run; a difference is `input_mutated` and nothing is written.

What it does not do: it does not render pages (`pdf-to-jpg` does that), does not convert
JPEG to PNG or the reverse, does not extract inline images written into a content stream
(`BI … ID … EI`) — only image XObjects and the images inside form XObjects are read — does
not apply a soft mask (`SMask` is a separate image; the run warns when one is present), and
does not write CMYK, Indexed or 1/2/4/16-bit bitmaps without converting them.

When it refuses, it writes nothing:

- a file that is not a PDF, or is truncated past reading, raises `unreadable_pdf`;
- a password-protected file raises `unreadable_pdf` with a message saying to unlock it
  first and extract from the unlocked copy;
- a page selection outside the document raises `invalid_pages`;
- a document (or page selection) with no image XObject raises `no_images` — there is
  nothing to extract, and no empty file is handed over;
- images that are all in an encoding this build cannot write without changing them raise
  `unsupported_image_encoding`, and the message names each skipped image and the reason.

An image that is skipped while others are written is reported in `warnings`, never
silently dropped.

## extract-tables-basic

`extract-tables-basic` reads the text layer with its positions — the same read `pdf-to-json`
does, pdf.js, locally — and groups it into tables using positions alone. One file in
(`files` 1..1), free, local, no model (`requiresAi: false`); `pages` selects a list or a
`{from, to}` range. It returns one JSON file named `<source>-tables.json`.

What counts as a table, exactly:

- a **row** is the text whose baselines are at most half the smaller text height apart, and
  never less than two points apart;
- a **column** is a left edge that at least two rows of the page start from — one row
  starting somewhere (a title, a caption, a signature line) is not a column;
- a **table** is two or more consecutive rows that each reach at least two of those columns,
  with every column reached by at least two rows of the run. A run ends where a row reaches
  fewer than two columns, or where two consecutive rows share no column at all (that is how
  two tables stacked on one page without a shared margin come out as two tables).

Anything less is not a table and is not reported: two lines that line up, one row of three
cells, text that only shares a single left margin. The rule is positional by construction,
which is also its limit, stated plainly: **columns are left edges only in this version**. A
right-aligned numeric column is recognised only when its left edges happen to line up, and a
centred column has no shared left edge to detect at all. Right-aligned and centred columns are
deferred to an independent batch: they are not handled here, and this operation is not widened
to them.

The JSON says `{ schema, source: { name, bytes, pages }, pagesRead, tables }`. Each table
carries `page`, `box` (the extent of the cell boxes it holds) and `rows`; each row carries
its `y` and its `cells`; each cell carries `text` and `x, y, width, height` in PDF points.

Why nothing is guessed:

- a cell a row does not fill is `{ text: "", x: null, y: null, width: null, height: null }`
  — there is no glyph to measure, and a placeholder value would be invented data;
- no header row is picked out, no cell is merged across a gap, no column is typed as a
  number or a date, and no value is normalised, rounded or reformatted;
- two pieces of text that start the same column on the same row are one cell joined with a
  single space, because pdf.js splits one run of text at kerning and font changes and the
  row still says one thing.

Why the original never changes: the text is read from a copy of the bytes through pdf.js,
and the caller's buffer is snapshotted before the read and compared with the snapshot after
it. Nothing is written back into the PDF, and a difference is `input_mutated` with no output.

When it refuses, it writes nothing:

- a file pdf-lib cannot parse raises `unreadable_pdf`;
- a password-protected file raises `unreadable_pdf` with a message saying to unlock it first
  and extract from the unlocked copy;
- a page selection outside the document raises `invalid_pages`;
- a selection with no table structure raises `no_tables` — either the pages carry no
  readable text layer at all (a scan, which needs OCR first) or the text does not line up
  into two rows from two shared left edges; no empty or placeholder file is handed over.

The written JSON is parsed back before it is handed over: the schema marker must be there,
every table found must still be there, and every table must still hold at least two rows of
at least two cells with a text string each. A failure is `json_invalid` with no output.

## batch-stamp

One run, one to ten documents, the same text on every page of each of them. Nothing is
chosen for the caller: the order carries the text and the whole style, and each value is
applied as given.

| parameter  | accepted values                                                                                                        | refused with       |
| ---------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `text`     | 1 to 120 characters, spaces alone are not a text                                                                       | `invalid_text`     |
| `position` | `top-left` `top-center` `top-right` `middle-left` `center` `middle-right` `bottom-left` `bottom-center` `bottom-right` | `invalid_position` |
| `size`     | a whole number of points, 6 to 144                                                                                     | `invalid_size`     |
| `opacity`  | 0.05 to 1, where 1 is solid                                                                                            | `invalid_opacity`  |
| `color`    | `#RRGGBB`                                                                                                              | `invalid_color`    |
| `rotation` | 0, 90, 180 or 270 degrees                                                                                              | `invalid_rotation` |

The text box is placed inside a 24-point margin on every side: the chosen corner or edge
touches that margin, and a turned box (90 or 270 degrees) keeps the same place after its
width and height swap. If the page cannot hold the requested size at that place, the run is
refused with `stamp_too_wide`; the stamp is never shrunk or clipped to fit.

Limits in this version, stated so they are not discovered later:

- **the colour is `#RRGGBB` only**; `#FFF`, a colour name or any other notation raises
  `invalid_color`;
- **the margin is a fixed 24 points** on every side, not a parameter, and a page too small
  for the requested size is refused with `stamp_too_wide`, never shrunk or clipped;
- **the stamp is Latin text only in this version**: the built-in font has a single-byte
  encoding, so Arabic, Hebrew or any other script — and any character outside that
  encoding — raises `unencodable_text` instead of writing a wrong glyph. Stamping in
  Arabic is deferred to an independent batch and is not handled here;
- **no image or logo stamp, and no different text or place per page** in this version:
  those are separate capabilities, not hidden options of this one.

What the output is:

- the name is the input's stem plus `-stamped.pdf`; two inputs with the same stem are
  numbered `-2`, `-3` in input order, so a batch never hands out two files with one name;
- the stamp is a new text object drawn over each page, beside the text already there: no
  original text is edited, nothing is flattened, and the original stays selectable;
- every output is opened again before it is handed over: the page count must be unchanged
  and every page's content stream must carry the stamp's encoded text, otherwise
  (`page_count_mismatch`, `stamp_missing`, `stamp_unverified`) nothing is written;
- the run is all or nothing: one unreadable document in the batch stops the whole run and
  no file is handed back, not even the documents that would have been fine.

The original never changes: every document is read from a copy of its bytes and the
caller's buffers are compared with a snapshot at the end, so a difference is
`input_mutated` with no output.

When it refuses, it writes nothing:

- no file, or more than ten, raises `invalid_files`;
- a file pdf-lib cannot parse raises `unreadable_pdf`;
- a password-protected file raises `unreadable_pdf` with a message saying to unlock it first
  and stamp the unlocked copy;
- a document with no pages raises `empty_document`;
- text the built-in font cannot draw (anything outside its single-byte encoding) raises
  `unencodable_text` rather than writing a wrong glyph.

What it does not do: no image or logo stamp, no different text or place per page, no
edit of the existing text, and no model is called, so the same order gives the same bytes.

## redact-basic

One PDF, one to a hundred rectangles named by the caller. Nothing is searched for and no
model is called: the order carries the boxes, and the run touches only what is inside them.

| parameter | accepted values     | refused with    |
| --------- | ------------------- | --------------- |
| `files`   | exactly one PDF     | `invalid_files` |
| `rects`   | 1 to 100 rectangles | `invalid_rect`  |

Every rectangle is `{page, x, y, width, height}` and every field is required: `page` is a
whole number of 1 or more, `x` and `y` are 0 or more, `width` and `height` are greater than 0. There are no defaults and no extra keys; a shape the contract would refuse never reaches
a page.

**Coordinates are PDF points with the origin at the bottom-left corner of the page**, in the
same space `pdf-lib` draws in: `(0, 0)` is the bottom-left of the page box, `y` grows upwards,
and a rectangle is its lower-left corner plus a width and a height. The rectangle is measured
on the page as written, before any rotation.

What is removed:

- a **glyph** whose drawn box overlaps a rectangle at all — not only one that sits entirely
  inside it — is cut out of its text string. The pen advance it occupied is left behind as a
  `TJ` offset, so the characters around it keep their place and the line is not re-flowed;
- an **image** whose placement meets a rectangle stops being drawn: its `Do` is removed from
  the content stream, its entry is deleted from the page's `XObject` resources, and when
  nothing else in the file points at it its stream is replaced with an empty one, so the
  pixels cannot be lifted back out of the file.

What is not touched: every other glyph and image, the page size, the fonts, the page order,
annotations and form fields, and the bytes of the input file.

**A black box alone is not redaction.** Drawing a rectangle over text leaves the text in the
content stream: select it, copy it, or extract it with any reader and it is all still there.
So the characters are taken out of the stream first, and only then is an **opaque black
rectangle — no transparency** drawn in their place.

### Reading the result back

The run reads its own output with pdf.js before handing it over. Any text a reader can still
extract from inside a rectangle fails the run with `redaction_failed`, and nothing is written.

The check is deliberately absolute: **any overlap counts, not a share of the item**. An earlier
draft passed a text item whose overlap was under a quarter of the item's area, and that was
wrong — a quarter of a long line is several whole characters, and a hidden digit or letter that
still extracts is a failed redaction, whatever fraction of the line it is. There is no share
that makes leftover text safe, so no share is allowed. The only slack is a hundredth of a square
point, which absorbs floating-point rounding and is smaller than any glyph at any size a page
can hold.

pdf.js does not hand out glyph boxes: it groups a line into **runs**, usually a word or a
fragment, with one box per run. So the read-back is a lower bound — it proves no _run_ still
reaches a rectangle, and because a run's box covers every glyph in it, any surviving glyph inside
a rectangle would show up. Two details keep that honest:

- the run's box is laid out with the same baseline model the remover uses for a glyph —
  `-0.25 × size` to `+0.75 × size` around the baseline, width `item.width` — rather than the
  reader's own `0 … size` box above the baseline. Otherwise a rectangle sitting in the band
  above the drawn glyphs would be reported as leaked text when in fact it removed nothing (that
  case is refused as `nothing_to_redact`, and a test holds it);
- the per-character claim is proved in `tests/pdf-redact-basic.test.mjs`, not inferred: one
  letter is cut out of the middle of `SECRET` with a rectangle measured from the font's own
  metrics, and the output still extracts `Keep S` and `RET tail` without the removed letter.
  Removing the whole word, or the whole line, would fail that test.

The output is one file named after the input's stem, `<stem>-redacted.pdf`.

The original never changes: the file is read from a copy of its bytes and the caller's buffer
is compared with a snapshot at the end, so a difference raises `input_mutated` with no output.

Limits in this version, stated so they are not discovered later:

- **the rectangles are the whole order**: there is no text, pattern, name or email to search
  for, and no model is asked to find anything. What the caller does not name is not redacted;
- **a rotated page is refused** (`page_rotated`) rather than guessed at, because a rectangle is
  measured in the page's unrotated space and this build does not project it onto the screen;
- **text inside a form XObject is refused** (`unsupported_content`) when a rectangle meets the
  form: this build cannot rewrite a form's stream, and it will not cover what it cannot remove;
- **a content stream it cannot decode is refused** (`unsupported_content`);
- **a font whose character widths cannot be read is refused** (`unsupported_font`): without
  them the glyph boxes would be a guess, and a guess can leave half a name in the file;
- **inline images written directly into a content stream (`BI … ID … EI`) are not read**, so a
  rectangle over one removes nothing there;
- annotations, comments and form-field appearances are not redacted.

When it refuses, it writes nothing — no file, and no partly redacted one:

| code                  | when                                                                                                      |
| --------------------- | --------------------------------------------------------------------------------------------------------- |
| `invalid_files`       | no file, or more than one                                                                                 |
| `invalid_rect`        | a malformed rectangle, or one that reaches past its page; it is refused rather than clipped               |
| `invalid_pages`       | a rectangle names a page the document does not have                                                       |
| `page_rotated`        | a rectangle names a page whose rotation is not 0                                                          |
| `unsupported_content` | the page's content stream cannot be decoded, or a form XObject meets a rectangle                          |
| `unsupported_font`    | the page uses a font this build cannot measure                                                            |
| `unreadable_pdf`      | the file cannot be parsed, or is password-protected (the message says to unlock it first)                 |
| `nothing_to_redact`   | a rectangle covered nothing this build can remove — reported per rectangle, never filled with a black box |
| `redaction_failed`    | the result would not reopen, lost a page, or still showed text inside a rectangle                         |
| `input_mutated`       | the caller's bytes changed while the run was reading them                                                 |

## ocr

`ocr` turns the pages of one PDF into text, with tesseract.js reading pixels that pdf.js
draws. One file in (`files` 1..1, required), free, local, no model (`requiresAi: false`);
`pages` selects a list or a `{from, to}` range and leaving it out takes every page;
`language` picks the reading data and defaults to `en`.

| parameter  | accepted values            | refused with           |
| ---------- | -------------------------- | ---------------------- |
| `files`    | exactly one PDF            | `invalid_files`        |
| `pages`    | a page list or `{from,to}` | `invalid_param`        |
| `language` | `en`, `ar`, `fr`, or none  | `unsupported_language` |

The language is mapped to exactly three data files and nothing else is downloaded:

| order | traineddata | file                              |
| ----- | ----------- | --------------------------------- |
| `en`  | `eng`       | `public/tessdata/eng.traineddata` |
| `ar`  | `ara`       | `public/tessdata/ara.traineddata` |
| `fr`  | `fra`       | `public/tessdata/fra.traineddata` |

Any other code, `de` included, is refused with `unsupported_language` rather than quietly
read with the wrong data. The resolved language and its `traineddata` name are recorded on
the engine's result.

**The pixels.** Each selected page is drawn at scale 2 onto a canvas, white background, with
pdf.js's `standardFontDataUrl` pointing at the copied `public/pdfjs/standard_fonts` — without
it pdf.js logs `UnknownErrorException: … standardFontDataUrl` and draws fallback glyphs. The
engine never creates that canvas itself: it calls a factory the host supplies, so the browser
passes `document.createElement("canvas")` and a Node test passes `@napi-rs/canvas` (a
devDependency only). The PNG is checked for its signature before it reaches the reader, so a
canvas that produced nothing is refused with `canvas_unavailable` instead of being OCR'd empty.

**Nothing leaves the machine.** The reader starts with `langPath` on the local data directory,
`gzip: false` (the committed files are raw), `cacheMethod: "none"` and a silent logger. Which
paths those resolve to depends on the host: a URL beside the page in a browser, the working
directory in Node. `tests/pdf-ocr.test.mjs` runs a full recognition with `globalThis.fetch`
replaced by a thrower, so a build that reached the network would fail that test.

**What comes out** is the text the reader returned, joined across pages and trimmed — no
completion, no guessed words. If no page yields a non-whitespace character the run is refused
with `nothing_to_ocr` and nothing is written. `outputs` is one string, as the contract says;
the file name `<stem>-ocr.txt` is the caller's convention, because the result carries no file
name of its own.

**Refusals**

| code                   | when                                                                    |
| ---------------------- | ----------------------------------------------------------------------- |
| `invalid_files`        | no file, or bytes that are not a `Uint8Array`                           |
| `unreadable_pdf`       | bytes pdf.js cannot open, a password-protected file ("unlock it first") |
| `too_many_pages`       | more than 50 pages asked for in one run                                 |
| `unsupported_language` | a code with no local data                                               |
| `nothing_to_ocr`       | the selected pages read as nothing                                      |
| `input_mutated`        | the caller's bytes changed while the run was in flight                  |
| `canvas_unavailable`   | the host supplied no usable canvas, or it produced no PNG               |
| `aborted`              | the run's signal fired                                                  |

**The original never changes:** the bytes are copied once for the reader and once as a
snapshot, and the caller's array is compared against that snapshot after the last page. A
difference is refused with `input_mutated` — the run writes nothing, so a file edited
underneath it cannot produce a result that looks complete.

**Honest limits, measured rather than assumed.** A page printed at 22 pt was read back
exactly (`MEASURED TEXT 12345`, `Numéro de facture 42`). Arabic is read from a canvas-drawn
page (`رقم الفاتورة` comes back intact), but Arabic-Indic digits were not reliable in the
probe — `٤٢` came back as `6١٠` — so a test asserts the word, not the number, and the digits
are recorded as a limit rather than hidden. Confidence is reported per run but not per word,
and this version returns no boxes.

## Two libraries, one boundary

`pdf-lib` 1.17 does not write AES-256; `@cantoo/pdf-lib` 2.11 does. They are separate
packages with separate class hierarchies, and `PDFDict.get` compares keys by identity, so a
`PDFName` built by one never matches a dictionary built by the other.

The rule that keeps them apart: every `@cantoo` import lives in `pdfCrypto.ts`, which loads
it lazily (its own chunk) and exposes `protectPdf`, `unlockPdf` and `PdfCryptoError`.
`pdfEngine.ts` imports `pdf-lib` only. Inside `pdfCrypto.ts` the copy code takes its
classes from the same module object that produced the values, so both dictionaries and
arrays are handled by classes from one package and the earlier `PDFArray` gap — a pdf-lib
array inside a copied tree coming back by reference into a document that did not contain it
— cannot recur.

The engine tests still import the fork to build real encrypted fixtures; that is test
input, not engine code.

## Expanding to convert, ocr and ai

The contract already lists three more engines (`convert`, `ocr`, `ai`) and thirty-odd
capabilities that resolve to them. The PDF engine holds twenty of them. Adding a new
operation means:

1. Declare or reuse the capability in `contract.mjs` (`engine`, `op`, `output`, `params`).
2. Add the op name to `OPS` in `pdfEngine.ts`, which is the set `supports()` answers for.
3. Write the operation as `(order: Order) => Promise<EngineResult>`: read the input with
   `singleInput` or `inputsOf`, refuse what cannot work with a code, do the work, then
   re-open the output and return `verified: true` only if it matches.
4. Add it to `RUN` and cover it in `tests/pdf-engine-*.test.mjs` with a real file.

The same shape covers the remaining PDF capability (`redact-basic`). `edit-text` is
done this way and stays in the pdf engine, because deterministic find-and-replace needs no
model; the understood-in-words version, `edit-text-ai`, belongs to `ai` and is not built.
`convert` and `ocr` are separate engines behind the same dispatcher (`convertEngine.ts`,
`ocrEngine.ts`): they take the same order and return the same `EngineResult`, so nothing
above the engine changed when they were added. `ai` now has code for one op
(`summarize-contract`) in `src/core/engines/aiEngine.ts`, described in
`docs/ai-engine.md`; the other AI capabilities are still declared only.
