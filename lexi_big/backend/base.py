"""What every inference backend must offer."""

from dataclasses import dataclass, field
from typing import Iterator, Optional


@dataclass
class GenerationRequest:
    messages: list
    max_tokens: int
    temperature: float
    task: str
    # Data the prompt already contains (pages, question, history count). A real
    # model ignores it; the mock backend builds its deterministic reply from it.
    meta: dict = field(default_factory=dict)


@dataclass
class GenerationResult:
    text: str
    finish_reason: str = "stop"
    usage: Optional[dict] = None


@dataclass
class StreamChunk:
    text: str = ""
    done: bool = False
    finish_reason: Optional[str] = None
    usage: Optional[dict] = None


class Backend:
    """Interface: name, model_provider, status, generate(), stream()."""

    name = "base"
    model_provider = "none"
    status = "loading"

    def generate(self, request: GenerationRequest) -> GenerationResult:
        raise NotImplementedError

    def stream(self, request: GenerationRequest) -> Iterator[StreamChunk]:
        raise NotImplementedError
