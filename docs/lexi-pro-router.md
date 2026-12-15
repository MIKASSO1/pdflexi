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
own machine, file never leaves the device.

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

Pro scales to zero and is rented per request. Target: RunPod Serverless, Modal or
HF Inference Endpoints running Qwen 7B quantised behind a single HTTPS endpoint.

- Cold start of 20-30 seconds is expected; the router returns `wake: true` with
  `WAKE_MESSAGE` so the interface can show the wait instead of a blank spinner.
- Uploaded files are deleted right after the run, never used for training, and
  the interface must say so before the upload.
- Local mode is not a fallback for a sleeping server: both are Pro, and the
  router picks neither behind the user's back.

No provider account was opened by the agent and no key is stored anywhere. The
Modal Starter seam is now wired, and pointing it at a deployment is the owner's
one paste:

## The Modal Starter seam (wired, awaiting the owner's URL)

- Env var: `VITE_MODAL_ENDPOINT_URL` (Vite build), or `MODAL_ENDPOINT_URL` for a
  non-Vite runner. Set it to the Modal web-endpoint URL at build time, or call
  `configurePro(url)` at runtime.
- What goes in it: only the public endpoint URL Modal gives you, such as
  `https://<workspace>--<app-name>-serve.modal.run`. That URL is not a secret.
- What never goes in code, the repo or chat: the Modal token. It stays
  server-side of that endpoint (Modal authenticates it); the app only ever
  speaks HTTPS to the URL.
- Until a valid `https://` URL is set, `proEndpoint()` returns null,
  `proAvailability()` is `unavailable`, and every paid request is refused with
  `pro_unavailable` — no charge, no delivery. A placeholder like
  `{{vault.NAME}}`, a non-https URL or junk is treated as unset.
- The gate test in `tests/modal-starter-seam.test.mjs` proves both sides: refused
  while unset, allowed through to the `pro` engine once configured.

## The server: `modal_app.py` + `ai.py` (in the repo root, deploy from your machine)

- `modal deploy modal_app.py` serves a **CPU-only** endpoint (scale to zero, no
  GPU, no payment method) behind `POST /run` with
  `{model:{id}, system, user, maxTokens}` and `{"text": "..."}` out, plus
  `GET /healthz`. The model work goes to Groq through `ai.py`, the single AI
  seam; the endpoint contract does not change when the provider does.
- Modal env: create a secret named **`pdflexi-groq`** in the Modal dashboard
  holding `GROQ_API_KEY` (and `AI_PROVIDER=groq`; it is also the image default).
  Never the key itself anywhere else.
- Vercel env: only `VITE_MODAL_ENDPOINT_URL` (Production + Preview), set to the
  public endpoint URL. No `GROQ_API_KEY` in Vercel, and never with a `VITE_`
  prefix.
- The reply `{text}` is exactly the shape `proEngine.ts` verifies; the client
  re-checks every quote against the pages, so a wrong answer is refused, not
  shown. Input is capped at 24,000 characters, temperature is 0, stack traces
  never reach the client, and a Groq 429 comes back as a clear error message.
- No token or key is in the files: Modal authenticates the deployment to your
  account, and the public URL is the only value the app needs.
- `modal deploy` (not `modal serve`) gives a persistent URL that survives
  restarts; `modal serve` is a dev tunnel that changes every run.

## Switching to our owned Qwen 7B later (2 steps, no site rebuild)

1. Set `AI_PROVIDER=local` and `LOCAL_MODEL_URL=<your Qwen 7B server URL>` in
   the Modal dashboard (replace the secret's vars) and redeploy
   `modal_app.py` — the `/run` contract and health check are unchanged.
2. Replace the Groq call inside `ai.py` (`_ask_local`) with the local POST;
   nothing else — no site code, no Vercel env, no rebuild — changes.

## Pricing proposal — not applied

Review Mode is planned as Pro only. Free keeps the 25 services and the greeter.
Distinct high-run services (contract risks, forgery detection, the Excel
outputs) are planned as separate Pro services rather than hidden inside one
request. None of this is in the catalogue or in any plan table: adopting it means
a `tier` change in `src/data/capabilities.json` and a pricing edit, both still to
be decided.
