# The Modal Starter server: one public CPU web endpoint that the PDFlexi browser
# app calls with plain HTTPS POST. The request and reply shapes mirror what
# `proEngine.ts` needs: { model, system, user, maxTokens } in, { text } out.
# All model calls go through ask_ai() in ai.py (the single AI seam), so the
# provider behind this endpoint is swappable without touching this contract.
# No token or key is written anywhere in this file: the Groq key lives only in
# a Modal secret on the server, and the endpoint URL is the only value the app
# needs. Run `modal deploy modal_app.py` (never `modal serve`) to get a
# persistent public URL. CPU only, scales to zero — no GPU and no payment
# method required.

import modal

from ai import AIError, ask_ai

APP_NAME = "pdflexi-pro"
DEFAULT_MODEL_ID = "groq"
MAX_INPUT_CHARS = 24_000  # mirrors MAX_COMPARE_CHARS in aiEngine.ts
DEFAULT_MAX_TOKENS = 4_000

app = modal.App(APP_NAME)

# Modal runs image build steps in order and refuses any build step that comes
# after an add_local_* call, so every add_local_* must stay last here.
image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "fastapi==0.115.*",
        "uvicorn[standard]==0.32.*",
    )
    .env({"AI_PROVIDER": "groq"})
    .add_local_python_source("ai")
)


@app.function(
    image=image,
    # Modal's Starter plan: bounded containers, scale to zero, no GPU.
    max_containers=4,
    scaledown_window=300,
    # required_keys=[] keeps `modal deploy` working before the secret exists;
    # the key itself is created in the Modal dashboard, never in this repo.
    secrets=[modal.Secret.from_name("pdflexi-groq", required_keys=[])],
)
@modal.concurrent(max_inputs=4)
@modal.asgi_app()
def serve():
    from fastapi import FastAPI, Request
    from fastapi.responses import JSONResponse

    web = FastAPI()

    @web.get("/healthz")
    async def healthz():
        return {"ok": True, "provider": "groq"}

    @web.post("/run")
    async def run(request: Request):
        try:
            payload = await request.json()
        except Exception:
            return JSONResponse({"error": "the body is not JSON"}, status_code=400)
        if not isinstance(payload, dict):
            return JSONResponse({"error": "the body is not an object"}, status_code=400)

        system = payload.get("system") or ""
        user = payload.get("user") or ""
        max_tokens = int(payload.get("maxTokens") or DEFAULT_MAX_TOKENS)
        model_id = (payload.get("model") or {}).get("id", DEFAULT_MODEL_ID)
        history = payload.get("history") or []
        if not isinstance(system, str) or not isinstance(user, str):
            return JSONResponse({"error": "system and user must be text"}, status_code=400)
        # Conversation memory: past turns are text only, oldest first, each
        # {role: "user"|"assistant", content: str}. Anything malformed is
        # dropped, not rejected — a chat must not fail over its own memory.
        if not isinstance(history, list):
            history = []
        clean_history = []
        for turn in history[-12:]:
            if (
                isinstance(turn, dict)
                and turn.get("role") in ("user", "assistant")
                and isinstance(turn.get("content"), str)
            ):
                clean_history.append(
                    {"role": turn["role"], "content": turn["content"]}
                )
        total_chars = len(system) + len(user) + sum(
            len(turn["content"]) for turn in clean_history
        )
        if total_chars > MAX_INPUT_CHARS:
            return JSONResponse({"error": "input too long"}, status_code=400)

        messages = (
            [{"role": "system", "content": system}]
            + clean_history
            + [{"role": "user", "content": user}]
        )
        try:
            text = ask_ai(messages, max_tokens=max_tokens)
        except AIError as error:
            return JSONResponse({"error": str(error)}, status_code=503)
        except Exception:
            # never leak a stack trace to the client
            return JSONResponse(
                {"error": "the model stopped before it answered"}, status_code=500
            )
        return {"text": text}

    return web
