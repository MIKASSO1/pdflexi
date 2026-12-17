from dataclasses import dataclass, field
from typing import Optional


@dataclass
class TaskResult:
    text: str
    data: Optional[dict] = None
    markdown: Optional[str] = None
    finish_reason: str = "stop"
    meta_usage: dict = field(default_factory=dict)

    def usage(self, prompt_chars: int, history_turns: int, chunks: int) -> dict:
        usage = {
            "promptChars": prompt_chars,
            "completionChars": len(self.text),
            "chunks": chunks,
            "historyTurns": history_turns,
        }
        usage.update(self.meta_usage)
        return usage
