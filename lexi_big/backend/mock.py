"""Deterministic backend for tests and local proofs. It loads no weights, reads
no files and never claims to be a model: its replies say so, and it never
produces a table cell or a number it was not given."""

import re
import time
from typing import Iterator

from . import BackendBusy, BackendUnavailable
from .base import (
    Backend,
    GenerationRequest,
    GenerationResult,
    StreamChunk,
)

_SENTENCE_END = re.compile(r"[.!?؟\n]")
_WORD = re.compile(r"(\S+\s*)")
_TOKEN_TERM = re.compile(r"[\w\u0600-\u06FF]{3,}")


def _first_sentence(text: str, limit: int = 80) -> str:
    flat = " ".join(text.split())
    match = _SENTENCE_END.search(flat)
    piece = flat[: match.start() + 1] if match else flat
    if len(piece) > limit:
        piece = piece[: limit - 1].rstrip() + "…"
    return piece


def _terms(text: str) -> set:
    return {word.lower() for word in _TOKEN_TERM.findall(text or "")}


class MockBackend(Backend):
    name = "mock"
    model_provider = "mock"
    status = "mock"

    def __init__(self, delay_ms: int = 0):
        self.delay_ms = max(0, int(delay_ms))

    def _reply(self, request: GenerationRequest) -> str:
        meta = request.meta or {}
        task = request.task
        pages = meta.get("pages") or []
        if task == "chat":
            doc = ""
            if pages:
                count = len({p["page"] for p in pages})
                doc = f" Document attached: {count} page(s)."
            turns = meta.get("history_turns", 0)
            return (
                f"Mock reply (no model loaded): received your message with "
                f"{turns} earlier turn(s).{doc}"
            )
        if task == "summarize":
            parts = []
            for page in pages:
                snippet = _first_sentence(page.get("text", ""))
                if snippet:
                    parts.append(f"[page {page['page']}] {snippet}")
                else:
                    parts.append(f"[page {page['page']}] (empty page)")
            return "Mock summary (no model loaded): " + " ".join(parts)
        if task == "extract_tables":
            return "Mock extraction (no model loaded): no table cells were read."
        if task == "document_qa":
            question_terms = _terms(meta.get("question", ""))
            for page in pages:
                text = page.get("text", "")
                lowered = text.lower()
                for term in sorted(question_terms):
                    if term in lowered:
                        snippet = _sentence_with(text, term)
                        return (
                            f"Mock answer (no model loaded): [page {page['page']}] "
                            f"{snippet}"
                        )
            return (
                "Mock answer (no model loaded): the document does not mention that."
            )
        raise BackendUnavailable("the mock backend does not know this task")

    def generate(self, request: GenerationRequest) -> GenerationResult:
        if self.delay_ms:
            time.sleep(self.delay_ms / 1000.0)
        text = self._reply(request)
        return GenerationResult(
            text=text,
            finish_reason="stop",
            usage={"completionChars": len(text)},
        )

    def stream(self, request: GenerationRequest) -> Iterator[StreamChunk]:
        text = self._reply(request)
        pieces = _WORD.findall(text) or [text]
        if self.delay_ms:
            time.sleep(self.delay_ms / 1000.0)
        for piece in pieces:
            yield StreamChunk(text=piece)
        yield StreamChunk(
            done=True,
            finish_reason="stop",
            usage={"completionChars": len(text)},
        )


def _sentence_with(text: str, term: str) -> str:
    for sentence in re.split(r"(?<=[.!?؟])\s+|\n+", text):
        if term in sentence.lower():
            return _first_sentence(sentence, limit=120)
    return _first_sentence(text, limit=120)
