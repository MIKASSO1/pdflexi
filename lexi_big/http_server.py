"""HTTP adapter: FastAPI app exposing GET /healthz, POST /run, POST /stream.

This is where the transport rules live: bearer auth when LEXI_BIG_API_TOKEN is
set, CORS from CORS_ORIGINS, the request body size limit, and the single
generation lock that answers model_busy. The service below it knows nothing
about HTTP.
"""

import hmac
import json
import threading

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.concurrency import run_in_threadpool

from . import contract
from .config import Config
from .service import LexiBigService


def check_bearer(header: str | None, expected: str) -> bool:
    """Constant-time bearer token check. With no token configured, auth is off."""
    if not expected:
        return True
    if not header:
        return False
    scheme, _, supplied = header.partition(" ")
    if scheme.lower() != "bearer":
        return False
    supplied = supplied.strip()
    if not supplied:
        return False
    return hmac.compare_digest(supplied.encode("utf-8"), expected.encode("utf-8"))


def _error(code: str, message: str) -> JSONResponse:
    return JSONResponse(
        contract.error_response(code, message), status_code=contract.error_status(code)
    )


async def _read_json(request: Request, max_bytes: int):
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > max_bytes:
        return None, _error(
            "document_too_large",
            f"the request body is larger than {max_bytes} bytes",
        )
    buffer = bytearray()
    async for part in request.stream():
        buffer.extend(part)
        if len(buffer) > max_bytes:
            return None, _error(
                "document_too_large",
                f"the request body is larger than {max_bytes} bytes",
            )
    try:
        return json.loads(buffer.decode("utf-8")), None
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None, _error("invalid_request", "the request body is not valid JSON")


def create_app(config: Config, backend=None) -> FastAPI:
    service = LexiBigService(config, backend)
    generation_lock = threading.Lock()
    app = FastAPI(title="Lexi Big", docs_url=None, redoc_url=None, openapi_url=None)
    if config.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=list(config.cors_origins),
            allow_credentials=False,
            allow_methods=["GET", "POST"],
            allow_headers=["Authorization", "Content-Type"],
        )

    def _authorized(request: Request) -> bool:
        return check_bearer(request.headers.get("authorization"), config.api_token)

    @app.get("/healthz")
    async def healthz():
        return service.health()

    @app.post("/run")
    async def run(request: Request):
        if not _authorized(request):
            return _error("unauthorized", "a valid bearer token is required")
        payload, error = await _read_json(request, config.max_body_bytes)
        if error is not None:
            return error
        prepared, error_body = service.prepare(payload)
        if error_body is not None:
            code = error_body["error"]["code"]
            return JSONResponse(error_body, status_code=contract.error_status(code))
        if not generation_lock.acquire(blocking=False):
            return _error(
                "model_busy", "the model is answering another request; try again"
            )
        try:
            body = await run_in_threadpool(service.run_prepared, prepared)
        finally:
            generation_lock.release()
        status_code = 200 if body.get("ok") else contract.error_status(
            body["error"]["code"]
        )
        return JSONResponse(body, status_code=status_code)

    @app.post("/stream")
    async def stream(request: Request):
        if not _authorized(request):
            return _error("unauthorized", "a valid bearer token is required")
        payload, error = await _read_json(request, config.max_body_bytes)
        if error is not None:
            return error
        prepared, error_body = service.prepare(payload)
        if error_body is not None:
            code = error_body["error"]["code"]
            return JSONResponse(error_body, status_code=contract.error_status(code))
        if not generation_lock.acquire(blocking=False):
            return _error(
                "model_busy", "the model is answering another request; try again"
            )
        iterator = iter(service.stream_prepared(prepared))
        sentinel = object()

        async def events():
            try:
                while True:
                    item = await run_in_threadpool(next, iterator, sentinel)
                    if item is sentinel:
                        break
                    data = json.dumps(item["data"], ensure_ascii=False)
                    yield f"event: {item['event']}\ndata: {data}\n\n"
            finally:
                generation_lock.release()

        return StreamingResponse(
            events(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    return app


def serve(config: Config, backend=None) -> None:
    import uvicorn

    uvicorn.run(
        create_app(config, backend),
        host=config.host,
        port=config.port,
        log_level=config.log_level,
    )
