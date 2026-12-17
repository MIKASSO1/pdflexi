import re

from ..backend.base import GenerationRequest
from .chunking import plan_chunks
from .prompts import document_task_messages
from .results import TaskResult

_PAGE_REF = re.compile(r"\[page\s+(\d+)\]", re.IGNORECASE)
_SEPARATOR_CELL = re.compile(r"^:?-{2,}:?$")


def _cells(line: str):
    inner = line.strip()
    if inner.startswith("|"):
        inner = inner[1:]
    if inner.endswith("|"):
        inner = inner[:-1]
    return [cell.strip() for cell in inner.split("|")]


def parse_markdown_tables(markdown: str) -> list:
    """Read Markdown tables from model text. Keeps rows verbatim; drops
    separator rows. Attaches the nearest [page N] reference above the table."""
    tables = []
    lines = markdown.splitlines()
    current = None
    last_page = None
    for index, line in enumerate(lines):
        ref = _PAGE_REF.search(line)
        if ref:
            last_page = int(ref.group(1))
        stripped = line.strip()
        if stripped.startswith("|") and stripped.count("|") >= 2:
            cells = _cells(stripped)
            if cells and all(_SEPARATOR_CELL.match(cell.replace(" ", "")) for cell in cells):
                continue
            if current is None:
                current = {"page": last_page, "rows": []}
                tables.append(current)
            current["rows"].append(cells)
        else:
            current = None
    return [table for table in tables if table["rows"]]


def build_request(prepared, config, chunk) -> GenerationRequest:
    messages = document_task_messages(
        "extract_tables",
        chunk.pages,
        prepared.user or "Extract the tables from this document.",
        prepared.instruction or "",
    )
    return GenerationRequest(
        messages=messages,
        max_tokens=prepared.max_tokens,
        temperature=config.temperature,
        task="extract_tables",
        meta={
            "task": "extract_tables",
            "pages": chunk.pages,
            "history_turns": 0,
            "question": "",
            "chunk_index": chunk.index,
            "chunk_count": 0,
        },
    )


def run(prepared, backend, config) -> TaskResult:
    chunks = plan_chunks(prepared.pages, config.chunk_chars)
    markdown_parts = []
    tables = []
    finish = "stop"
    prompt_chars = 0
    for chunk in chunks:
        request = build_request(prepared, config, chunk)
        request.meta["chunk_count"] = len(chunks)
        prompt_chars += sum(len(m["content"]) for m in request.messages)
        result = backend.generate(request)
        part = result.text.strip()
        if part:
            markdown_parts.append(part)
            tables.extend(parse_markdown_tables(part))
        if result.finish_reason == "length":
            finish = "length"
    markdown = "\n\n".join(markdown_parts)
    return TaskResult(
        text=markdown,
        data={"tables": tables},
        markdown=markdown,
        finish_reason=finish,
        meta_usage={"promptChars": prompt_chars},
    )
