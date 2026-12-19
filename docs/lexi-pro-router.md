# Lexi / Pro router

Step 1 of the Lexi / Pro phase: the decision only. No Pro server was built or
rented, and no price, plan or catalogue tier changed.

`src/core/router/lexiRouter.ts` answers one question for every request: which
model runs it, where, and whether it is billable. It is pure — callers pass the
state they hold (plan, credits, mode, device tier, server state, verification
outcome) and get a decision plus the sentence to show.

## The two models

- **Mini (Lexi)** — Qwen 2.5 1.5B, runs in the browser. The permanent greeter on
  the 25 `tier: "free"` services in `src/data/capabilities.json`. Free for
  everyone, on every device, in every mode, always.
- **Pro** — Qwen 7B quantised. Only ever reached for the 16 `tier: "pro"`
  services, on a Pro account, with credits left, and never when a result failed
  its verifier.

The tier is read from the catalogue, not retyped, so a new Pro service is routed
correctly the day it is added.

## Decision order

| #   | Condition                      | Decision                                                               |
| --- | ------------------------------ | ---------------------------------------------------------------------- |
| 1   | id not in the catalogue        | refuse `unknown_capability`                                            |
| 2   | `verification: "failed"`       | refuse `verification_failed`                                           |
| 3   | tier `free`                    | run Mini in the browser, `charge: false`                               |
| 4   | plan not `pro`                 | refuse `upgrade_required`                                              |
| 5   | `credits <= 0`                 | refuse `out_of_credits`                                                |
| 6   | mode `local` and device `weak` | refuse `device_too_weak`                                               |
| 7   | mode `local`                   | run Pro on the device, `charge: true`                                  |
| 8   | mode `server`                  | run Pro in the cloud, `charge: true`; `wake` when the server is asleep |

Two invariants the tests pin over the whole catalogue:

- No refusal ever carries `charge: true`.
- `charge` is true only for a Pro run on a Pro account, for a paid service.

`charge: true` means _billable on delivery_. Nothing is charged until a verified
result is handed over, so a failed run — including a Pro server that never wakes —
costs the user nothing.

## Modes

`server` = the serverless Pro pool, for any device. `local` = Pro on the user's
own machine, file never leaves the device. Local mode never calls Lexi Big on
the server: chat stays on Lexi Small, and Pro tasks use the Large Local device
gate. The owner test unlock (validated server-side) bypasses only the plan and
credit refusals for `chat-pdf` and the three document tasks in Server mode;
availability, device and duplicate checks still apply.

Device tiers, measured from `navigator.deviceMemory` and `hardwareConcurrency`:

| Tier       | Measured as                 | Local mode                                                                    |
| ---------- | --------------------------- | ----------------------------------------------------------------------------- |
| strong     | 16 GB and 8 cores, or more  | runs on the device                                                            |
| borderline | 8-16 GB with 8 cores        | runs, warns it may be slow, offers Switch to Server                           |
| weak       | under 8 GB or under 8 cores | refused `device_too_weak`, Switch to Server only                              |
| unknown    | browser hides the value     | never strong, picker starts on Server; Local is allowed with the same warning |

16 GB is the strong floor because Qwen 7B quantised needs the headroom next to
the browser tab; 8 GB is only the floor at which it starts at all.

## The run gate

`src/core/router/runGate.ts` is the only door to a run, and
`runCapability()` in `src/core/engines/setup.ts` goes through it before any
engine is loaded. It adds the facts the router cannot know:

- **Pro availability.** `src/core/engines/proEngine.ts` holds the endpoint. No
  endpoint is configured in this build, so every paid request is refused as
  `pro_unavailable`, delivered nothing, charged nothing.
- **No local answer for a paid service.** The browser run path resolves engines
  through `localResolveEngine()`, which returns `undefined` for every
  `tier: "pro"` capability. The Pro implementations still sit in the local
  engine for the future runtime, but no browser path can claim one: a paid
  request that somehow reached a run without the gate ends `unavailable` with
  no output rather than being answered by Mini.
- **Duplicates.** A second identical request while one is in flight is refused;
  the id is added on start and removed in `finally`.
