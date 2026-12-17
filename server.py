"""Entrypoint for the permanent Lexi Big server: python server.py

HOST_PROVIDER picks the thin adapter in lexi_big/providers (default: local).
Every other setting comes from the environment; configuration problems stop
startup with a clear message and exit code 2.
"""

import os
import sys

from lexi_big.backend import create_backend
from lexi_big.config import ConfigError, load_config
from lexi_big.providers import apply_provider_env, load_provider


def main(env=None) -> int:
    source = dict(os.environ if env is None else env)
    name = (source.get("HOST_PROVIDER") or "local").strip().lower()
    try:
        provider = load_provider(name)
        secret_env = getattr(provider, "secret_env", None)
        if callable(secret_env):
            for key, value in (secret_env() or {}).items():
                if not (source.get(key) or "").strip():
                    source[key] = value
        config = load_config(apply_provider_env(name, source))
        backend = create_backend(config)
    except ConfigError as exc:
        print(f"lexi_big configuration error: {exc}", file=sys.stderr)
        return 2
    provider.serve(config, backend)
    return 0


if __name__ == "__main__":
    sys.exit(main())
