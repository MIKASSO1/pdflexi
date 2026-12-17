# Deploying Lexi Big

Lexi Big is the portable document-AI core in `lexi_big/`. One code base runs on
every host; only `HOST_PROVIDER` (a thin adapter in `lexi_big/providers/`) and the
environment change between hosts. Model code never knows the host, and the
browser only ever knows the endpoint URL.

## What runs today (A2)

- `INFERENCE_BACKEND=transformers` runs `Qwen/Qwen2.5-7B-Instruct` (or
  `MODEL_PATH`) through a lazy backend: torch, transformers and bitsandbytes are
  imported only when the model loads, so core and mock tests never import them.
  The backend loads weights in the background; `/healthz` reports `loading`
  until ready, and `/run` and `/stream` answer `model_loading` or
  `model_unavailable` with clear errors while it is not ready. One generation
  runs at a time; a second concurrent request gets `model_busy`. Every request
  is shaped by the tokenizer chat template from the server-owned Lexi Big
  system prompt plus the validated history; the backend is stateless. Device and
  quantization are validated at config time (`4bit`/`8bit` need CUDA), and no
  prompt or document text is logged.
- `INFERENCE_BACKEND=transformers` is the image and production default. If the
  Qwen dependencies are missing, startup fails fast with a clear message naming
  `requirements-transformers.txt` instead of silently serving anything else.
- `INFERENCE_BACKEND=mock` must be passed explicitly. It is deterministic, loads
  no weights, says so in every reply and in `/healthz` (`"status":"mock"`), and
  is for tests and local proofs only.
- Dependencies are pinned per target: `requirements-transformers.txt` (torch,
  transformers, accelerate, safetensors) for Docker/own server,
  `requirements-transformers-kaggle.txt` (same minus torch, because Kaggle
  ships a CUDA-matched torch) for the Kaggle notebook, and
  `requirements-quantization.txt` (bitsandbytes) only for 4bit/8bit. None are
  installed by the default image, and no weights are in git or CI.
- Host adapters present: `local`, `private` (own Docker/server), `render`,
  `kaggle` (notebook lab), `runpod` (pod). Each is a thin file with default env
  values and the entry call; host SDKs are imported lazily inside functions.

## Host matrix

| Host                        | `HOST_PROVIDER` | Role                                       | Model cache                                                                                           | Notes                                                                                                                               |
| --------------------------- | --------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Kaggle notebook             | `kaggle`        | Lab: owner-only live chat and measurements | `/kaggle/temp/lexi_big_cache`                                                                         | Not a site server. No public URL, no tunnel, no users outside the session. Evidence under `/kaggle/working/lexi_big_evidence` only. |
| Local dev                   | `local`         | Development and `mock` proofs              | `.lexi_big_cache`                                                                                     | Binds loopback `127.0.0.1`.                                                                                                         |
| Private Docker / own server | `private`       | Permanent server candidate                 | `/models/lexi_big`                                                                                    | Binds `0.0.0.0:8000`, weights mounted, non-root image.                                                                              |
| Render                      | `render`        | Hosted web service                         | `/var/lexi_big_cache` (persistent disk)                                                               | `PORT` from Render, `CORS_ORIGINS` limited to the site origin.                                                                      |
| RunPod pod                  | `runpod`        | GPU pod candidate                          | `/workspace/lexi_big_cache`, or `$RUNPOD_VOLUME_PATH/lexi_big_cache` when a network volume is mounted | Binds `0.0.0.0:8000`.                                                                                                               |

Kaggle is a lab for the owner inside one notebook session, not a site server:
the website never points at it, and nothing in `src/` knows about it. Moving to
a permanent server later (private Docker, Render or RunPod) changes only the
environment on that host (`HOST_PROVIDER`, `MODEL_CACHE_DIR`, `CORS_ORIGINS`,
`LEXI_BIG_API_TOKEN`) and the endpoint URL the site is configured with; the
request contract and `lexi_big/` core stay the same.

### Kaggle lab notebook

