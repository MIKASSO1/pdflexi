"""The Lexi Big service: validation, limits, history rules, task dispatch and
the response shapes. Every host calls this same class."""

import logging
from dataclasses import dataclass, field
from typing import Any, Iterator, List, Optional

from . import contract
from .backend import BackendBusy, BackendLoading, BackendUnavailable, create_backend
from .backend.base import StreamChunk
from .config import Config
from .tasks import chat, document_qa, extract_tables, summarize
from .tasks.chunking import plan_chunks

log = logging.getLogger("lexi_big")


@dataclass
class PreparedRequest:
    task: str
    user: str
    instruction: str
    pages: List[dict] = field(default_factory=list)
    history: List[dict] = field(default_factory=list)
    max_tokens: int = 1024
    temperature: float = 0.2
    input_chars: int = 0
    dropped_history_turns: int = 0


def clean_history(raw: Any, limit: int) -> tuple:
    """Keep only well-formed user/assistant turns, then the most recent
    `limit` of them. Everything else is dropped, never forwarded."""
    if not isinstance(raw, list):
        return [], 0
    valid = []
    dropped = 0
    for turn in raw:
        if not isinstance(turn, dict):
            dropped += 1
            continue
        role = turn.get("role")
        content = turn.get("content")
        if not isinstance(role, str) or not isinstance(content, str):
            dropped += 1
            continue
        role = role.strip().lower()
        if role not in ("user", "assistant"):
            dropped += 1
            continue
        if not content.strip():
            dropped += 1
            continue
        valid.append({"role": role, "content": content})
    if limit <= 0:
        return [], dropped + len(valid)
    kept = valid[-limit:]
    return kept, dropped + (len(valid) - len(kept))


def normalize_pages(document) -> List[dict]:
    if document is None:
        return []
    if document.text is not None:
        return [{"page": 1, "text": document.text}]
    return [{"page": p.page, "text": p.text} for p in document.pages or []]