- **Cancel.** `cancelRequest(id)` clears the in-flight entry and reports
  `charge: false`; the caller also aborts the `AbortSignal` handed to
  `runCapability()`, which returns `aborted` with no output and charges nothing.
  A signal already aborted before the engine loads does no work at all.

A run that ends `failed`, `unverified` or `aborted` delivers no bytes even when
the engine produced some: `runCapability()` returns `outputs: []` unless the run
is `ok`, so a result that failed its verifier is never handed to the caller.

`runMixedCapabilities()` splits one message into its free and paid parts before
anything runs. The free part is delivered whatever happens to the paid part; the
message says how many free parts were delivered and names every paid part that
was not, with its reason — `upgrade_required`, `pro_unavailable`,
`verification_failed` or the engine's own error. Nothing is charged for a paid
part that was not delivered.

## Privacy

What may leave the machine for a Pro run, and what may be logged, is exactly
`ProRunMetadata`: service id, page count, start time. Never file content, never
extracted text. The caller hands a copy of the bytes; the original is never
modified.

## Serverless, not a fixed server

Pro scales to zero and is rented per request. Target: a GPU host running
Qwen2.5-7B Instruct behind a single HTTPS endpoint, served by the Lexi Big
server in `lexi_big/` (`docs/DEPLOY.md`).

- Cold start of 20-30 seconds is expected; the router returns `wake: true` with
  `WAKE_MESSAGE` so the interface can show the wait instead of a blank spinner.
- Uploaded files are deleted right after the run, never used for training, and
  the interface must say so before the upload.
- Local mode is not a fallback for a sleeping server: both are Pro, and the
  router picks neither behind the user's back.

No provider account was opened by the agent and no key is stored anywhere. The
endpoint seam is wired, and pointing it at a deployment is the owner's one paste:

## The Lexi Big endpoint seam: platform proxy

- The browser calls the same-origin platform proxy `/api/lexi-big/{healthz,run,stream}`
  only. It never holds the Lexi Big URL or token; `VITE_LEXI_BIG_ENDPOINT_URL`
  and `configurePro()` are removed.
- The proxy (`server/lexiBigProxy.ts`, mounted by `api/lexi-big/[...path].ts` on
  Vercel and by the Vite dev/preview plugin) reads `LEXI_BIG_ENDPOINT_URL` and
  `LEXI_BIG_BEARER_TOKEN` server-side, validates the task and body size, adds
  the bearer header, streams `/stream`, cancels upstream on Stop/abort, and
  never logs prompts. See `docs/LEXI_BIG_PORTABILITY.md`.
- When the proxy reports not configured, `proAvailability()` is `unavailable`
  and every paid request and Lexi Big chat turn is refused with
  `pro_unavailable` — no charge, no delivery, no canned reply pretending to be a
  model.
- The gate test in `tests/lexi-big-endpoint.test.mjs` proves both sides: refused
  while the proxy is unconfigured, allowed through once health reports ok.

## The server: `lexi_big/` + `server.py` (deploy with `docs/DEPLOY.md`)

- `server.py` serves the **transformers** backend (Qwen2.5-7B Instruct) or fails
  fast with a clear message when it cannot start; `INFERENCE_BACKEND=mock` is
  explicit only for tests and local proofs. It answers `POST /run` and
  `POST /stream` (SSE `start`/`token`/`done`/`error`) with the contract body
  `{task, user, instruction?, document?, history?, maxTokens?}`, and
  `GET /healthz`. Tasks: `chat`, `summarize`, `extract_tables`, `document_qa`.
- Host adapters live in `lexi_big/providers/` (`local`, `private`, `render`,
  `runpod`, `kaggle`); the core never names a host.
- The reply `{text}` is exactly the shape `proEngine.ts` verifies; the client
  re-checks every quote against the pages, so a wrong answer is refused, not
  shown. Input is capped at 24,000 characters, temperature is 0, and stack
  traces never reach the client.

## Pricing proposal — not applied

Review Mode is planned as Pro only. Free keeps the 25 services and the greeter.
Distinct high-run services (contract risks, forgery detection, the Excel
outputs) are planned as separate Pro services rather than hidden inside one
request. None of this is in the catalogue or in any plan table: adopting it means
a `tier` change in `src/data/capabilities.json` and a pricing edit, both still to
be decided.
