"""Host adapters. Each file here is one provider name (HOST_PROVIDER=<name>)
and holds everything that is specific to that host: default env values and the
entry call. The core never imports this package's adapter modules."""

import importlib
import re
from pathlib import Path

from ..config import ConfigError

PROVIDER_DIR = Path(__file__).resolve().parent
PROVIDER_NAME_RE = re.compile(r"^[a-z][a-z0-9_]*$")


def provider_names() -> list:
    names = []
    for path in sorted(PROVIDER_DIR.glob("*.py")):
        if path.stem == "__init__" or not PROVIDER_NAME_RE.match(path.stem):
            continue
        names.append(path.stem)
    return names


def load_provider(name: str):
    if not isinstance(name, str) or not PROVIDER_NAME_RE.match(name):
        raise ConfigError(
            f"HOST_PROVIDER={name!r}: must be a lowercase adapter name; "
            f"available: {', '.join(provider_names())}"
        )
    if name not in provider_names():
        raise ConfigError(
            f"HOST_PROVIDER={name!r} has no adapter file in lexi_big/providers; "
            f"available: {', '.join(provider_names())}"
        )
    return importlib.import_module(f"{__name__}.{name}")


def apply_provider_env(name: str, env: dict) -> dict:
    """Merge a provider's defaults under the caller's explicit environment."""
    provider = load_provider(name)
    merged = dict(env)
    for key, value in (provider.env_defaults(env) or {}).items():
        if key not in env or env.get(key, "").strip() == "":
            merged[key] = value
    merged.setdefault("HOST_PROVIDER", name)
    if not merged.get("HOST_PROVIDER"):
        merged["HOST_PROVIDER"] = name
    return merged
