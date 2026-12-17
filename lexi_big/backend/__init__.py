"""Backend factory. The backend owns all model work; nothing above it knows
which inference library is in use."""

import importlib.util

from ..config import Config, ConfigError
from .base import BackendBusy, BackendLoading, BackendUnavailable


def _missing_transformers_deps() -> list:
    missing = []
    for module in ("torch", "transformers"):
        try:
            found = importlib.util.find_spec(module) is not None
        except (ImportError, ValueError):
            found = False
        if not found:
            missing.append(module)
    return missing


def create_backend(config: Config):
    if config.inference_backend == "mock":
        from .mock import MockBackend

        return MockBackend(delay_ms=config.mock_delay_ms)
    if config.inference_backend == "transformers":
        missing = _missing_transformers_deps()
        if missing:
            raise ConfigError(
                "INFERENCE_BACKEND=transformers needs the Qwen dependencies ("
                + ", ".join(missing)
                + " not installed): pip install -r requirements-transformers.txt "
                "(inside a notebook use the no-torch variant of that file)"
            )
        from .transformers_backend import TransformersBackend

        return TransformersBackend(config).start()
    raise ConfigError(
        f"INFERENCE_BACKEND={config.inference_backend!r} has no backend; "
        "use mock or transformers"
    )
