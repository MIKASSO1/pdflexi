"""RunPod pod adapter: binds all interfaces inside the pod, reads model weights
from a network volume when one is mounted (RUNPOD_VOLUME_PATH) or from the
container disk otherwise, and writes temporary files to /tmp/lexi_big_out.
The runpod SDK is optional and imported lazily only inside serve()."""

import logging

NAME = "runpod"

log = logging.getLogger("lexi_big")


def env_defaults(env):
    volume = (env.get("RUNPOD_VOLUME_PATH") or "").strip()
    cache = f"{volume.rstrip('/')}/lexi_big_cache" if volume else "/workspace/lexi_big_cache"
    return {
        "HOST": "0.0.0.0",
        "PORT": str(env.get("PORT") or "8000"),
        "MODEL_CACHE_DIR": cache,
        "OUTPUT_DIR": "/tmp/lexi_big_out",
    }


def serve(config, backend=None):
    from ..http_server import serve as _serve

    try:
        import runpod

        version = getattr(runpod, "__version__", "")
        if version:
            log.debug("runpod sdk %s present", version)
    except ImportError:
        pass
    _serve(config, backend)
