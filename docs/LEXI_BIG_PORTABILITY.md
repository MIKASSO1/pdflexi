# Lexi Big portability

How the site reaches Lexi Big today, how to point it at a different host, and
how the temporary Kaggle bridge works.

## One path: the platform proxy

```
browser ──same origin──▶ /api/lexi-big/{healthz,run,stream}   (platform)
                              │  reads LEXI_BIG_ENDPOINT_URL, LEXI_BIG_BEARER_TOKEN
                              ▼
                         Lexi Big server (/healthz, /run, /stream)
```

- The browser never holds the Lexi Big URL or bearer token and never reads
  `VITE_LEXI_BIG_ENDPOINT_URL` (removed). It calls `/api/lexi-big/*` only.
- The proxy lives in `server/lexiBigProxy.ts`; it is mounted:
  - on Vercel by `api/lexi-big/[...path].ts` (serverless function);
  - locally on the Vite dev and preview servers by `server/nodeProxy.ts`
    (plugin in `vite.config.ts`), so the same-origin route works in tests too.
- The proxy validates the task (`chat`, `summarize`, `extract_tables`,
  `document_qa`), rejects unknown fields (including any client-supplied model,
  system prompt or token), caps the body size, forwards `/run` and the `/stream`
  SSE stream, maps upstream failures to clean sentences, cancels the upstream
  request when the browser disconnects or the user presses Stop, and logs only
  route/method/status/task/duration — never headers, token or prompt text.

### Platform environment (server side only)

| Variable                        | Meaning                                                                                                                                                          |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LEXI_BIG_ENDPOINT_URL`         | Base URL of the Lexi Big server. Must be https; http is accepted only for loopback (`127.0.0.1` / `localhost`) for a local mock.                                 |
| `LEXI_BIG_BEARER_TOKEN`         | Token the proxy sends as `Authorization: Bearer …`. Empty is allowed for a mock server without a token. Placeholders like `{{vault.NAME}}` are treated as unset. |
| `LEXI_BIG_PROXY_MAX_BODY_BYTES` | Optional body cap, default `1000000`.                                                                                                                            |
| `LEXI_BIG_PROXY_TIMEOUT_MS`     | Optional time to first response, default `30000`.                                                                                                                |

Set these in Vercel (Project → Settings → Environment Variables) or in a local
`.env` file; `vite.config.ts` reads them on the server and never exposes them
to the client bundle. There is no `VITE_` Lexi Big variable anymore.

### Browser seam

`src/core/engines/proEngine.ts` talks to the proxy with the Lexi Big contract
body: `{task, user, instruction?, document?, history?, maxTokens?}`.

- `proHealth()` → `GET /api/lexi-big/healthz` → `ok` | `unconfigured` | `unreachable`,
  plus `loading` while the model is still loading.
- `proRun()` → `POST /api/lexi-big/run` (one answer).
- `proStream()` → `POST /api/lexi-big/stream`: SSE events `start`, `token`,
  `done`, `error`; `AbortSignal` cancels the request (the proxy cancels upstream).
- Error codes are one taxonomy in proxy, UI and tests: `small_unavailable`,
  `owner_locked`, `proxy_unconfigured`, `upstream_unreachable`,
  `upstream_rejected`, `upstream_timeout`. A bridge failure never shows as
  `small_unavailable`, and a Lexi Small reply never carries a bridge code.
  Owner-unlocked Server mode routes all chat (greetings and identity too) to
  Lexi Big via `/api/lexi-big`; Local mode keeps Small routing.
- Errors become clean sentences: not connected, unreachable, loading, busy,
  model unavailable, document too large, unsupported task, stopped.

### Lexi Big server environment

All read in `lexi_big/config.py` (validated, fail fast) — nothing about the
model or GPU is hardcoded in the browser:

| Variable             | Default                    | Notes                                                                                        |
| -------------------- | -------------------------- | -------------------------------------------------------------------------------------------- |
| `INFERENCE_BACKEND`  | `mock`                     | `transformers` for Qwen. The Dockerfile defaults to `transformers`.                          |
| `MODEL_NAME`         | `Qwen/Qwen2.5-7B-Instruct` | Hugging Face id.                                                                             |
| `MODEL_PATH`         | empty                      | Local weights directory; wins over `MODEL_NAME`.                                             |
| `MODEL_REVISION`     | empty                      | Commit/branch/tag passed to `from_pretrained`.                                               |
| `DTYPE`              | `auto`                     | `auto`, `bfloat16`, `float16`, `float32`.                                                    |
| `ADAPTER_PATH`       | empty                      | Optional PEFT/LoRA adapter directory; needs `peft` installed (fails fast with that message). |
| `QUANTIZATION`       | `none`                     | `none`, `8bit`, `4bit` (needs CUDA and `requirements-quantization.txt`).                     |
| `DEVICE`             | `auto`                     | `auto`, `cpu`, `cuda`, `mps`.                                                                |
| `LEXI_BIG_API_TOKEN` | empty                      | Bearer token the server requires on `/run` and `/stream`; `/healthz` stays open.             |

## Changing the host (server move / model swap)

1. Start the new Lexi Big server with the env above (same contract: `server.py`
   — `/healthz`, `/run`, `/stream`).
2. Set `LEXI_BIG_ENDPOINT_URL` and `LEXI_BIG_BEARER_TOKEN` on the platform.
3. Open `/api/lexi-big/healthz` on the deployed site: `{"ok":true,"configured":true,...}`.
4. No site rebuild or frontend change is needed — the browser only knows the
   same-origin proxy route.

## Temporary Kaggle bridge (owner-only, off by default)

The Kaggle notebook (`notebooks/lexi_big_kaggle.ipynb`) has a bridge section:
a markdown note, a settings cell with `ENABLE_TEMP_BRIDGE = False` (defines
`start_temp_bridge`, `stop_temp_bridge`, `rotate_temp_bridge_token`), and a
service-start cell that calls `start_temp_bridge()`. Nothing starts in a normal
notebook run — it prints "temporary bridge is disabled".

To test the site against a Kaggle session manually:

1. Set `LEXI_BIG_API_TOKEN` in the Kaggle session to a strong secret of your own
   (24+ characters; the bridge refuses to start without it), then set
   `ENABLE_TEMP_BRIDGE = True` and run the service-start cell. It installs
   `requirements-server.txt` and serves the same contract on `127.0.0.1:8000`
   only, with `MAX_TOKENS = 512` and `MAX_BODY_BYTES = 200000`. It stops by
   itself after `BRIDGE_LIFETIME_MINUTES` (30). Access logging is off and the log
   level is warning, so prompts and documents are never logged.
2. Start a tunnel yourself from the session (`cloudflared tunnel --url
http://127.0.0.1:8000`), then put the https URL in `LEXI_BIG_ENDPOINT_URL`
   and the token in `LEXI_BIG_BEARER_TOKEN` on the platform. The browser never
   sees either. Never add these to the permanent production environment and do
   not share the bridge with public users.
