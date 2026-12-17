from ..backend.base import GenerationRequest
from .chunking import plan_chunks
from .prompts import document_task_messages, system_message
from .results import TaskResult


def build_request(prepared, config, chunk) -> GenerationRequest:
    messages = document_task_messages(
        "summarize",
        chunk.pages,
        prepared.user or "Summarise this document.",
        prepared.instruction or "",
    )
    return GenerationRequest(
        messages=messages,
        max_tokens=prepared.max_tokens,
        temperature=config.temperature,
        task="summarize",
        meta={
            "task": "summarize",
            "pages": chunk.pages,
            "history_turns": 0,
            "question": "",
            "chunk_index": chunk.index,
            "chunk_count": 0,
        },
    )


def run(prepared, backend, config) -> TaskResult:
    chunks = plan_chunks(prepared.pages, config.chunk_chars)
    texts = []
    finish = "stop"
    prompt_chars = 0
    for chunk in chunks:
        request = build_request(prepared, config, chunk)
        request.meta["chunk_count"] = len(chunks)
        prompt_chars += sum(len(m["content"]) for m in request.messages)
        result = backend.generate(request)
        texts.append(result.text.strip())
        if result.finish_reason == "length":
            finish = "length"
    # Skeleton behaviour: one summary per chunk, joined in page order. Each
    # part keeps its own [page N] references; a later step may add a combine pass.
    text = "\n\n".join(part for part in texts if part)
    return TaskResult(text=text, finish_reason=finish, meta_usage={"promptChars": prompt_chars})


def system_prompt() -> dict:
    return system_message("summarize")
