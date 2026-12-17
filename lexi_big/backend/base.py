"""What every inference backend must offer."""

from dataclasses import dataclass, field
from typing import Iterator, Optional


class BackendUnavailable(Exception):
    """The model cannot answer right now (not loaded, out of memory, crashed)."""


class BackendLoading(Exception):
    """The model is still loading its weights."""


class BackendBusy(Exception):
    """The model is already answering another request."""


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
    """Interface: name, model_provider, status, generate(), stream().

    A backend implements at least one of generate() or stream(); the other is
    provided here by driving it."""

    name = "base"
    model_provider = "none"
    status = "loading"

    def generate(self, request: GenerationRequest) -> GenerationResult:
        if type(self).stream is Backend.stream:
            raise BackendUnavailable(
                f"backend {type(self).__name__} implements neither generate nor stream"
            )
        pieces = []
        finish = "stop"
        usage = None
        for chunk in self.stream(request):
            pieces.append(chunk.text)
            if chunk.done:
                finish = chunk.finish_reason or finish
                usage = chunk.usage or usage
        return GenerationResult(text="".join(pieces), finish_reason=finish, usage=usage)

    def stream(self, request: GenerationRequest) -> Iterator[StreamChunk]:
        if type(self).generate is Backend.generate:
            raise BackendUnavailable(
                f"backend {type(self).__name__} implements neither generate nor stream"
            )
        result = self.generate(request)
        for piece in result.text.split(" ") if result.text else []:
            yield StreamChunk(text=piece + " ")
        yield StreamChunk(
            done=True, finish_reason=result.finish_reason, usage=result.usage
        )