3. To rotate the token, call `rotate_temp_bridge_token()`; it generates a new
   random token, restarts the bridge if it was running, and the old token stops
   working immediately — update the platform secret right away. To stop, call
   `stop_temp_bridge()` or stop the session.
4. This is **temporary** for manual testing only. When done: stop the bridge,
   remove `LEXI_BIG_ENDPOINT_URL` / `LEXI_BIG_BEARER_TOKEN` from the platform,
   and set `ENABLE_TEMP_BRIDGE = False`.
5. Removal path: delete the three bridge cells from the notebook, or delete the
   whole notebook; the site does not depend on it. The regular Kaggle run
   (chat, document Q&A, measurements) does not use the bridge or any public URL.

## Owner test unlock (temporary, server-validated)

Production default is locked: with no `LEXI_BIG_OWNER_TEST_TOKEN` set, the
health response reports `ownerTestAvailable: false`, the "Owner test" action is
not shown and the normal Pro refusal ("This is a Pro service. Upgrade to Pro to
run it.") is unchanged.

`LEXI_BIG_OWNER_TEST_TOKEN` (server env only, minimum 24 characters, absent by
default) unlocks the Pro gate for Lexi Big chat and PDF Pro tasks for manual
owner testing. It is separate from `LEXI_BIG_BEARER_TOKEN`: the proxy keeps
sending the upstream bearer token, and the browser never sees either server
token. A shorter or placeholder value is ignored (owner test stays unavailable).

- The owner types the token in the site's "Owner test" panel (workspace
  composer). The browser sends it in the `X-Lexi-Big-Owner-Test` header to
  `/api/lexi-big/healthz`, `/run` and `/stream`.
- The proxy validates it server-side on every request with a constant-time
  compare. A wrong token gets `403 owner_locked` ("not accepted") before any
  upstream call, after a fixed 250 ms delay so guessing is slow.
  Env absent: `403 owner_locked` ("not enabled"). Health/status responses expose
  `ownerTestAvailable`, `ownerTestUnlocked`, the fixed `ownerTestMinLength`
  (24) and `ownerTestProblem` (`"missing"`, `"placeholder"`, `"too_short"` or
  `null`) — never the token or URL.
- Where the entry appears: the "Owner test" row is at the top of the workspace
  composer (`WorkspaceComposer.tsx`) whenever `ownerTestAvailable` or
  `ownerTestUnlocked` is true, before and after a document is queued or moved
  into the editing area; it does not depend on upload state and is never in
  Advanced Tools. The composer reads `GET /api/lexi-big/healthz` once when it
  mounts.
- Only after the server accepts the token does the browser relax the plan and
  credit refusals for `chat-pdf`, `summarize`, `document-qa` and
  `extract-tables`, so an owner account with zero credits can test; availability,
  device and duplicate-run gate checks still apply, and all proxy payload, token,
  timeout, cancellation, rate and error rules stay the same. No pricing or plan
  copy is added.