class LexiBigService:
    def __init__(self, config: Config, backend=None):
        self.config = config
        self.backend = backend if backend is not None else create_backend(config)

    # -- health -----------------------------------------------------------
    def health(self) -> dict:
        return {
            "ok": True,
            "status": self.backend.status,
            "backend": self.backend.name,
            "modelProvider": self.backend.model_provider,
        }

    # -- validation -------------------------------------------------------
    def prepare(self, payload: Any) -> tuple:
        request, error = contract.parse_request(payload)
        if error is not None:
            return None, error
        kept, dropped = clean_history(request.history, self.config.history_limit)
        pages = normalize_pages(request.document)
        instruction = request.instruction or ""
        user = request.user.strip()
        chars = (
            len(user)
            + len(instruction.strip())
            + sum(len(turn["content"]) for turn in kept)
            + sum(len(page["text"]) for page in pages)
        )
        if chars > self.config.input_limit_chars:
            return None, contract.error_response(
                "document_too_large",
                f"the request text is {chars} characters; the limit is "
                f"{self.config.input_limit_chars} characters",
            )
        max_tokens = request.maxTokens or self.config.max_tokens
        max_tokens = min(max_tokens, self.config.max_tokens)
        prepared = PreparedRequest(
            task=request.task,
            user=user,
            instruction=instruction.strip(),
            pages=pages,
            history=kept,
            max_tokens=max_tokens,
            temperature=self.config.temperature,
            input_chars=chars,
            dropped_history_turns=dropped,
        )
        return prepared, None

    # -- run --------------------------------------------------------------
    def _status_error(self) -> Optional[dict]:
        status = getattr(self.backend, "status", "ready")
        if status == "loading":
            return contract.error_response(
                "model_loading", "the model is still loading; try again shortly"
            )
        if status == "unavailable":
            return contract.error_response(
                "model_unavailable", "the model is not available right now"
            )
        return None

    def _handler(self, task: str):
        return {
            "chat": chat.run,
            "summarize": summarize.run,
            "extract_tables": extract_tables.run,
            "document_qa": document_qa.run,
        }[task]

    def run(self, payload: Any) -> dict:
        prepared, error = self.prepare(payload)
        if error is not None:
            return error
        return self.run_prepared(prepared)

    def run_prepared(self, prepared: PreparedRequest) -> dict:
        status_error = self._status_error()
        if status_error is not None:
            return status_error
        try:
            result = self._handler(prepared.task)(prepared, self.backend, self.config)
        except BackendBusy:
            return contract.error_response(
                "model_busy", "the model is answering another request; try again"
            )
        except BackendLoading:
            return contract.error_response(
                "model_loading", "the model is still loading; try again shortly"
            )
        except BackendUnavailable:
            return contract.error_response(
                "model_unavailable", "the model is not available right now"
            )
        except Exception as exc:  # never leak a stack trace to the client
            log.warning("lexi_big backend failure: %s", type(exc).__name__)
            return contract.error_response(
                "model_unavailable", "the model could not answer this request"
            )
        chunks = 1
        if prepared.task in ("summarize", "extract_tables"):
            chunks = len(plan_chunks(prepared.pages, self.config.chunk_chars))
        response = {
            "ok": True,
            "task": prepared.task,
            "text": result.text,
            "usage": result.usage(
                result.meta_usage.get("promptChars", 0),
                len(prepared.history),
                chunks,
            ),
            "finishReason": result.finish_reason,
        }
        if result.data is not None:
            response["data"] = result.data
        if result.markdown is not None:
            response["markdown"] = result.markdown
        return response

    # -- stream -----------------------------------------------------------
    def _stream_requests(self, prepared: PreparedRequest) -> Iterator[tuple]:
        """Yield (request, separator_before) for the task, one backend call at a time."""
        if prepared.task == "chat":
            yield chat.build_request(prepared, self.config), ""
            return
        if prepared.task == "document_qa":
            pages = document_qa.selected_pages(prepared, self.config)
            yield document_qa.build_request(prepared, self.config, pages, 0, max(1, len(pages))), ""
            return
        chunks = plan_chunks(prepared.pages, self.config.chunk_chars)
        for index, chunk in enumerate(chunks):
            if prepared.task == "summarize":
                request = summarize.build_request(prepared, self.config, chunk)
            else:
                request = extract_tables.build_request(prepared, self.config, chunk)
            request.meta["chunk_count"] = len(chunks)
            yield request, ("\n\n" if index else "")

    def stream_prepared(self, prepared: PreparedRequest) -> Iterator[dict]:
        yield {"event": "start", "data": {"task": prepared.task}}
        status_error = self._status_error()
        if status_error is not None:
            yield {"event": "error", "data": status_error}
            return
        pieces: List[str] = []
        prompt_chars = 0
        finish = "stop"
        calls = 0
        try:
            for request, separator in self._stream_requests(prepared):
                calls += 1
                prompt_chars += sum(len(m["content"]) for m in request.messages)
                if separator:
                    pieces.append(separator)
                    yield {"event": "token", "data": {"text": separator}}
                for chunk in self.backend.stream(request):
                    if chunk.text:
                        pieces.append(chunk.text)
                        yield {"event": "token", "data": {"text": chunk.text}}
                    if chunk.done:
                        if chunk.finish_reason == "length":
                            finish = "length"
                        break
        except BackendBusy:
            yield {
                "event": "error",
                "data": contract.error_response(
                    "model_busy", "the model is answering another request; try again"
                ),
            }
            return
        except BackendLoading:
            yield {
                "event": "error",
                "data": contract.error_response(
                    "model_loading", "the model is still loading; try again shortly"
                ),
            }
            return
        except BackendUnavailable:
            yield {
                "event": "error",
                "data": contract.error_response(
                    "model_unavailable", "the model is not available right now"
                ),
            }
            return
        except Exception as exc:
            log.warning("lexi_big stream failure: %s", type(exc).__name__)
            yield {
                "event": "error",
                "data": contract.error_response(
                    "model_unavailable", "the model could not answer this request"
                ),
            }
            return
        raw = "".join(pieces)
        text = raw.strip() if prepared.task in ("summarize", "extract_tables") else raw
        if prepared.task in ("summarize", "extract_tables") and calls > 1:
            text = "\n\n".join(part.strip() for part in raw.split("\n\n") if part.strip())
        response = {
            "ok": True,
            "task": prepared.task,
            "text": text,
            "usage": {
                "promptChars": prompt_chars,
                "completionChars": len(text),
                "chunks": calls,
                "historyTurns": len(prepared.history),
            },
            "finishReason": finish,
        }
        if prepared.task == "extract_tables":
            tables = extract_tables.parse_markdown_tables(text)
            response["data"] = {"tables": tables}
            response["markdown"] = text
        yield {"event": "done", "data": response}
