# Lexi Big server image. No model weights and no secrets are baked in.
#
#   docker build -t lexi-big .
#   docker build -t lexi-big --build-arg PYTHON_IMAGE=python:3.11-slim .
#   docker build -t lexi-big --build-arg BACKEND_REQUIREMENTS=requirements-transformers.txt .
#
# The default installs the server requirements only and sets
# INFERENCE_BACKEND=transformers (Qwen2.5-7B-Instruct; install
# requirements-transformers.txt with BACKEND_REQUIREMENTS and mount or download weights).
# Pass INFERENCE_BACKEND=mock explicitly for the mock backend.
ARG PYTHON_IMAGE=python:3.12-slim
FROM ${PYTHON_IMAGE}

ARG BACKEND_REQUIREMENTS=""

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HOST_PROVIDER=private \
    HOST=0.0.0.0 \
    PORT=8000 \
    INFERENCE_BACKEND=transformers \
    MODEL_CACHE_DIR=/models/lexi_big \
    OUTPUT_DIR=/tmp/lexi_big_out

WORKDIR /app

RUN groupadd --system lexi \
    && useradd --system --gid lexi --home-dir /app --shell /usr/sbin/nologin lexi

COPY requirements-server.txt requirements-transformers.txt requirements-quantization.txt ./
RUN pip install --no-cache-dir -r requirements-server.txt \
    && if [ -n "$BACKEND_REQUIREMENTS" ]; then \
         pip install --no-cache-dir -r "$BACKEND_REQUIREMENTS"; \
       fi

COPY lexi_big ./lexi_big
COPY server.py ./

RUN mkdir -p /models/lexi_big /tmp/lexi_big_out \
    && chown -R lexi:lexi /app /models/lexi_big /tmp/lexi_big_out

USER lexi
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["python", "-c", "import os, sys, urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:%s/healthz' % os.environ.get('PORT', '8000'), timeout=4).status == 200 else 1)"]

CMD ["python", "server.py"]
