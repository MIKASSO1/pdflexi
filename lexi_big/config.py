"""Environment-only configuration for Lexi Big.

Every value comes from the environment. Validation fails fast: every problem is
listed together in one ConfigError, each naming the variable and the reason.
Nothing here knows which host is running the process.
"""

import os
import re
from dataclasses import dataclass, field
from typing import Mapping

# Backends the configuration accepts. mock serves no model; transformers serves
# Qwen/Qwen2.5-7B-Instruct (or MODEL_PATH) through its own pinned requirements.
INFERENCE_BACKENDS = ("mock", "transformers")
DEVICES = ("auto", "cpu", "cuda", "mps")
QUANTIZATIONS = ("none", "8bit", "4bit")
DTYPES = ("auto", "bfloat16", "float16", "float32")
LOG_LEVELS = ("debug", "info", "warning", "error")

PROVIDER_NAME_RE = re.compile(r"^[a-z][a-z0-9_]*$")


class ConfigError(Exception):
    """A configuration problem, written for the person who set the variable."""


@dataclass(frozen=True)
class Config:
    host_provider: str
    inference_backend: str
    model_name: str
    model_path: str
    model_revision: str
    dtype: str
    adapter_path: str
    model_cache_dir: str
    device: str
    quantization: str
    max_tokens: int
    temperature: float
    history_limit: int
    input_limit_chars: int
    chunk_chars: int
    max_body_bytes: int
    output_dir: str
    host: str
    port: int
    log_level: str
    cors_origins: tuple = ()
    mock_delay_ms: int = 0
    _api_token: str = field(default="", repr=False)

    @property
    def api_token(self) -> str:
        return self._api_token

    @property
    def auth_enabled(self) -> bool:
        return bool(self._api_token)


def _get(env: Mapping[str, str], name: str, default: str) -> str:
    value = env.get(name)
    if value is None or value.strip() == "":
        return default
    return value.strip()


def _int(env, name, default, lo, hi, errors):
    raw = _get(env, name, str(default))
    try:
        value = int(raw)
    except ValueError:
        errors.append(f"{name}={raw!r}: must be a whole number between {lo} and {hi}")
        return default
    if value < lo or value > hi:
        errors.append(f"{name}={raw!r}: must be between {lo} and {hi}")
        return default
    return value


def _float(env, name, default, lo, hi, errors):
    raw = _get(env, name, str(default))
    try:
        value = float(raw)
    except ValueError:
        errors.append(f"{name}={raw!r}: must be a number between {lo} and {hi}")
        return default
    if value != value or value < lo or value > hi:
        errors.append(f"{name}={raw!r}: must be between {lo} and {hi}")
        return default
    return value


def _choice(env, name, default, choices, errors):
    raw = _get(env, name, default).lower()
    if raw not in choices:
        errors.append(f"{name}={raw!r}: must be one of {', '.join(choices)}")
        return default
    return raw


def _cors(env, errors):
    raw = _get(env, "CORS_ORIGINS", "")
    if not raw:
        return ()
    origins = []
    for part in raw.split(","):
        origin = part.strip()
        if not origin:
            continue
        if origin == "*":
            origins.append(origin)
        elif origin.startswith("https://") or origin.startswith("http://"):
            origins.append(origin.rstrip("/"))
        else:
            errors.append(
                f"CORS_ORIGINS entry {origin!r}: must be an http(s) origin or *"
            )
    return tuple(dict.fromkeys(origins))


def load_config(env: Mapping[str, str] | None = None) -> Config:
    """Read and validate the environment. Raises ConfigError listing every problem."""
    source = dict(os.environ if env is None else env)
    errors: list[str] = []

    host_provider = _get(source, "HOST_PROVIDER", "local").lower()
    if not PROVIDER_NAME_RE.match(host_provider):
        errors.append(
            f"HOST_PROVIDER={host_provider!r}: must be a lowercase adapter name; adapters live in lexi_big/providers"
        )

    inference_backend = _choice(
        source, "INFERENCE_BACKEND", "mock", INFERENCE_BACKENDS, errors
    )
    model_name = _get(source, "MODEL_NAME", "Qwen/Qwen2.5-7B-Instruct")
    model_path = _get(source, "MODEL_PATH", "")
    model_revision = _get(source, "MODEL_REVISION", "")
    dtype = _choice(source, "DTYPE", "auto", DTYPES, errors)
    adapter_path = _get(source, "ADAPTER_PATH", "")
    model_cache_dir = _get(source, "MODEL_CACHE_DIR", ".lexi_big_cache")
    device = _choice(source, "DEVICE", "auto", DEVICES, errors)
    quantization = _choice(source, "QUANTIZATION", "none", QUANTIZATIONS, errors)
    max_tokens = _int(source, "MAX_TOKENS", 1024, 1, 8192, errors)
    temperature = _float(source, "TEMPERATURE", 0.2, 0.0, 2.0, errors)
    history_limit = _int(source, "HISTORY_LIMIT", 12, 0, 100, errors)
    input_limit_chars = _int(source, "INPUT_LIMIT_CHARS", 24000, 256, 500000, errors)
    chunk_chars = _int(source, "CHUNK_CHARS", 8000, 256, 100000, errors)
    if chunk_chars > input_limit_chars:
        errors.append(
            f"CHUNK_CHARS={chunk_chars}: must not be larger than INPUT_LIMIT_CHARS={input_limit_chars}"
        )
    max_body_bytes = _int(source, "MAX_BODY_BYTES", 1000000, 1024, 50000000, errors)
    if max_body_bytes < input_limit_chars:
        errors.append(
            f"MAX_BODY_BYTES={max_body_bytes}: must not be smaller than INPUT_LIMIT_CHARS={input_limit_chars}"
        )
    output_dir = _get(source, "OUTPUT_DIR", ".lexi_big_tmp")
    host = _get(source, "HOST", "127.0.0.1")
    if any(ch.isspace() for ch in host):
        errors.append(f"HOST={host!r}: must not contain spaces")
    port = _int(source, "PORT", 8000, 1, 65535, errors)
    log_level = _choice(source, "LOG_LEVEL", "info", LOG_LEVELS, errors)
    cors_origins = _cors(source, errors)
    mock_delay_ms = _int(source, "MOCK_DELAY_MS", 0, 0, 60000, errors)
    api_token = source.get("LEXI_BIG_API_TOKEN", "").strip()

    if quantization != "none" and inference_backend == "mock":
        errors.append(
            f"QUANTIZATION={quantization}: only applies to INFERENCE_BACKEND=transformers; with mock leave it none"
        )
    if quantization != "none" and device in ("cpu", "mps"):
        errors.append(
            f"QUANTIZATION={quantization}: requires CUDA; set DEVICE=auto or DEVICE=cuda"
        )

    if errors:
        raise ConfigError(
            "invalid configuration:\n" + "\n".join(f" - {line}" for line in errors)
        )

    return Config(
        host_provider=host_provider,
        inference_backend=inference_backend,
        model_name=model_name,
        model_path=model_path,
        model_revision=model_revision,
        dtype=dtype,
        adapter_path=adapter_path,
        model_cache_dir=model_cache_dir,
        device=device,
        quantization=quantization,
        max_tokens=max_tokens,
        temperature=temperature,
        history_limit=history_limit,
        input_limit_chars=input_limit_chars,
        chunk_chars=chunk_chars,
        max_body_bytes=max_body_bytes,
        output_dir=output_dir,
        host=host,
        port=port,
        log_level=log_level,
        cors_origins=cors_origins,
        mock_delay_ms=mock_delay_ms,
        _api_token=api_token,
    )

