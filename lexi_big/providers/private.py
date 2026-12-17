"""Own-server adapter: listens on all interfaces inside the container or VM,
reads model weights from a mounted volume at /models/lexi_big, and writes
temporary files to /tmp/lexi_big_out."""

NAME = "private"


def env_defaults(env):
    return {
        "HOST": "0.0.0.0",
        "PORT": "8000",
        "MODEL_CACHE_DIR": "/models/lexi_big",
        "OUTPUT_DIR": "/tmp/lexi_big_out",
    }


def serve(config, backend=None):
    from ..http_server import serve as _serve

    _serve(config, backend)
