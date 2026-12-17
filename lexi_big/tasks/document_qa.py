import re

from ..backend.base import GenerationRequest
from .chunking import plan_chunks
from .prompts import document_task_messages
from .results import TaskResult

_WORD = re.compile(r"[\w\u0600-\u06FF]{3,}")
_MAX_CHUNKS = 2


def _terms(text: str) -> set:
    return {word.lower() for word in _WORD.findall(text or "")}


def select_chunks(chunks, question: str, limit: int = _MAX_CHUNKS):
    """Pick the chunks that share the most words with the question; ties keep
    page order. When nothing matches, the first chunk is used."""
    wanted = _terms(question)
    scored = []
    for chunk in chunks:
        text = " ".join(piece["text"] for piece in chunk.pages).lower()
        score = sum(1 for term in wanted if term in text)
        scored.append((score, chunk.index, chunk))
    ranked = sorted(scored, key=lambda item: (-item[0], item[1]))
    matching = [item for item in ranked if item[0] > 0]
    if matching:
        picked = [item[2] for item in matching[:limit]]
    else:
        picked = [ranked[0][2]] if ranked else []
    picked.sort(key=lambda chunk: chunk.index)
    return picked


def build_request(prepared, config, pages, chunk_index: int, chunk_count: int) -> GenerationRequest:
    messages = document_task_messages(
        "document_qa", pages, prepared.user, prepared.instruction or ""
    )
    return GenerationRequest(
        messages=messages,
        max_tokens=prepared.max_tokens,
        temperature=config.temperature,
        task="document_qa",
        meta={
            "task": "document_qa",
            "pages": pages,
            "history_turns": len(prepared.history),
            "question": prepared.user,
            "chunk_index": chunk_index,
            "chunk_count": chunk_count,
        },
    )


def selected_pages(prepared, config) -> list:
    chunks = plan_chunks(prepared.pages, config.chunk_chars)
    selected = select_chunks(chunks, prepared.user + " " + (prepared.instruction or ""))
    pages = []
    for chunk in selected:
        pages.extend(chunk.pages)
    return pages


def run(prepared, backend, config) -> TaskResult:
    pages = selected_pages(prepared, config)
    request = build_request(prepared, config, pages, 0, max(1, len(pages)))
    prompt_chars = sum(len(m["content"]) for m in request.messages)
    result = backend.generate(request)
    return TaskResult(
        text=result.text.strip(),
        finish_reason=result.finish_reason,
        meta_usage={"promptChars": prompt_chars},
    )
