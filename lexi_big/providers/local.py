"""Local development adapter: binds to loopback and keeps the model cache in
the working directory."""

NAME = "local"


def env_defaults(env):
    return {
        "HOST": "127.0.0.1",
        "MODEL_CACHE_DIR": ".lexi_big_cache",
        "OUTPUT_DIR": ".lexi_big_tmp",
    }


def serve(config, backend=None):
    from ..http_server import serve as _serve

    _serve(config, backend)
