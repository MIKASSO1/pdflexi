"""The Lexi Big request and response contract.

One shape for every host:
  POST /run    {task, user, instruction?, document?, history?, maxTokens?}
               -> {ok: true, task, text, data?, markdown?, usage, finishReason}
               -> {ok: false, error: {code, message}}
  POST /stream same payload, Server-Sent Events (start, token, done, error)
  GET  /healthz {ok, status, backend, modelProvider}

The server owns the model, the model path, the device, the temperatures and the
system prompt. A client that sends any of those gets invalid_request.
"""

from typing import Any

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

TASKS = ("chat", "summarize", "extract_tables", "document_qa")
DOCUMENT_TASKS = ("summarize", "extract_tables", "document_qa")

ERROR_CODES = (
    "invalid_request",
    "document_too_large",
    "model_loading",
    "model_unavailable",
    "model_busy",
    "unsupported_task",
    "unauthorized",
)

ERROR_HTTP_STATUS = {
    "invalid_request": 400,
    "unsupported_task": 400,
    "unauthorized": 401,
    "document_too_large": 413,
    "model_busy": 503,
    "model_loading": 503,
    "model_unavailable": 503,
}

# Server-owned settings a client may never send. Unknown fields are rejected
# anyway; naming these gives a clearer message.
FORBIDDEN_CLIENT_FIELDS = frozenset(
    {
        "model",
        "model_name",
        "modelName",
        "model_path",
        "modelPath",
        "model_id",
        "gpu",
        "gpu_type",
        "device",
        "temperature",
        "top_p",
        "topP",
        "system",
        "system_prompt",
        "systemPrompt",
        "seed",
        "quantization",
        "backend",
        "inference_backend",
        "max_model_len",
        "stop",
        "api_token",
    }
)


def error_response(code: str, message: str) -> dict:
    return {"ok": False, "error": {"code": code, "message": message}}


def error_status(code: str) -> int:
    return ERROR_HTTP_STATUS.get(code, 500)


class DocumentPage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    page: int = Field(strict=True, ge=1, le=1000000)
    text: str


class Document(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str | None = None
    pages: list[DocumentPage] | None = None

    @model_validator(mode="after")
    def _one_shape(self):
        has_text = self.text is not None
        has_pages = self.pages is not None
        if has_text == has_pages:
            raise ValueError("document must contain exactly one of text or pages")
        if has_text and not self.text.strip():
            raise ValueError("document.text is empty")
        if has_pages:
            if len(self.pages) == 0:
                raise ValueError("document.pages is empty")
            numbers = [p.page for p in self.pages]
            if len(numbers) != len(set(numbers)):
                raise ValueError("document.pages has a duplicate page number")
            for item in self.pages:
                if not item.text.strip():
                    raise ValueError(f"document page {item.page} has no text")
        return self


class RunRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    task: str
    user: str
    instruction: str | None = None
    document: Document | None = None
    history: list[Any] | None = None
    maxTokens: int | None = Field(default=None, strict=True, ge=1)


def _describe_validation_error(exc: ValidationError) -> str:
    for err in exc.errors():
        loc = err.get("loc") or ()
        field = ".".join(str(part) for part in loc)
        err_type = err.get("type", "")
        if err_type == "extra_forbidden":
            root = str(loc[0]) if loc else ""
            if root in FORBIDDEN_CLIENT_FIELDS:
                return f"field {root!r} is server-owned and cannot be set by the client"
            return f"unknown field {root!r}"
        if err_type == "missing":
            return f"missing required field {field!r}"
        msg = err.get("msg", "is not valid")
        if field:
            return f"field {field!r} {msg}"
        return msg
    return "the request is not valid"


def parse_request(payload: Any) -> tuple[RunRequest | None, dict | None]:
    """Validate the payload. Returns (request, None) or (None, error response)."""
    if not isinstance(payload, dict):
        return None, error_response(
            "invalid_request", "the request body must be a JSON object"
        )
    task = payload.get("task")
    if not isinstance(task, str) or not task:
        if "task" not in payload:
            return None, error_response("invalid_request", "missing required field 'task'")
        return None, error_response(
            "unsupported_task",
            f"task must be one of {', '.join(TASKS)}",
        )
    if task not in TASKS:
        return None, error_response(
            "unsupported_task",
            f"task {task!r} is not supported; tasks are {', '.join(TASKS)}",
        )
    try:
        request = RunRequest.model_validate(payload)
    except ValidationError as exc:
        return None, error_response("invalid_request", _describe_validation_error(exc))
    if not request.user.strip():
        return None, error_response("invalid_request", "field 'user' is empty")
    if request.instruction is not None and not request.instruction.strip():
        return None, error_response(
            "invalid_request", "field 'instruction' is empty; omit it instead"
        )
    if task in DOCUMENT_TASKS and request.document is None:
        return None, error_response(
            "invalid_request", f"task {task!r} needs a document"
        )
    return request, None
