"""Backend factory. The backend owns all model work; nothing above it knows
which inference library is in use."""

from ..config import Config, ConfigError


class BackendUnavailable(Exception):
    """The model cannot answer right now (not loaded, out of memory, crashed)."""


class BackendBusy(Exception):
    """The model is already answering another request."""


def create_backend(config: Config):
    if config.inference_backend == "mock":
        from .mock import MockBackend

        return MockBackend(delay_ms=config.mock_delay_ms)
    if config.inference_backend == "transformers":
        raise ConfigError(
            "INFERENCE_BACKEND=transformers is not available in this build. The Qwen "
            "backend joins with requirements-transformers.txt in the next step; for "
            "the skeleton proof use INFERENCE_BACKEND=mock."
        )
    raise ConfigError(
        f"INFERENCE_BACKEND={config.inference_backend!r} has no backend; "
        "use mock or transformers"
    )
