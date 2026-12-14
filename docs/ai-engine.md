# The ai engine

Status: edit-text batch. All sixteen AI capabilities the contract declares are
implemented — `summarize-contract`, `simplify-text`, `tailor-cv`, `contract-risks`,
`forgery-signals`, `invoice-excel`, `bank-statement-excel`, `extract-tables-ai`,
`redact-ai`, `chat-pdf`, `generate-quiz`, `compare-contracts`, `smart-split-content`,
`fill-form`, `translate-layout` and `edit-text-ai` —
and they share one run path.
The contract declares 16 AI capabilities (`requiresAi: true`); `aiEngine.supports()`
answers exactly these sixteen, so none stay bound to `engine: "ai"` without an
implementation.

## Where it runs

`src/core/engines/aiEngine.ts`, registered from `setup.ts` as a lazy chunk next to the
pdf, convert and ocr engines. It reads the PDF's text with `readPdfText` from
`src/core/engines/pdfEngine.ts` — the same pdf.js reader `pdf-to-json` uses — then hands
that text to a generator function. The reader is given a copy of the bytes, and the
original's hash is compared before and after the run, so a reader that detaches or writes
to its buffer cannot change the caller's file: such a run fails with `input_mutated`.

The generator is the only place a model exists, and it is an injection point:

- the browser path loads the model, once, after the host asks the user and gets a yes;
- a test path passes a function that returns fixed text.

Nothing in the engine reaches the network by itself. A test replaces `fetch` with a
thrower and asserts the counter stays at zero while a summary is produced.

## The models

| Name      | Model                                           | Size                                                           | Status                            |
| --------- | ----------------------------------------------- | -------------------------------------------------------------- | --------------------------------- |
| Lixy Mini | `onnx-community/Qwen2.5-1.5B-Instruct`, `q4f16` | 1,221,878,940 bytes of weights + 7 MB tokenizer (about 1.2 GB) | the only model this build loads   |
| Lixy Pro  | Qwen 7B and up                                  | not measured                                                   | declared, no code path, not built |

Qwen2.5 ships 0.5B, 1.5B, 3B, 7B and up; there is no exact 2B variant. Lixy Mini is
therefore pinned to the 1.5B instruct build, the nearest to the 2B class, and the id is
written here so it can be changed in one place. The license is Apache-2.0 (the base
`Qwen/Qwen2.5-1.5B-Instruct` is Apache-2.0; the ONNX repository mirrors it and names it
as its base model).

