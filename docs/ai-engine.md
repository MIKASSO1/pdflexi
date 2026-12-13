# The ai engine

Status: batch 0 only. One operation is implemented — `summarize-contract` — and it is
the template everything else AI-facing will follow. The other fourteen AI capabilities
stay bound to `engine: "ai"` in the contract and answer `unavailable`, because
`aiEngine.supports()` returns false for every op but `summarize`.

## Where it runs

`src/core/engines/aiEngine.ts`, registered from `setup.ts` as a lazy chunk next to the
pdf, convert and ocr engines. It reads the PDF's text with `readPdfText` from
`src/core/engines/pdfEngine.ts` — the same pdf.js reader `pdf-to-json` uses — then hands
that text to a generator function.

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

Every refusal is a code and a sentence the user can act on. No partial output is ever
returned.

| Code                  | When                                                                     | The message says                                                                        |
| --------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `invalid_files`       | the order carries no `files[0].bytes`                                    | summarising needs one PDF                                                               |
| `unreadable_pdf`      | pdf.js cannot open it, it is password-protected, or it has no text layer | unlock it first, or OCR a scan first                                                    |
| `too_many_pages`      | the PDF has more than 20 pages                                           | both numbers, and that a summary of part of a document is not a summary of the document |
| `input_too_long`      | the text layer is longer than 12,000 characters                          | the measured length and the cap, and that the document is not cut to fit                |
| `model_not_available` | no generator and no consent, or the weights failed to load               | why, the model id, the size, and that the document is never uploaded                    |
| `input_mutated`       | the input buffer changed while the model was reading                     | the summary was thrown away                                                             |
| `unverified_output`   | the answer failed the checks below                                       | which sentence, and why                                                                 |
| `unsupported_op`      | an op this engine does not implement                                     | the op's name                                                                           |

`unverified_output` is an addition to the six codes the batch named: without it, a
fabricated summary would have to be either shipped or reported as a model failure, and
neither is true.

## What "verified" means here

`verifySummary` checks a summary against the document's own text, with no second model:

1. **Three to eight sentences.** Fewer than three is not a summary; more than eight is
   not short.
2. **Same script as the document.** A Latin answer to an Arabic document fails, so an
   untranslated or wrong-language answer cannot pass as a summary.
3. **A three-word quote per sentence.** Every sentence of three words or more must
   contain a run of three consecutive words that appears verbatim in the document.
   Shorter sentences must use only words the document contains.
4. **No invented numbers.** Every number in the answer must appear in the document.

The rule is deliberately strict: it guards against fabrication, not style. A model that
paraphrases everything without leaving a verbatim run is refused rather than shipped, and
that is a known product limit of this version, not a bug in it.

## Limits of this batch

- The UI is not wired: no screen calls the capability yet, so in the app today the run
  fails with `model_not_available` until a host passes a consent hook and a generator.
- Only `summarize` is implemented. The other fourteen AI capabilities are unchanged.
- A scanned PDF has no text layer, so it is refused; OCR it first (`ocr` is implemented).
- The page cap (20) and the text cap (12,000 characters) are constants in
  `aiEngine.ts`, measured against real documents rather than tuned per caller.
- Only the Node path is covered by tests. The browser path — Cache storage, the worker,
  and the progress callback — needs a UI binding before it can be exercised, and that is
  the next batch's problem.
