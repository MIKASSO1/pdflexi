# Known technical debt

## Source-string assertions in tests

Resolved (2026-12-09, branch `test/format-insensitive-source-assertions`):
the four tests that read source code as single-line literal text now assert the
same facts through the TypeScript AST (`tests/helpers/source-ast.mjs`), so
formatting, line breaks and file order cannot flip a result.

- tests/onboarding-resume.test.mjs
- tests/company-activity.test.mjs
- tests/device-fingerprint.test.mjs
- tests/profiles-api.test.mjs

Consequences:

- All six `prettier-ignore` directives in `src/` are gone (`grep -r prettier-ignore src/` is empty).
- `src/features/auth/AuthProvider.tsx` is removed from `.prettierignore` and now prettier-checked like the rest of `src/`.
- `tests/helpers/auth-provider-source.mjs` (the order-dependent concatenating helper) is deleted; `tests/helpers/auth-modal-source.mjs` remains for the regex assertions that do not depend on formatting.
- Each converted assertion was mutation-tested: breaking the guarded call, flag or ordering made exactly that test fail.
- A few existence-only assertions (`onAuthStateChange`, `try`/`catch`) were not individually mutation-tested because they verify that the construct is present, not a value. Revisit in a later task if needed.
- `tests/auth-provider.test.mjs` line budget raised from 150 to 170 because prettier reflows the provider's imports and destructuring; `AuthProvider.tsx` is 156 lines and still only a shell (context, provider, `useAuth`).

The `typescript` package (already a devDependency) is used at test time.

## Tool catalog load failure

toolCatalog.ts throws at module load if catalog data is inconsistent; CI catches this before main, but a runtime fallback (error boundary) should be considered when the UI error handling task comes.

## Workspace tool identity (task 5-2b)

- The default export format is fixed per capability in `src/features/workspace/exportTarget.ts`; when the engines are built, bind the export to the contract's `output` field. Twelve tools currently take the "Edit PDF" export format, and moving to `output` changes which format they offer first.
- Inside the editor, every user sees the PRO upgrade message, including paying subscribers; the subscription check belongs to the payment stage.
- `guestSession.ts:45` can still save a file name into the `tool` field. Reading it is now protected by `normalizeStoredTool` (an unknown value becomes `null`), but the write is not fixed yet. Deferred.

## Pre-existing landing page UI issues (not caused by this branch)

- Overlap at 1440px: "See Plans", "Merge files, extract invoice d..."
- Clipped text at 390px: "Compress report under 2MB"

These exist on main before PR #9. Fix in a dedicated UI task.

## GitHub Actions Node 20 deprecation warning

actions/checkout@v4 and actions/setup-node@v4 internally run on Node 20, which is deprecated. Bump to @v5 when stable.

## Workspace production cleanup (task 6-a)

- `WorkspaceDocumentPanel.tsx` still uses the placeholder page values `"BLANK_PAGE"` (three places) and `useWorkspace.ts` uses `"MOBILE_VECTOR"` for the mobile render path. They are real features, not demo text: keep them until the page model gets a typed page object.
- `PRO_LOCK_MESSAGE` in `src/features/chat/ChatModeSelect.tsx` still says "Cloud and Local modes are available on Pro plans" although the Cloud option is gone. The wording was left untouched by the cleanup task; fix it with the next UI copy pass.
- The page counter falls back to `extraPages` when no PDF is loaded, so it can still show a count with nothing open; a real page model should make the counter read only from `pdfPages.length`.
- `scripts/qa-*.mjs` were written against the old demo document and are not run by CI; they need a fresh review before anyone runs them.

## Workspace boundaries (task 6-b)

- `Workspace.tsx` still holds the header row and the two phone panes inline (102 lines). They were left in place because moving them needs the export-menu block to be passed twelve `ws` fields; do it with the next UI pass rather than by retyping 4.7 KB of JSX.
- The shell (`AppShell`) still stores the empty state as the label string, so `toFileRef()` in `constants.ts` is the single adapter back to `null`. Moving the shell to `string | null` removes the last label round-trip.
- `src/features/workspace/WorkspaceDocumentPanel.tsx` keeps its historic `as any` casts in the inline styles. The new modules (hooks, components, `useWorkspace`, `constants`) carry none and a test keeps it that way.
- `useWorkspaceDocument` receives `resetSelection` from the composer so a new file clears the annotation selection; a shared workspace context would remove that argument.