`notebooks/lexi_big_kaggle.ipynb` (cleared outputs, no secrets, no public
share) clones this repository at the `REPO_REF` variable, installs
`requirements-transformers-kaggle.txt` without reinstalling torch, configures
via the `kaggle` adapter and runs the same `LexiBigService`/Qwen backend. It
gives owner-only streaming chat with history and clear-history/stop controls
(Gradio with `share=False`, or a terminal fallback), PDF upload or pasted text
with page count and extracted-text preview, document questions, summarize and
extract-tables actions, and the fixed measurement tests (Darija, Fusha,
follow-up memory, PDF summary, table extraction, document question) that save
inputs, outputs, model load time, GPU memory, time to first token and
tokens/second under `/kaggle/working/lexi_big_evidence`. Use a GPU T4 x2
runtime with Internet enabled, and stop the session when done. Quality, speed
and memory numbers are not claimed here; the notebook measures them per run.

## Contract

Base URL is whatever URL the host gives you; there is no path prefix.

| Route      | Method | Purpose                                                  |
| ---------- | ------ | -------------------------------------------------------- |
| `/healthz` | GET    | `{ok, status, backend, modelProvider}`; never needs auth |
| `/run`     | POST   | one JSON request, one JSON reply                         |
| `/stream`  | POST   | same payload, Server-Sent Events                         |

Request body (`Content-Type: application/json`):

```json
{
  "task": "chat | summarize | extract_tables | document_qa",
  "user": "the user's message or question (required, non-empty)",
  "instruction": "optional extra guidance",
  "document": { "text": "..." },
  "history": [{ "role": "user", "content": "..." }],
  "maxTokens": 512
}
```

- `document` is either `{"text": "..."}` (treated as page 1) or
  `{"pages": [{"page": 1, "text": "..."}]}` — never both, no duplicate page
  numbers, no empty page text. Document tasks need it; `chat` may include it.
- `history` is optional. Malformed turns (not an object, role other than
  `user`/`assistant`, missing or blank content) are dropped, then only the last
  `HISTORY_LIMIT` turns are kept. Kept history counts toward the character cap.
- `maxTokens` is capped by `MAX_TOKENS`; a larger value is lowered, never raised.
- `user`, `instruction`, kept history and document together must fit
  `INPUT_LIMIT_CHARS`, otherwise `document_too_large`.
- The client cannot set the model, model path, GPU, device, temperature, seed
  or system prompt: any such field is rejected as `invalid_request` (unknown
  fields are rejected too).

Success reply (HTTP 200):

```json
{
  "ok": true,
  "task": "summarize",
  "text": "...",
  "data": { "tables": [{ "page": 1, "rows": [["a", "b"]] }] },
  "markdown": "...",
  "usage": {
    "promptChars": 0,
    "completionChars": 0,
    "chunks": 1,
    "historyTurns": 0
  },
  "finishReason": "stop"
}
```

`data` is present for `extract_tables` and `markdown` for `extract_tables`;
`usage` exists for accounting only. Tables returned by `extract_tables` are
parsed from the model's Markdown output, cells verbatim; a missing cell is
never filled in.

Error reply:

```json
{ "ok": false, "error": { "code": "invalid_request", "message": "..." } }
```

| Code                 | HTTP | Meaning                                                      |
| -------------------- | ---- | ------------------------------------------------------------ |
| `invalid_request`    | 400  | bad JSON, missing/unknown/server-owned field, bad shape      |
| `unsupported_task`   | 400  | task not in the four tasks                                   |
| `unauthorized`       | 401  | a token is configured and the bearer token is missing/wrong  |
| `document_too_large` | 413  | input over `INPUT_LIMIT_CHARS` or body over `MAX_BODY_BYTES` |
| `model_busy`         | 503  | one generation is already running                            |
| `model_loading`      | 503  | weights still loading (transformers backend)                 |
| `model_unavailable`  | 503  | backend failed; no stack trace ever reaches the client       |

Streaming (`/stream`): on success HTTP 200 `text/event-stream` with events

```
event: start
data: {"task":"chat"}

event: token
data: {"text":"Mock "}

event: done
data: {"ok":true,"task":"chat","text":"...","usage":{...},"finishReason":"stop"}
```

On a runtime failure after the stream opened: `event: error` with the error
object above. Validation errors and `model_busy` are returned as normal JSON
before the stream opens.

## Environment

Every setting is an environment variable; see `.env.example` for the full list
with defaults. Validation fails fast at startup with every problem listed.