The download happens once and is cached by transformers.js (browser Cache storage, or the
library's own cache directory under Node). A Node host also needs
`LIXY_ALLOW_MODEL_DOWNLOAD=1`, so CI and scripts never download 1.2 GB by accident.

## The library, with the evidence that was asked for

`@huggingface/transformers@4.3.2`, read from npm on 2026-12-13:

- **License:** Apache-2.0.
- **Maintenance:** published 2026-11-25; the package has a steady 4.x line (4.0.0 in
  March 2026, 4.1.0 in April, 4.3.2 in November) and lives in the `huggingface/transformers.js`
  repository.
- **Size:** 9,990,867 bytes unpacked for the package itself. It pulls
  `onnxruntime-node` (548 MB) and `onnxruntime-web` (140 MB) into `node_modules`; the
  browser build only carries the web runtime, and only inside the lazy chunk the model
  loader creates, so the app's first load is unchanged.
- **Vulnerabilities:** `npm audit` reports one moderate advisory, in `vite` (a
  devDependency already present at `^6.1.0` in the base commit); nothing is reported
  against `@huggingface/transformers` or its dependencies. The OSV API
  (`api.osv.dev`) is not on this workspace's allowlist, so that second source could not
  be consulted — recorded here rather than implied.

The model runtime is imported with `await import("@huggingface/transformers")` inside the
loader, so vite emits it as its own chunk.

## What it refuses

Every refusal is a code and a sentence the user can act on, and the message names the
operation it belongs to. No partial output is ever returned.

| Code                    | When                                                                  | The message says                                                                        |
| ----------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `invalid_files`         | the order carries no `files[0].bytes`                                 | `<capability id> needs one PDF`                                                         |
| `invalid_param`         | `level` is not kid/teen/adult, or `role` is shorter than 3 characters | which value is wrong and what is allowed                                                |     | `unreadable_pdf` | pdf.js cannot open it, it is password-protected, or it has no text layer | unlock it first, or OCR a scan first |
| `too_many_pages`        | the PDF has more than 20 pages                                        | both numbers, and that a summary of part of a document is not a summary of the document |
| `input_too_long`        | the text layer is longer than 12,000 characters                       | the measured length and the cap, and that the document is not cut to fit                |
| `model_not_available`   | no generator and no consent, or the weights failed to load            | why, the model id, the size, and that the document is never uploaded                    |
| `input_mutated`         | the input buffer changed while the model was reading                  | the output was thrown away                                                              |
| `unverified_output`     | the answer failed the checks below                                    | which sentence or cell, and why                                                         |
| `row_limit_exceeded`    | an invoice, statement or table answer carries more rows than one run  | the row count and the cap, and that a partial table is never handed on                  |
| `column_limit_exceeded` | a table names more than 8 columns                                     | the column count and the cap                                                            |
| `redact_limit_exceeded` | a redaction answer names more than 100 phrases                        | the phrase count and the cap                                                            |
| `invalid_pages`         | a page number that does not exist in the PDF                          | the page number and the page count                                                      |
| `nothing_to_redact`     | a named phrase is not printed on the page it names (pdf engine)       | the phrase and the page, and that no phrase is searched for across pages                |
| `redaction_failed`      | the read-back found text still inside a rectangle (pdf engine)        | what survived, and that nothing was written                                             |
| `unsupported_op`        | an op this engine does not implement                                  | the op's name                                                                           |

`unverified_output` is an addition to the six codes the batch named: without it, a
fabricated summary would have to be either shipped or reported as a model failure, and
neither is true. `invalid_param` is a second addition, for direct callers that bypass the
contract's validation.

## What "verified" means here

Every answer is checked against the document's own text, with no second model. The five
report tasks share three checks and each adds its own rules; the two row tasks and the two
batch-4 tasks check the answer as data against the page an entry names, as described below.

Shared checks:

1. **Same script as the document.** A Latin answer to an Arabic document fails, so an
   untranslated or wrong-language answer cannot pass. Script, not language: French and
   English are both Latin.
2. **No invented numbers.** Every number in the answer must appear in the document.
3. **No invented dates.** Every month name (English, Arabic or French) in the answer must
   appear in the document.

`summarize-contract` adds:

4. **Three to eight sentences,** and **a three-word quote per sentence.** Every sentence
   of three words or more must contain a run of three consecutive words that appears
   verbatim in the document; shorter sentences must use only words the document contains.

`simplify-text` adds:

4. **Three to eight sentences.**
5. **Shorter than the document,** measured in characters after whitespace is normalised;
   a longer answer is refused rather than trimmed.
6. **The reading level's sentence length.** The answer's average words per sentence must
   be at most the level's cap — kid 12, teen 18, adult 25. An omitted `level` means
   adult, and the same cap is written into the prompt.
7. **Not a copy.** An answer identical to the document is refused.

`tailor-cv` adds:

4. **The role is named,** using the role string the order gave, case-insensitively.
5. **No invented job, employer, degree or skill.** This build's definition is the
   three-word rule: any sentence not built from a three-word run of the CV's own words is
   refused. A claim the CV does not make cannot survive it. Judging a paraphrase would
   need a second model, and that is a known limit, not a check that was skipped.

`contract-risks` adds (the answer is JSON, checked as data before it is returned):

4. **Valid JSON** with a `risks` array; anything else is refused whole.
5. **A verbatim quote per risk,** at least three words of the document's own text,
   contiguous and case-insensitive.
6. **A real page.** The risk's `page` must be between 1 and the document's page count.
7. **A grounded `why`.** The same script, number and month checks run on every `why`
   sentence, so an invented figure or date in the reasoning is refused too.

`forgery-signals` adds, on top of the same JSON checks (`signals` array, a `kind` of
date/amount/name, a verbatim quote, a real page, a grounded `note`):

4. **The exact disclaimer.** The report's `disclaimer` field must equal, character for
   character, the constant in `aiEngine.ts`: the scan reports inconsistencies in the
   text, not a forgery judgement.
5. **No judgement words.** A note that calls the document forged, fake, falsified or
   fraudulent — in English or Arabic (`مزور`, `تزوير`) — is refused: a text-layer scan
   cannot see a forged signature or an edited scan, and must not claim to.

`invoice-excel` adds (the answer is JSON, checked as data):

4. **The schema, exactly.** An `invoices` array with at least one invoice; `vendor`,
   `number`, `date`, `total`, `page` and `items` are required, `currency` (a three-letter
   code from the list in the verifier), `subtotal` and `tax` are optional, and a key the
   schema does not define fails the answer.
5. **Every field is printed on the page the invoice names.** Vendor, number, date, total
   and each item's description and amount are looked for on that page, one field at a
   time. A number in another notation (`1,200.00` for `1200`) is accepted; a token whose
   separators cannot be told apart (`1.234`) is refused rather than read two ways. A date
   is accepted as ISO, as a numeric day/month pair in either order, or as a month name
   beside the day and the year.
6. **The printed arithmetic**, stated case by case and checked to 0.01:
   - a subtotal is printed: the item amounts add up to the subtotal, and
     `subtotal + tax` (the printed tax, or zero when none is printed) equals the total;
   - no subtotal and no tax: the item amounts add up to the total;
   - a tax and no subtotal: refused, because there is nothing to add the tax to and the
     arithmetic the document prints cannot be followed.
7. **At most 40 item rows.** More is `row_limit_exceeded`; a partial table is never
   handed on as the document.

`bank-statement-excel` adds:

4. **The schema, exactly.** A `transactions` array with at least one transaction, plus
   `openingBalance` and `closingBalance`; a statement that does not print both balances is
   refused, because the sum cannot then be checked. `account` and `currency` are optional.
5. **Every field is printed on the page the transaction names** — date, description and
   amount — and both balances must be printed on one of the pages.
6. **The transactions move the balance exactly:** their sum equals
   `closingBalance - openingBalance`, to 0.01.
7. **At most 40 transactions.**

`extract-tables-ai` adds (the answer is JSON, checked as data):

4. **The schema, exactly.** A `tables` array with at least one table; `page`, `columns`
   and `rows` are required, `title` and `totals` are optional, and a key the schema does
   not define fails the answer. A row carries exactly one cell per column.
5. **Every cell is printed on the page its table names** — headings included — with the
   same one-field-at-a-time lookup the row tasks use: another notation of a number is
   accepted, a token whose separators read two ways is refused. A page that was not read
   in this run is refused by name rather than reported as missing text.
6. **A printed total is the sum of its column.** When `totals` carries a number, that
   number must be printed on the page and, if every cell in its column is numeric, the
   cells must add up to it to 0.01; a column with text cells only has its total checked as
   printed text.
7. **At most 8 columns and 25 rows** in one answer — `column_limit_exceeded` and
   `row_limit_exceeded` — with no partial table written.

`redact-ai` is two runs with one proof between them, because its output is a PDF:

4. **The schema, exactly.** A `redactions` array with at least one `{text, page}`, at most
   100 phrases (`redact_limit_exceeded`), each text at least three characters after
   whitespace is normalised, each page a whole page in the document.
5. **Every phrase is printed on the page it names,** by the same lookup rule as a cell. A
   phrase that is not printed there is refused before anything is cut.
6. **Each phrase is bound to whole printed runs.** The pdf engine reads the page's own text
   runs with their boxes and accepts a phrase only when the runs it covers hold nothing but
   that phrase; a phrase that shares a run with other text is refused, because cutting it
   out would cut that text too. Every occurrence of a phrase on its page is bound.
7. **The read-back proof is the pdf engine's own.** The glyphs inside each bound rectangle
   are removed from the content stream, a black rectangle is drawn where they were, and a
   text reader re-reads the saved file: any text still meeting a rectangle with
   `REDACT_LEAK_AREA = 0.01` fails the run with `redaction_failed` and writes nothing.
   The original bytes are hashed before and after and compared (`input_mutated`).

`chat-pdf` and `generate-quiz` are paid work: the contract marks both `tier: "pro"`, no
browser resolver hands either to a local engine, and with no Pro endpoint configured the
gate refuses them as `pro_unavailable` before any page is read. The engine code exists so
the Pro pool has one implementation to call; it is not reachable from the app today.

`chat-pdf` adds, for a one-answer reply:

4. **At most six sentences,** and no model call at all when the question is missing or
   outside 2–500 characters (`invalid_param`).
5. **At least one quoted passage,** and every quotation must be printed in the document —
   three words or more, compared against the page text with whitespace normalised. An
   answer that quotes nothing, or quotes a run that is not there, is refused: the quote is
   what ties the sentence to the page.
6. **No invented number or month.** The sentences around the quote may paraphrase, so they
   are held to the document's numbers and dates and its script, not to a verbatim run.
7. **A refusal is an answer.** The exact line `The document does not say.` passes as it
   stands, because it claims nothing; the section above shows the reply the prompt asks for.

`generate-quiz` adds (the answer is JSON, checked as data):

4. **The schema, exactly.** `{"cards":[{"question","answer","page","quote"}]}`, 3 to 50
   cards, and at most as many as were asked for (default 10). A field the shape does not
   name, or a missing one, fails the answer.
5. **Every card is a question** — it ends in `?` or `؟` — and no two cards ask the same
   question after normalising case and spacing.
6. **The quote is printed on the page the card names.** It is compared against that one
   page, not the whole file, so a run lifted from page 4 and labelled page 1 is refused
   even though the words exist in the document.
7. **The answer invents nothing:** no number or month the document lacks, in the
   document's script.

The rules are deliberately strict: they guard against fabrication, not style. A model
that paraphrases everything without leaving a verbatim run is refused rather than
shipped, and that is a known product limit of this version, not a bug in it. What cannot
be measured without a second model — whether a risk is material, whether a document is
genuinely forged — is not checked here and is not claimed anywhere in the product; the
forgery report says so in its own disclaimer field.

`compare-contracts` and `smart-split-content` (batch 6) are paid work the same way: the
contract marks both `tier: "pro"`, no browser resolver hands either to a local engine, and
with no Pro endpoint configured the gate refuses them as `pro_unavailable` before any page
is read. The engine code exists so the Pro pool has one implementation to call.

- `compare-contracts` takes two to five files, carries all of them in one labelled prompt
  (`Document 1 — name`, `Document 2 — name`, …), and answers in one JSON report:
  `{"differences":[{"document","quote","topic"}]}`. Each difference must quote the
  document it names, the quote must be printed there word for word, the topic must state
  no number or date the documents lack, and at least one difference is required — a
  comparison that names nothing is refused, not shipped as "identical".
- `smart-split-content` takes one file and answers in one JSON plan:
  `{"parts":[{"title","from","to","quote"}]}`, 2 to 20 parts. The parts must cover the
  document from page 1 to the last page with no page in two parts and none skipped; each
  part quotes a run printed on its first page, and the title states no number or date the
  document lacks. A plan that drops pages is refused whole, because a split that passes
  off part of a document as the whole is worse than no split.
- A comparison caps the documents' combined text at 24,000 characters
  (`MAX_COMPARE_CHARS`) and 12,000 per document; a document is never cut to fit, the run
  is refused. The split keeps the shared caps (20 pages, 12,000 characters) with a
  4,000-token output budget (`MAX_SPLIT_TOKENS`).

`fill-form` and `translate-layout` (batch 7) are paid the same way, and with
`edit-text-ai` (the edit-text batch) every AI capability the contract declares has an
implementation:

- `fill-form` takes one form and a `fields` record of names and values. The model never
  writes a value: its one job is to place each field the person named, returning
  `{"fields":[{"name","page","label"}]}` where `label` is the printed words next to the
  field. Every requested name must be placed exactly once, a label must be printed on the
  page it names (a one- or two-word rule of its own, since form labels are short), and a
  field the plan could not place is refused rather than filled blind. The report carries
  the person's own values against verified labels.
- `translate-layout` takes one document and a `targetLanguage` tag. The model returns
  `{"blocks":[{"page","quote","translation"}]}`; every block quotes a run printed on the
  page it names, every page with text must carry at least one block, and every number in a
  translation must be printed on that page. The sentence checks that guard a summary do not
  fit a translation (another script, translated month names), so numbers are the rule kept.
  No layout-preserving PDF renderer is built, so the contract declares `json` output for
  this capability; rendering the translated PDF is a later step, not a claim made here.
- `edit-text-ai` follows `docs/edit-text-decision.md`: one file plus an `instructions`
  string of 3-500 characters, where `edit-text` itself stays the free exact find-and-
  replace tool on the pdf engine. The model turns the sentence into
  `{"edits":[{"page","quote","replacement"}]}`; each quote must be printed on the page it
  names (three-word rule), the replacement must differ from the quote and stay within 200
  characters, the same run on the same page may be edited once, and a plan with no edit is
  refused. It also delivers `json` — no text renderer is built — with 1-40 edits and a
  4,000-token output budget (`MAX_EDIT_TOKENS`).
- `fill-form` keeps a 2,000-token output budget (`MAX_FORM_TOKENS`) with 1-40 fields,
  names up to 100 characters and values up to 200; `translate-layout` keeps 6,000
  (`MAX_TRANSLATE_TOKENS`) with at most 200 blocks.

## Limits of this batch

- The UI is not wired: no screen calls these capabilities yet, so in the app today a run
  fails with `model_not_available` until a host passes a consent hook and a generator.
- `chat-pdf`, `generate-quiz`, `compare-contracts`, `smart-split-content`, `fill-form`,
  `translate-layout` and `edit-text-ai` run through the same path but are paid: with no Pro endpoint
  they never start. Their tests prove the engine and the gate, not a live model.
- Five AI operations are implemented as reports — `summarize-contract`,
  `simplify-text`, `tailor-cv`, `contract-risks`, `forgery-signals` — two as row readers,
  `invoice-excel` and `bank-statement-excel`, two as table/redaction tasks,
  `extract-tables-ai` and `redact-ai`, two as paid answer/quiz tasks, `chat-pdf` and
  `generate-quiz`, and two as paid comparison/split tasks, `compare-contracts` and
  `smart-split-content`. The contract declares 15, so none remain without an
  implementation.
- A scanned PDF has no text layer, so it is refused; OCR it first (`ocr` is implemented).
- The page cap (20) and the text cap (12,000 characters) are constants in
  `aiEngine.ts`, shared by all sixteen tasks. The row tasks add two of their own: at most
  40 rows (`row_limit_exceeded`) and a 3,000-token output budget (`MAX_ROWS_TOKENS`);
  `extract-tables-ai` keeps 4,000 (`MAX_TABLES_TOKENS`) with 25 rows and 8 columns;
  `redact-ai` keeps 800 (`MAX_REDACTIONS_TOKENS`) with 100 phrases; `chat-pdf` keeps 400
  (`MAX_ANSWER_TOKENS`) and `generate-quiz` 6,000 (`MAX_QUIZ_TOKENS`). The five report
  tasks keep 300. A `pages` list or a closed `{from,to}` range makes a table run read
  exactly those pages; an open range is refused rather than guessed at.
- The column order of an extracted table is the model's reading of the page, not proved:
  the reader hands back text without its column lines, so a swapped or merged column cannot
  be detected here. What is proved is that every cell and every printed total exists on the
  named page and that a printed total equals its column's sum. Writing `.xlsx` is deferred;
  the result stays `json`, as for the row tasks.
- A redacted phrase must be a whole printed run. A phrase that shares one run with other
  text — for example a surname inside "Employee: Jordan Haddad" — is refused rather than
  widened, because widening would remove text nobody asked to remove. The same reason
  leaves repeated text in another run of the same page safe only when the model names it.
- Redaction covers the text layer and images that meet a rectangle. It cannot prove the
  rendered pixels are clean of every copy — an embedded image's own pixels, metadata or an
  annotation outside the rectangles are not examined — and it does not claim to.
- A row is matched field by field, not as one contiguous quote: a table's text layer comes
  out column by column, so a contiguous-quote rule would refuse correct rows. The cost is
  that a row is not proved to be one printed line.
- An amount printed in a debit or credit column without a minus sign is refused: the sign
  is part of the value and is not inferred. A date printed `04/01/2026` is accepted
  whether the document means 4 January or 1 April — the day and month are checked as a
  pair.
- Whether a row is booked correctly — the right account, the right tax treatment, a
  payment that actually cleared — cannot be measured here: it needs a ledger or a second
  model. The contract's output for both tasks is `json`; writing `.xlsx` is deferred, and
  `buildXlsx` in `src/core/engines/convertLib.ts` is the writer a later batch would reuse.
- A date written only in words ("last spring") is not detectable without a second model;
  month names and digits are checked. The reading level is enforced as average words per
  sentence, not as vocabulary difficulty.
- `forgery-signals` is a text-layer inconsistency scan by design. It cannot see image
  tampering, and its disclaimer is enforced verbatim by the verifier.
- Only the Node path is covered by tests. The browser path — Cache storage, the worker,
  and the progress callback — needs a UI binding before it can be exercised.