## i18n foundation (task 7+8)

- The foundation is in place but the migration is deliberately partial. Strings that still sit inline: the `AuthModal` headings ("Welcome back", "Sign in to open your workspace"), the editor title in `Workspace.tsx`, the router page titles in `src/app/router.ts`, and the main navigation labels. Move them with the next copy pass; `t()` is ready for them.
- `src/features/workspace/constants.ts` keeps `EMPTY_FILE_LABEL` and `UPLOAD_HINT` as English literals next to their translation keys. A stored guest session carries that exact English string and `toFileRef()` compares against it, so the literal stays until the shell stores `string | null`; `emptyFileLabel()` already reads the catalogue for new call sites.
- `ToolCatalogItem` keeps `en` alongside `nameKey`: `toolLabel()`/`toolShortLabel()` read the active locale, but `AppShell`, `Workspace` and the composer still render `tool.en` directly. They show English until those three call sites use `toolLabel()`.
- No language switcher exists yet: `setLocale()` is the seam, and `ThemeProvider` already applies `dir`/`lang` when the locale changes.
- In an RTL context the English strings that are not migrated yet render with bidi punctuation (`?Already have an account`, `.Privacy Policy`). They disappear as each string moves to the catalogue; a `dir="auto"` wrapper is the alternative if any must stay English.
- `ar` and `fr` are complete for the migrated keys and reviewed for tone, but neither has been proofread by a native speaker on screen.

## PDF engine (phase A2)

