"""The single AI seam for the PDFlexi server.

Every AI call the server makes goes through `ask_ai(messages)` in OpenAI
messages format; it returns the answer text or raises `AIError`. No other
file talks to a model provider directly. The provider is chosen by the
`AI_PROVIDER` env var (default "groq"), so switching later to our own Qwen 7B
server is only: set `AI_PROVIDER=local` + `LOCAL_MODEL_URL`, and replace the
Groq call inside this file — nothing else in the project changes.

No key or token is ever written in this file: GROQ_API_KEY is read from the
Modal secret / environment on the server only.
"""

import os


class AIError(Exception):
    """A clear, user-safe failure — never a stack trace."""


# Groq retired llama-3.3-70b-versatile on 2026-08-16 (model_not_found from then
# on) and names openai/gpt-oss-120b as its replacement. AI_MODEL still
# overrides this without a code change.
DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b"


# Where the owned Qwen 7B call will go: when AI_PROVIDER="local", replace the
# body of _ask_local with a POST of {"messages": messages, "max_tokens": ...,
# "temperature": 0} to LOCAL_MODEL_URL and return response["text"].
def _ask_local(messages, max_tokens, temperature):
    raise AIError(
        "the local model is not configured yet: set LOCAL_MODEL_URL to the "
        "owned Qwen 7B server, or set AI_PROVIDER=groq"
    )


def _ask_groq(messages, max_tokens, temperature):
    import json
    import urllib.error
    import urllib.request

    api_key = os.environ.get("GROQ_API_KEY")
    if not api_key:
        raise AIError(
            "the AI key is not configured on the server (Modal secret GROQ_API_KEY)"
        )
    base = os.environ.get("GROQ_BASE_URL", "https://api.groq.com/openai/v1")
    model = os.environ.get("AI_MODEL", DEFAULT_GROQ_MODEL)
    body = json.dumps(
        {
            "model": model,
            "messages": messages,
            "temperature": temperature,
            **({"max_tokens": max_tokens} if max_tokens else {}),
        }
    ).encode()
    request = urllib.request.Request(
        f"{base}/chat/completions",
        data=body,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=300) as response:
            payload = json.loads(response.read())
    except urllib.error.HTTPError as error:
        if error.code == 429:
            raise AIError(
                "the AI service is rate-limited right now; try again in a moment"
            ) from None
        if error.code == 404:
            raise AIError(
                "the AI model named on the server (AI_MODEL) is no longer "
                "available from the provider"
            ) from None
        raise AIError("the AI service refused the request") from None
    except urllib.error.URLError:
        raise AIError("the AI service could not be reached") from None
    try:
        return payload["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError):
        raise AIError("the AI service returned an unreadable answer") from None


def ask_ai(messages, *, max_tokens=None, temperature=0.0):
    """Send OpenAI-format messages, return the answer text. Raises AIError."""
    if not isinstance(messages, list) or not messages:
        raise AIError("messages must be a non-empty list")
    provider = os.environ.get("AI_PROVIDER", "groq")
    if provider == "groq":
        return _ask_groq(messages, max_tokens, temperature)
    if provider == "local":
        return _ask_local(messages, max_tokens, temperature)
    raise AIError(f"unknown AI_PROVIDER {provider}")
