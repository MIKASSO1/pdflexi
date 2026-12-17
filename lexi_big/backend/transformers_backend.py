"""Transformers backend for Qwen/Qwen2.5-7B-Instruct.

torch, transformers and bitsandbytes are imported only inside the functions that
use them, so core and mock tests never import them. The backend is stateless:
every request is shaped with the tokenizer chat template from the server-owned
system prompt plus the history the service already validated. No prompt or
document text is ever logged.
"""

import logging
import queue
import threading
import time
from typing import Iterator

from ..config import Config, ConfigError
from ..tasks.prompts import LEXI_BIG_SYSTEM_PROMPT
from . import BackendBusy, BackendLoading, BackendUnavailable
from .base import Backend, GenerationRequest, StreamChunk

log = logging.getLogger("lexi_big")

STREAM_TIMEOUT_S = 600.0
VALID_ROLES = ("system", "user", "assistant")


def validate_transformers_config(config: Config) -> None:
    if config.quantization != "none" and config.device in ("cpu", "mps"):
        raise ConfigError(
            f"QUANTIZATION={config.quantization}: requires CUDA; set DEVICE=auto or DEVICE=cuda"
        )
    if not (config.model_path or config.model_name):
        raise ConfigError(
            "MODEL_NAME or MODEL_PATH must be set for INFERENCE_BACKEND=transformers"
        )


def shape_messages(messages) -> list:
    """Validate model messages from the service. The first message must be the
    server-owned Lexi Big system prompt; a client can never add or replace it."""
    if not isinstance(messages, list) or not messages:
        raise BackendUnavailable("no messages were given to the model")
    shaped = []
    for message in messages:
        if (
            not isinstance(message, dict)
            or message.get("role") not in VALID_ROLES
            or not isinstance(message.get("content"), str)
            or not message["content"]
        ):
            raise BackendUnavailable("the model received a malformed message")
        shaped.append({"role": message["role"], "content": message["content"]})
    first = shaped[0]
    if first["role"] != "system" or not first["content"].startswith(
        LEXI_BIG_SYSTEM_PROMPT
    ):
        raise BackendUnavailable(
            "messages must start with the server-owned Lexi Big system prompt"
        )
    if any(message["role"] == "system" for message in shaped[1:]):
        raise BackendUnavailable("only the server-owned system prompt is allowed")
    return shaped


class _CountedStreamer:
    """Counts generated tokens so finish_reason can report 'length'."""

    def __init__(self, inner):
        self.inner = inner
        self.tokens = 0

    def put(self, value):
        self.tokens += 1
        self.inner.put(value)

    def end(self):
        self.inner.end()

    def __iter__(self):
        return iter(self.inner)


def _default_streamer(tokenizer, timeout: float):
    from transformers import TextIteratorStreamer

    return TextIteratorStreamer(
        tokenizer, skip_prompt=True, skip_special_tokens=True, timeout=timeout
    )


def _import_stack():
    import torch
    from transformers import AutoModelForCausalLM, AutoTokenizer

    return torch, AutoTokenizer, AutoModelForCausalLM


def _resolve_device(requested: str, torch) -> str:
    cuda = bool(getattr(torch, "cuda", None)) and bool(torch.cuda.is_available())
    backends = getattr(torch, "backends", None)
    mps_module = getattr(backends, "mps", None)
    mps = bool(mps_module) and bool(mps_module.is_available())
    if requested == "cpu":
        return "cpu"
    if requested == "cuda":
        if not cuda:
            raise BackendUnavailable("DEVICE=cuda was requested but CUDA is not available")
        return "cuda"
    if requested == "mps":
        if not mps:
            raise BackendUnavailable("DEVICE=mps was requested but MPS is not available")
        return "mps"
    if cuda:
        return "cuda"
    if mps:
        return "mps"
    return "cpu"


def _quantization_kwargs(config: Config, torch) -> dict:
    if config.quantization == "none":
        return {}
    try:
        import bitsandbytes  # noqa: F401
    except ImportError as exc:
        raise BackendUnavailable(
            f"QUANTIZATION={config.quantization} needs bitsandbytes: "
            "pip install -r requirements-quantization.txt"
        ) from exc
    if not (getattr(torch, "cuda", None) and torch.cuda.is_available()):
        raise BackendUnavailable(
            f"QUANTIZATION={config.quantization} needs a CUDA device; none is available"
        )
    from transformers import BitsAndBytesConfig

    specs = {
        "4bit": {
            "load_in_4bit": True,
            "bnb_4bit_quant_type": "nf4",
            # Some GPUs (for example Turing) have no bf16 compute; fall back to fp16.
            "bnb_4bit_compute_dtype": (
                torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
            ),
            "bnb_4bit_use_double_quant": True,
        },
        "8bit": {"load_in_8bit": True},
    }
    return {"quantization_config": BitsAndBytesConfig(**specs[config.quantization])}