- `runPdfToolFromPicker` asks for the split pages and the watermark text with `window.prompt`, which looks the same on every browser but is not styled and does not preview the result. Replace it with an in-app dialog before the workspace gets its own upload flow.
- Repair only re-saves the file through pdf-lib: that fixes a damaged cross-reference table, not every broken PDF. A file pdf-lib cannot parse at all comes back as `unreadable_pdf`, so it cannot be recovered from in the browser yet.
- The contract accepts `watermark.opacity` and `watermark.position`, but `pdfEngine` always draws diagonal at 0.3; a valid order with other values is silently ignored. Implement or narrow the contract before Lexi generates orders.
- The contract accepts `page-numbers.start` and `page-numbers.position`, but `pdfEngine` always starts at 1 at bottom-centre; the same silent mismatch as the watermark settings.
- Split in `each` mode now returns one ZIP instead of one download per page (`src/core/engines/zipOutputs.ts`), but the archive has no upper bound: a very large PDF still builds every page PDF in memory before zipping. Add a confirmation threshold above which the run asks first.
- Text-layer rows are ordered bottom-up (`rowsOf` sorts by descending y in `pdfEngine.ts`), so any feature built on the extracted text reads the page in reverse. Recorded here, not fixed in the compress/pages/sign/protect/unlock pass.
- pdf.js inserts zero-height whitespace runs across wide gaps in the text layer; left in, they bridge two columns into one cell when text extraction is used for tables. Recorded here, not fixed in this pass; `pdfPageRenderer.ts` was off limits.
- `protect` and `unlock` live in `src/core/engines/pdfCrypto.ts`, the only file under `src/` that imports `@cantoo/pdf-lib` (an encryption-capable pdf-lib fork, loaded through a dynamic import so it is a separate chunk); `pdfEngine.ts` imports pdf-lib only, which is what keeps a name/ref object from one package out of a context from the other (`PDFDict.get` matches by identity). `protect` accepts a separate `ownerPassword` (defaults to `password`, and the result says so in a warning) but still exposes no fine-grained permissions. `unlock` copies `Outlines`, `Names`, `AcroForm` and `StructTreeRoot` through `copyOutlines`/`copyNames`/`copyAcroForm`/`copyStructTree`, each checking that what it expected to arrive did (`tree_copy_failed` otherwise); annotations on pages still do not survive. The engine tests still import the fork to build real encrypted fixtures.
- `compress` recompresses every embedded `FlateDecode` stream with pako (level 6 below / 9 above a size threshold) and deletes the old stream reference; it does not downscale images or strip metadata, and it leaves `DCTDecode` (JPEG) streams alone.
- Resolved: the contract bindings for `compress`, `delete-pages`, `reorder`, `sign`, `protect` and `unlock` now declare `files` (1..1, required), so a validated order reaches them instead of being refused with `unknown_param`; `tests/core.test.mjs` asserts the six accept a file and that `compress` requires one.
- `docs/pdf-engine.md` is the reference for what each operation does and does not do; keep it in step with `RUN` in `pdfEngine.ts`.
- `redact-basic` removes what the caller's rectangles name: a glyph whose box overlaps a rectangle is cut out of its text string (the pen advance stays as a `TJ` offset), an image whose placement meets one stops being drawn, and an opaque black rectangle is drawn in its place — a box alone would leave the text extractable. The original never changes and the result is read back with pdf.js before it is handed over: a text run that still meets a rectangle by more than 0.01 pt² fails the run, so no share of an item is tolerated. Limits in this version: there is no search, pattern or model — unnamed text is not redacted; a rotated page is refused (`page_rotated`) because a rectangle is measured in the page's unrotated space; a form XObject that meets a rectangle and an undecodable content stream are refused (`unsupported_content`); a font whose widths cannot be read is refused (`unsupported_font`) rather than guessed; inline images (`BI … ID … EI`) are not read; annotations and form fields are not redacted. A rectangle that removes nothing raises `nothing_to_redact` rather than being filled with a black box. Documented in `docs/pdf-engine.md`.
- `edit-text` is implemented as the deterministic find-and-replace op in the pdf engine (`requiresAi: false`); no model is called and its verification read-back refuses any text run that still contains the searched string.
- `extract-images` writes `DCTDecode` and `JPXDecode` streams as the stored bytes and `FlateDecode`/`LZWDecode` bitmaps as lossless PNGs; it does not read inline images (`BI … ID … EI`) in content streams, does not apply a soft mask, and skips CMYK, Indexed and non-8-bit bitmaps with a warning instead of converting them.
- `extract-tables-basic` groups text by position only: a column is a left edge two rows share, so a right-aligned column is recognised only when its left edges line up; a scan with no text layer, a table whose cells are drawn as images, and a table with one row or one column are refused as `no_tables` rather than guessed. No header, merged cell or data type is inferred. Two tables stacked on one page that share a left margin come out as one table with empty cells between them. Columns are left edges only in this version; right-aligned and centred columns are deferred to an independent batch, not handled here.
- `batch-stamp` is text only: the same text on every page of 1..10 documents, with `position`, `size`, `opacity`, `color` and `rotation` required from the order and applied as given. The colour is `#RRGGBB` only and the margin is a fixed 24 points; a page too small for the requested size is refused (`stamp_too_wide`), never shrunk or clipped. Latin text only in this version: any other script raises `unencodable_text`, and stamping in Arabic is deferred to an independent batch. No image or logo, no per-page text or place, and the existing text is not edited. Inputs with the same stem are numbered `-2`, `-3`; the run is all or nothing and a model is never called.
- The ocr engine is registered (`src/core/engines/ocrEngine.ts`); `ocr` reads one PDF's pages with tesseract.js from pixels pdf.js draws on a caller-supplied canvas, with `eng`/`ara`/`fra` data committed in `public/tessdata` (6,675,509 bytes) and no network access (a test replaces `fetch` with a thrower). It refuses a protected file (`unreadable_pdf`, "unlock it first"), more than 50 pages, a language with no data, a page that reads as nothing, and a source changed mid-run (`input_mutated`). Limits: Arabic-Indic digits came back wrong in the probe (`٤٢` → `6١٠`), so only the word is asserted and digits are not claimed; confidence is per run with no per-word boxes; the file name `<stem>-ocr.txt` is a caller convention because the engine returns one string; the browser path still needs the tesseract worker, core wasm and `langPath` wired next to the app when a UI binds it, and only the Node path is covered by tests.
- The ai engine is registered (`src/core/engines/aiEngine.ts`) for five ops — `summarize-contract`, `simplify-text`, `tailor-cv`, `contract-risks`, `forgery-signals`: pdf.js reads the text layer through `readPdfText` in `pdfEngine.ts` (given a copy of the bytes, with the original hashed before and after), a local model writes the answer, and a verifier refuses it before it ships. Shared checks: same script as the document (`script`), no number and no month name the document lacks (`numbersOf`/`monthsOf`). `verifySummary` also requires a three-word quote from the document per sentence; `verifySimplified` also requires 3–8 sentences, a character length no longer than the document, an average words-per-sentence at the level's cap (kid 12, teen 18, adult 25; an omitted `level` means adult), and a non-identical answer; `verifyTailored` also requires the role to be named and uses the three-word rule as this build's definition of "no invented job or qualification", because judging a paraphrase would need a second model. The two JSON reports (`verifyContractRisks`, `verifyForgerySignals`) require valid JSON, a verbatim contiguous quote of at least three words per finding, and a page inside the document; the forgery report must also carry the exact disclaimer constant, and a note worded as a forgery judgement (English or Arabic) is refused, because a text-layer scan cannot make one. Nothing is uploaded: the only network use is the one-time, consent-gated 1.2 GB download of `onnx-community/Qwen2.5-1.5B-Instruct` (`@huggingface/transformers` 4.3.2, Apache-2.0), and a test replaces `fetch` with a thrower to prove no request leaves the process. Refusals: `invalid_files`, `invalid_param` (direct callers only; the contract validates first), `unreadable_pdf` (protected, damaged, or no text layer), `too_many_pages` (more than 20), `input_too_long` (more than 12,000 characters, never cut), `model_not_available`, `input_mutated`, and `unverified_output` (added beyond the six the batch named, so a fabricated answer is refused rather than shipped). Limits: no UI wiring yet, so the app reports `model_not_available` until a host passes consent and a generator; only the Node path is tested; dates written only in words and vocabulary difficulty are not checkable without a second model; whether a risk is material and whether a document is forged are likewise not checkable without a second model, and the product does not claim otherwise; the contract declares 15 AI capabilities, 5 are implemented, and `supports()` answers false for the remaining 10, so `runTicket` reports them `unavailable`. Decisions and library evidence are in `docs/ai-engine.md`.
- The ai engine's library cost is real: `@huggingface/transformers` is 9,990,867 bytes unpacked but brings `onnxruntime-node` (548 MB) and `onnxruntime-web` (140 MB) into `node_modules`. The browser payload stays in a lazy chunk, but `npm ci` grows by about 700 MB on every machine and in CI. Recorded here as the price of a local model, not fixed in this pass.
- The convert engine is registered (`src/core/engines/convertEngine.ts`, boundary `convertLib.ts`); all four ops are implemented (`pdf-to-word`, `pdf-to-excel`, `word-to-pdf`, `excel-to-pdf`). The narrow OOXML readers refuse what they cannot carry honestly (pictures, tables, embedded objects, merged cells, formulas) with the paragraph or sheet named. Still open: `word-to-pdf` drops page size, fonts and lists (A4, Helvetica only); `excel-to-pdf` drops borders, fills and number formats; a docx with a header/footer or a hanging indent is laid out without them. The decision to build on fflate + pdf-lib instead of mammoth/docx/exceljs/xlsx, why SheetJS is unusable (two high advisories with no fixed npm release), and what each direction keeps and refuses, are recorded in `docs/convert-engine.md`.
- `pdf-to-word` reflows line breaks inside a paragraph and drops tables, fonts, lists and links; `pdf-to-excel` refuses an irregular grid rather than guessing borders, and writes one sheet. Both are recorded as product limits, not bugs, until a fidelity step says otherwise.