- Mode rule: **Local never calls Lexi Big on the server.** In Local mode chat
  stays on Lexi Small (currently the honest unavailable message), and document
  tasks use the Local Large device gate; when the Local Large chat runtime is not
  built, the UI says so and sends no proxy request. Owner-unlocked Server mode
  routes all chat to Lexi Big through `/api/lexi-big`.
- The token is kept in the tab's `sessionStorage` only (cleared when the tab
  closes or on "Clear"). Page load re-validates it on the server; if the server
  rotated or removed it, the unlock drops and the Pro gate locks again.

Owner runbook (local, exact):

1. Start the model server (mock for browser evidence, or the Kaggle bridge):
   `INFERENCE_BACKEND=mock LEXI_BIG_API_TOKEN=<24+ char upstream token>
HOST=127.0.0.1 PORT=18080 python3 server.py`
   The token is at least 24 characters; the server reads it from the
   environment and never logs it.
2. Start the site with the proxy env (server-side only):
   `LEXI_BIG_ENDPOINT_URL=http://127.0.0.1:18080
LEXI_BIG_BEARER_TOKEN=<same upstream token>
LEXI_BIG_OWNER_TEST_TOKEN=<24+ char owner token> npm run dev`
3. Open the site, open Workspace. Locked state: the Pro gate shows "This is a
   Pro service. Upgrade to Pro to run it." and the owner panel is hidden when
   `ownerTestAvailable` is false.
4. Click "Owner test", type the owner token, click "Unlock". A wrong token is
   rejected with `owner_locked`; the accepted state shows "Owner test unlocked".
5. With Server mode selected (works on a free account with 0 credits), send
   `hello` (greeting), a document question (QA), `summarize` and extract tables:
   each reaches the mock Lexi Big reply through `/api/lexi-big/stream`.
6. Select Local mode and send `hello`: it stays Lexi Small and returns
   `small_unavailable`; no `/api/lexi-big` request is made.
7. Click "Clear", stop the mock server, and unset the three env vars. Production
   keeps no owner token.
8. To rotate, change `LEXI_BIG_OWNER_TEST_TOKEN` on the server and restart;
   the old unlock is rejected on the next health read.

Vercel Preview steps (missing "Owner test" entry):

1. In Project Settings > Environment Variables, set `LEXI_BIG_ENDPOINT_URL`,
   `LEXI_BIG_BEARER_TOKEN` and `LEXI_BIG_OWNER_TEST_TOKEN` with the **Preview**
   scope ticked (an entry scoped only to Production or Development is absent
   from Preview). `LEXI_BIG_OWNER_TEST_TOKEN` must be at least 24 characters and
   must not be a `{{...}}` placeholder; otherwise it is ignored on purpose.
2. Redeploy the Preview branch from Deploys (editing env vars does not update
   an existing deployment).
3. Open the Preview with the branch deployment URL and check
   `/api/lexi-big/healthz` in the same browser session:
   - `ownerTestAvailable: true`, `ownerTestProblem: null` → the "Owner test"
     row shows at the top of the workspace composer (also before any upload).
   - `ownerTestAvailable: false` with `ownerTestProblem: "missing"` → the
     variable is not in Preview scope or the deployment predates it.
   - `ownerTestProblem: "placeholder"` or `"too_short"` → fix the value and
     redeploy.
   - `configured: false` → the endpoint URL or bearer token is missing/invalid
     for Preview; the owner panel stays hidden because the proxy cannot verify
     the token.
     An external `curl` to a protected Preview may get a Vercel 302 login page
     instead of JSON; this is deployment protection, not a proxy error, and does
     not affect the same-origin request from the Preview page.
4. Unlock in the Preview, run chat and PDF tasks, click "Clear", then remove the
   three Preview env vars and stop/rotate the bridge token. Production stays
   locked.

## Tests

- `tests/lexi-big-proxy.test.mjs` — proxy validation, task allowlist, body cap,
  secret header forwarding, error mapping, SSE forwarding, upstream cancellation,
  no prompt logging; plus a mock-upstream contract run of all four tasks.
- `tests/lexi-big-no-secret.test.mjs` — browser sources and the built bundle
  contain no token or server env name, and no `VITE_LEXI_BIG_*` usage.
- `tests/lexi-big-endpoint.test.mjs` — browser seam against the proxy route:
  health states, run/stream, cancellation, friendly errors, owner test unlock
  (server-accepted token, wrong token rejected, clear relocks).
- `tests/pdf-ai-pro-tasks.test.mjs` — document task classifier, task routing,
  mock contract summarize / document_qa / extract_tables with a PDF fixture.
- `tests/py/test_lexi_big_transformers.py` — server config seams (revision,
  dtype, adapter path, quantization, device).
