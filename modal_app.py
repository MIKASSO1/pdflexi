# The Modal Starter server: serves Qwen2.5-7B-Instruct behind one public web
# endpoint that the PDFlexi browser app calls with plain HTTPS POST. The request
# and reply shapes mirror what `proEngine.ts` needs: { model, system, user,
# maxTokens } in, { text } out. No token or key is written anywhere in this file:
# Modal authenticates its own dashboard-deployed apps, and the endpoint URL is the
# only value the app needs. Run `modal deploy modal_app.py` (never `modal serve`)
# to get a persistent public URL.

import modal

# Qwen 7B Instruct on one A10G — the smallest pool tier that answers the sixteen
# capabilities' prompts with room for 6,000-token outputs.
APP_NAME = "pdflexi-pro"
MODEL_ID = "Qwen/Qwen2.5-7B-Instruct"
MAX_INPUT_CHARS = 24_000  # mirrors MAX_COMPARE_CHARS in aiEngine.ts
DEFAULT_MAX_TOKENS = 4_000

app = modal.App(APP_NAME)

image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "fastapi==0.115.*",
        "uvicorn[standard]==0.32.*",
        "vllm==0.6.*",
    )
    .env({"HF_HOME": "/cache"})
)

volume = modal.Volume.from_name("pdflexi-hf-cache", create_if_missing=True)


@app.cls(
    image=image,
    gpu="A10G",
    volumes={"/cache": volume},
    # Modal Starter keeps one container warm; a cold start downloads nothing after
    # the first run because the weights live in the volume.
    scaledown_window=300,
    concurrency_limit=4,
)
class Serve:
    @modal.enter()
    def load(self):
        from vllm import LLM

        self.llm = LLM(
            model=MODEL_ID,
            max_model_len=8192,
            gpu_memory_utilization=0.90,
        )
        self.tokenizer = self.llm.get_tokenizer()

    def _generate(self, payload: dict) -> dict:
        from vllm import SamplingParams

        system = payload.get("system") or ""
        user = payload.get("user") or ""
        max_tokens = int(payload.get("maxTokens") or DEFAULT_MAX_TOKENS)
        model_id = (payload.get("model") or {}).get("id", MODEL_ID)
        if model_id != MODEL_ID:
            return {"error": f"unknown model {model_id}"}
        if len(system) + len(user) > MAX_INPUT_CHARS:
            return {"error": "input too long"}

        prompt = self.tokenizer.apply_chat_template(
            [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            tokenize=False,
            add_generation_prompt=True,
        )
        params = SamplingParams(
            max_tokens=max_tokens,
            temperature=0.0,  # the client verifies every output; sampling adds noise
            stop=["<|im_end|>"],
        )
        [output] = self.llm.generate([prompt], params)
        choice = output.outputs[0]
        if choice.finish_reason != "stop":
            return {"error": f"the model stopped before it answered ({choice.finish_reason})"}
        return {"text": choice.text}

    @modal.web_server(port=8000, startup_timeout=600)
    def serve(self):
        import uvicorn
        from fastapi import FastAPI, Request
        from fastapi.responses import JSONResponse

        web = FastAPI()

        @web.get("/healthz")
        async def healthz():
            return {"ok": True, "model": MODEL_ID}

        @web.post("/run")
        async def run(request: Request):
            try:
                payload = await request.json()
            except Exception:
                return JSONResponse({"error": "the body is not JSON"}, status_code=400)
            if not isinstance(payload, dict):
                return JSONResponse(
                    {"error": "the body is not an object"}, status_code=400
                )
            try:
                return self._generate(payload)
            except Exception:
                # never leak a stack trace to the client
                return JSONResponse(
                    {"error": "the model stopped before it answered"}, status_code=500
                )

        uvicorn.run(web, host="0.0.0.0", port=8000, log_level="warning")
