"""Entrypoint for the permanent Lexi Big server: python server.py

HOST_PROVIDER picks the thin adapter in lexi_big/providers (default: local).
Every other setting comes from the environment; configuration problems stop
startup with a clear message and exit code 2.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from lexi_big.backend import create_backend  # noqa: E402
from lexi_big.config import ConfigError, load_config  # noqa: E402
from lexi_big.providers import apply_provider_env, load_provider  # noqa: E402


def main(env=None) -> int:
    source = dict(os.environ if env is None else env)
    name = (source.get("HOST_PROVIDER") or "local").strip().lower()
    try:
        provider = load_provider(name)
        config = load_config(apply_provider_env(name, source))
        backend = create_backend(config)
    except ConfigError as exc:
        print(f"lexi_big configuration error: {exc}", file=sys.stderr)
        return 2
    provider.serve(config, backend)
    return 0


if __name__ == "__main__":
    sys.exit(main())
