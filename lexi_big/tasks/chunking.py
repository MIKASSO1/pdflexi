"""Page-preserving chunking. A chunk is a list of {page, text} pieces that fits
CHUNK_CHARS; a long page is split into consecutive pieces that keep its page
number. No document text is ever dropped or reordered."""

from dataclasses import dataclass
from typing import List

PAGE_TAG_ROOM = 64


@dataclass
class Chunk:
    index: int
    pages: List[dict]
    chars: int


def _split_text(text: str, room: int) -> List[str]:
    pieces = []
    rest = text
    while len(rest) > room:
        cut = rest.rfind("\n", 0, room)
        if cut < room // 2:
            cut = rest.rfind(" ", 0, room)
        if cut < room // 2:
            cut = room
        else:
            cut += 1  # the separator stays with the piece before it
        pieces.append(rest[:cut])
        rest = rest[cut:]
    if rest:
        pieces.append(rest)
    return pieces


def plan_chunks(pages: List[dict], chunk_chars: int) -> List[Chunk]:
    if not pages:
        return [Chunk(index=0, pages=[], chars=0)]
    room = max(1, chunk_chars - PAGE_TAG_ROOM)
    chunks: List[Chunk] = []
    current: List[dict] = []
    current_chars = 0

    def flush():
        nonlocal current, current_chars
        if current:
            chunks.append(Chunk(index=len(chunks), pages=current, chars=current_chars))
        current = []
        current_chars = 0

    for page in pages:
        number = page["page"]
        text = page["text"]
        for piece in _split_text(text, room):
            size = len(piece) + PAGE_TAG_ROOM
            if current and current_chars + size > chunk_chars:
                flush()
            current.append({"page": number, "text": piece})
            current_chars += size
    flush()
    if not chunks:
        chunks.append(Chunk(index=0, pages=[], chars=0))
    return chunks
