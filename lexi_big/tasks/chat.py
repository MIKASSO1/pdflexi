from ..backend.base import GenerationRequest
from .prompts import document_block, system_message
from .results import TaskResult


def build_messages(prepared) -> list:
    messages = [system_message("chat")]
    for turn in prepared.history:
        messages.append({"role": turn["role"], "content": turn["content"]})
    user_content = prepared.user
    if prepared.instruction:
        user_content = f"Extra instruction from the user: {prepared.instruction}\n\n{user_content}"
    if prepared.pages:
        user_content = document_block(prepared.pages) + "\n\n" + user_content
    messages.append({"role": "user", "content": user_content})
    return messages


def build_request(prepared, config) -> GenerationRequest:
    return GenerationRequest(
        messages=build_messages(prepared),
        max_tokens=prepared.max_tokens,
        temperature=config.temperature,
        task="chat",
        meta={
            "task": "chat",
            "pages": prepared.pages,
            "history_turns": len(prepared.history),
            "question": prepared.user,
        },
    )


def run(prepared, backend, config) -> TaskResult:
    request = build_request(prepared, config)
    prompt_chars = sum(len(m["content"]) for m in request.messages)
    result = backend.generate(request)
    return TaskResult(
        text=result.text.strip(),
        finish_reason=result.finish_reason,
        meta_usage={"promptChars": prompt_chars},
    )
