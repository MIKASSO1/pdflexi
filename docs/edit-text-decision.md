# Decision: where `edit-text` belongs

Status: decided and implemented. `edit-text` is the deterministic find-and-replace
tool described below and runs in the pdf engine. `edit-text-ai` is now built to this
decision: it is in `capabilities.json` as legacy id 42 and in the contract as
`engine: "ai"`, `tier: "pro"`, one file plus an `instructions` string of 3-500
characters. The capability count is 42. Because no text renderer is built, it
delivers a verified edit plan (`output: "json"`), not an edited PDF; rendering the
edited PDF is a later step.

## What each place says today

**`src/data/capabilities.json` (the catalogue the UI reads)**

- `id: "edit-text"`, `tier: "free"`, icon `text`.
- name: "Edit PDF text" / "تعديل نص داخل PDF".
- description: "Describe your text changes" — an instruction in natural language,
  not a form with two fields.
- prompt: "Help me replace text in my PDF while preserving its layout where
  possible."

**`src/core/capabilities/contract.mjs:24` (the order contract)**

```js
"edit-text": { engine: "pdf", op: "editText", output: "pdf", requiresAi: true,
  params: { files: {…1..1…}, instructions: { type: "text", min: 3, max: 500, required: true } } }
```

**The engines**

- `src/core/engines/pdfEngine.ts` has no `editText` in `OPS`, so the pdf engine
  answers `unsupported_op` for it today.
- There is no `aiEngine.ts` in the repository at all; `setup.ts` registers only
  `pdf` and `convert`. Every `engine: "ai"` capability is therefore unbound at
  runtime as well.
- `requiresAi` is declared but never read anywhere outside `contract.mjs`: no
  gate, no routing, no UI flag. It is a description, not a control.

## The contradiction, measured

Across all 41 bound capabilities the rule "engine is `ai` if and only if
`requiresAi` is true" holds everywhere except one:

```
bound capabilities: 41
engine=ai:          15   (all requiresAi: true)
requiresAi=true:    16
violations:         edit-text  engine=pdf  requiresAi=true
```

Whichever side is right, `edit-text` is the single entry that breaks it.

The same convention shows what the pdf engine's own capabilities look like: each
one takes a parameter it can act on deterministically — `redact-basic` takes
`rects`, `watermark` takes `text`, `rotate` takes `angle`. Its AI twin,
`redact-ai`, takes `files` (1..1) plus `instructions` with `min: 3, max: 500` —
the same `instructions` shape `edit-text` declares. So the capability as written
is an AI capability wearing a `pdf` engine binding. (`redact-ai` gained its
`files` field in batch 4, when it was implemented; `edit-text` still declares
none.)

## Decision

**One capability, two tools — split it.** `edit-text` stays in the `pdf` engine as
deterministic find-and-replace; the natural-language version moves to the `ai`
engine under its own id, following the `redact-basic` / `redact-ai` and
`extract-tables-basic` / `extract-tables-ai` pairs that already exist.

1. `edit-text` — engine `pdf`, op `editText`, `requiresAi: false`,
   `tier: "free"`, params: `files` (1..1) + `find` (text 1..200, required) +
   `replace` (text 1..200, required). It replaces exact strings it can locate in
   the text layer and reports every page where the string was not found; it never
   invents a match, never touches the input file, and writes a new PDF. An empty
   `replace` is refused as `invalid_param`: deleting text is its own explicit
   operation, never what an empty field means.
2. `edit-text-ai` — engine `ai`, op `editTextAi`, `requiresAi: true`,
   `tier: "pro"`, params: `files` (1..1) + `instructions` (text 3..500). It keeps
   today's copy ("Describe your text changes") and today's parameter, which is
   already the AI shape.

## Why this, and not the alternatives

- **Not "edit-text is just AI, move it all to `ai`".** The seven remaining PDF
  tools are the free, local, no-upload set; moving `edit-text` out would leave a
  hole in the free tier that the catalogue promises (`tier: "free"`), and its
  engine would still not exist.
- **Not "`requiresAi` was a typo, flip it to false".** That is a one-word change
  that leaves the capability still declaring `instructions` — an AI parameter an
  offline engine cannot honour, so the flag would be honest and the params would
  not.
- **Splitting** keeps both promises true: the free tool does only what it can do
  deterministically and says so, and the described-in-words tool is priced and
  routed as the AI feature it is. It also answers the acceptance question —
  `edit-text` is in the pdf engine because find-and-replace needs no model;
  `edit-text-ai` is in the ai engine because understanding a sentence does.

## What it costs, if approved

- One contract line changed (`edit-text` params), one line added (`edit-text-ai`),
  and a `capabilities.json` entry for the AI twin.
- The UI must read the new params: `find`/`replace` fields instead of a free-text
  box. That is UI wiring and is out of scope until it is asked for.
- Until the other AI capabilities gain an op, each answers `unavailable` from
  `runTicket` (the `ai` engine exists, but `supports()` is false for them); a
  capability it does support but cannot run — no model loaded — fails with
  `model_not_available`. Both are known, visible gaps rather than hidden ones.