def _load_qwen(config: Config, _import=None):
    import_stack = _import or _import_stack
    try:
        torch, AutoTokenizer, AutoModelForCausalLM = import_stack()
    except ImportError as exc:
        raise BackendUnavailable(
            "INFERENCE_BACKEND=transformers needs the Qwen dependencies: "
            "pip install -r requirements-transformers.txt"
        ) from exc
    device = _resolve_device(config.device, torch)
    source = config.model_path or config.model_name
    cache_dir = config.model_cache_dir or None
    quantization = _quantization_kwargs(config, torch)
    if quantization and device != "cuda":
        raise BackendUnavailable(
            f"QUANTIZATION={config.quantization} needs DEVICE=cuda; resolved device is {device}"
        )
    revision = config.model_revision or None
    tokenizer = AutoTokenizer.from_pretrained(
        source, cache_dir=cache_dir, trust_remote_code=False, revision=revision
    )
    torch_dtype = "auto" if config.dtype == "auto" else getattr(torch, config.dtype)
    load_kwargs = {
        "cache_dir": cache_dir,
        "trust_remote_code": False,
        "torch_dtype": torch_dtype,
        "revision": revision,
    }
    load_kwargs.update(quantization)
    model = AutoModelForCausalLM.from_pretrained(source, **load_kwargs)
    if config.adapter_path:
        try:
            from peft import PeftModel
        except ImportError as exc:
            raise BackendUnavailable(
                "ADAPTER_PATH needs peft: pip install peft"
            ) from exc
        model = PeftModel.from_pretrained(model, config.adapter_path)
    if not quantization:
        model = model.to(device)
    model.eval()
    return tokenizer, model, device


def _describe_load_error(exc: Exception) -> str:
    if isinstance(exc, BackendUnavailable):
        return str(exc)
    return f"{type(exc).__name__}: {str(exc)[:200]}"


class TransformersBackend(Backend):
    name = "transformers"
    model_provider = "local"

    def __init__(
        self,
        config: Config,
        loader=None,
        streamer_factory=None,
        stream_timeout: float = STREAM_TIMEOUT_S,
    ):
        validate_transformers_config(config)
        self.config = config
        self._loader = loader or _load_qwen
        self._streamer_factory = streamer_factory or _default_streamer
        self.stream_timeout = stream_timeout
        self._lock = threading.Lock()
        self._load_lock = threading.Lock()
        self._tokenizer = None
        self._model = None
        self.device = None
        self.status = "loading"
        self.load_error = None
        self.load_seconds = None

    def start(self):
        thread = threading.Thread(target=self.load, name="lexi_big-loader", daemon=True)
        thread.start()
        return self

    def load(self) -> bool:
        if not self._load_lock.acquire(blocking=False):
            return self.status == "ready"
        try:
            started = time.monotonic()
            try:
                tokenizer, model, device = self._loader(self.config)
            except Exception as exc:
                self.load_error = _describe_load_error(exc)
                self.status = "unavailable"
                log.error("lexi_big model load failed: %s", self.load_error)
                return False
            self._tokenizer, self._model, self.device = tokenizer, model, device
            self.load_seconds = round(time.monotonic() - started, 3)
            self.status = "ready"
            log.info("lexi_big model ready on %s in %.1fs", device, self.load_seconds)
            return True
        finally:
            self._load_lock.release()

    def _require_ready(self) -> None:
        if self.status == "loading":
            raise BackendLoading("the model is still loading; try again shortly")
        if (
            self.status != "ready"
            or self._model is None
            or self._tokenizer is None
        ):
            raise BackendUnavailable("the model is not available right now")

    def _prepare_inputs(self, messages: list) -> dict:
        prompt = self._tokenizer.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=True
        )
        inputs = self._tokenizer(prompt, return_tensors="pt")
        return {key: value.to(self.device) for key, value in inputs.items()}

    def stream(self, request: GenerationRequest) -> Iterator[StreamChunk]:
        self._require_ready()
        if not self._lock.acquire(blocking=False):
            raise BackendBusy(
                "the model is answering another request; try again"
            )
        try:
            messages = shape_messages(request.messages)
            inputs = self._prepare_inputs(messages)
            max_tokens = max(1, int(request.max_tokens or 1))
            raw_streamer = self._streamer_factory(self._tokenizer, self.stream_timeout)
            streamer = _CountedStreamer(raw_streamer)
            kwargs = dict(inputs)
            kwargs["streamer"] = streamer
            kwargs["max_new_tokens"] = max_tokens
            if request.temperature and request.temperature > 0:
                kwargs["do_sample"] = True
                kwargs["temperature"] = float(request.temperature)
            else:
                kwargs["do_sample"] = False
            eos = getattr(self._tokenizer, "eos_token_id", None)
            if eos is not None:
                kwargs["eos_token_id"] = eos
            failure = []

            def work():
                try:
                    self._model.generate(**kwargs)
                except Exception as exc:
                    failure.append(exc)
                    try:
                        raw_streamer.end()
                    except Exception:
                        pass

            worker = threading.Thread(
                target=work, name="lexi_big-generate", daemon=True
            )
            worker.start()
            try:
                for piece in streamer:
                    if piece:
                        yield StreamChunk(text=piece)
            except queue.Empty as exc:
                raise BackendUnavailable(
                    "the model timed out while answering this request"
                ) from exc
            finally:
                worker.join(timeout=5.0)
            if failure:
                log.warning(
                    "lexi_big transformers generation failed: %s",
                    type(failure[0]).__name__,
                )
                raise BackendUnavailable("the model could not answer this request")
            finish = "length" if streamer.tokens >= max_tokens else "stop"
            yield StreamChunk(
                done=True,
                finish_reason=finish,
                usage={"completionTokens": streamer.tokens},
            )
        finally:
            self._lock.release()
