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
own machine, file never leaves the device, and only offered when the device
measures strong (8 GB memory and 8 cores, the floor Qwen 7B quantised needs).
A device that cannot be measured is left on the choice it made rather than being
downgraded on a guess.

## Serverless, not a fixed server

Pro scales to zero and is rented per request. Target: RunPod Serverless, Modal or
HF Inference Endpoints running Qwen 7B quantised behind a single HTTPS endpoint.

- Cold start of 20-30 seconds is expected; the router returns `wake: true` with
  `WAKE_MESSAGE` so the interface can show the wait instead of a blank spinner.
- Uploaded files are deleted right after the run, never used for training, and
  the interface must say so before the upload.
- Local mode is not a fallback for a sleeping server: both are Pro, and the
  router picks neither behind the user's back.

No provider account was opened and no endpoint exists yet. The router models the
wake budget; the deployment is a later step.

## Pricing proposal — not applied

Review Mode is planned as Pro only. Free keeps the 25 services and the greeter.
Distinct high-run services (contract risks, forgery detection, the Excel
outputs) are planned as separate Pro services rather than hidden inside one
request. None of this is in the catalogue or in any plan table: adopting it means
a `tier` change in `src/data/capabilities.json` and a pricing edit, both still to
be decided.
