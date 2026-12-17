"""Render web-service adapter: Render assigns PORT, the service binds 0.0.0.0,
and the disk-backed model cache lives on a persistent disk at /var/lexi_big_cache."""

NAME = "render"


def env_defaults(env):
    return {
        "HOST": "0.0.0.0",
        "PORT": str(env.get("PORT") or "8000"),
        "MODEL_CACHE_DIR": "/var/lexi_big_cache",
        "OUTPUT_DIR": "/tmp/lexi_big_out",
    }


def serve(config, backend=None):
    from ..http_server import serve as _serve

    _serve(config, backend)