| Variable                    | Default                     | Notes                                          |
| --------------------------- | --------------------------- | ---------------------------------------------- |
| `HOST_PROVIDER`             | `local`                     | adapter name in `lexi_big/providers/`          |
| `INFERENCE_BACKEND`         | `transformers` in image     | explicit `mock` for tests; fail-fast otherwise |
| `MODEL_NAME` / `MODEL_PATH` | Qwen2.5-7B-Instruct / empty | server-side only                               |
| `MODEL_CACHE_DIR`           | adapter default             | weights location; never baked in the image     |
| `DEVICE`, `QUANTIZATION`    | `auto`, `none`              | `auto/cpu/cuda/mps`, `none/8bit/4bit`          |
| `MAX_TOKENS`, `TEMPERATURE` | `1024`, `0.2`               | generation limits                              |
| `HISTORY_LIMIT`             | `12`                        | user+assistant turns kept                      |
| `INPUT_LIMIT_CHARS`         | `24000`                     | shared character cap                           |
| `CHUNK_CHARS`               | `8000`                      | page-preserving chunk size                     |
| `MAX_BODY_BYTES`            | `1000000`                   | request body cap                               |
| `HOST`, `PORT`              | adapter default             | bind address                                   |
| `CORS_ORIGINS`              | empty (no CORS)             | comma-separated origins                        |
| `LEXI_BIG_API_TOKEN`        | empty (auth off)            | bearer token; compared in constant time        |
| `OUTPUT_DIR`                | adapter default             | temporary files; cleaned after use             |
| `LOG_LEVEL`                 | `info`                      | document content and prompts are never logged  |
| `MOCK_DELAY_MS`             | `0`                         | mock backend only: delay per call              |

## Local run

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements-server.txt
HOST_PROVIDER=local INFERENCE_BACKEND=mock PORT=8000 python server.py
curl -s http://127.0.0.1:8000/healthz
curl -s -X POST http://127.0.0.1:8000/run -H 'Content-Type: application/json' \
  -d '{"task":"chat","user":"hello"}'
```

Enable a token locally with `LEXI_BIG_API_TOKEN=<value>` in the environment and
send `Authorization: Bearer <value>` on `/run` and `/stream`.

## Docker (own server: `HOST_PROVIDER=private`)

```bash
docker build -t lexi-big .
docker run --rm -p 8000:8000 lexi-big
# mock backend must be explicit:
# docker run --rm -p 8000:8000 -e INFERENCE_BACKEND=mock lexi-big
# with a mounted weights volume and token later:
# docker run --rm -p 8000:8000 -v /srv/lexi_big_models:/models/lexi_big \
#   -e LEXI_BIG_API_TOKEN="$TOKEN" lexi-big
# with Qwen backend dependencies and a mounted weights volume:
# docker build -t lexi-big --build-arg BACKEND_REQUIREMENTS=requirements-transformers.txt .
# docker run --rm -p 8000:8000 -e HOST_PROVIDER=private INFERENCE_BACKEND=transformers \
#   -v /srv/lexi_big_models:/models/lexi_big lexi-big
# quantized (4bit/8bit) needs CUDA and BACKEND_REQUIREMENTS=requirements-quantization.txt as well.
```

The image runs as non-root user `lexi`, contains no weights and no secrets,
and reports its health through `/healthz`. The smoke test is
`scripts/docker-smoke.sh` (build, run with explicit `INFERENCE_BACKEND=mock`,
`/healthz`, one `/run`, non-root check, no weights, plus a check that the image
fails fast when no backend environment is passed). It is part of CI; where Docker is not available it is not run.

## Render (`HOST_PROVIDER=render`)

Push the image or point a Render Web Service at this repository's Dockerfile,
set `HOST_PROVIDER=render`, `INFERENCE_BACKEND=transformers`,
the model settings, a persistent disk mounted at `/var/lexi_big_cache`,
`CORS_ORIGINS` to the site origin and `LEXI_BIG_API_TOKEN`. Render supplies
`PORT`; the adapter binds `0.0.0.0` with it.

## What the browser needs

Only the endpoint URL. Nothing in the site bundle carries model names, device
settings, temperatures or paths; those stay on this server.

## Not in A2 (unchanged on purpose)

- No site endpoint points to Kaggle; nothing in `src/` changes.
- No public URL or tunnel; Kaggle is used only inside the owner's session.
- No pricing, plans, account, card, training or fine-tuning.
- No model weights in git; no Qwen download in CI; GPU, speed and quality
  numbers are measured in the notebook by the owner, not claimed here.
