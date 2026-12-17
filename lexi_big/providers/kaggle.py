"""Kaggle notebook lab adapter: binds all interfaces inside the Kaggle session,
keeps the model cache on the session's temporary disk, and puts evidence under
/kaggle/working only (the folder the owner can download from). The Kaggle
secrets SDK is imported lazily and only when the service runs as its own process
inside a notebook; importing this adapter never imports it."""

NAME = "kaggle"


def env_defaults(env):
    return {
        "HOST": "0.0.0.0",
        "PORT": str(env.get("PORT") or "8000"),
        "MODEL_CACHE_DIR": "/kaggle/temp/lexi_big_cache",
        "OUTPUT_DIR": "/kaggle/temp/lexi_big_out",
    }


def secret_env():
    """Read LEXI_BIG_API_TOKEN from Kaggle secrets when the notebook has one.
    Missing SDK or missing secret simply means no token is set."""
    try:
        from kaggle_secrets import UserSecretsClient
    except ImportError:
        return {}
    try:
        token = UserSecretsClient().get_secret("LEXI_BIG_API_TOKEN")
    except Exception:
        return {}
    if isinstance(token, str) and token.strip():
        return {"LEXI_BIG_API_TOKEN": token.strip()}
    return {}


def serve(config, backend=None):
    from ..http_server import serve as _serve

    _serve(config, backend)
