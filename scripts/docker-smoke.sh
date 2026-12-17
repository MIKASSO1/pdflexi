#!/usr/bin/env bash
# Docker smoke test for Lexi Big with the mock backend (no weights, no GPU).
# Builds the image, starts it as the private provider, checks /healthz, one
# /run, the non-root user, and that no weights were baked in.
set -euo pipefail

IMAGE="${IMAGE:-lexi-big:smoke}"
PORT="${SMOKE_PORT:-18080}"
NAME="lexi-big-smoke-$$"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker build -t "$IMAGE" "$ROOT"

# The image default is fail-fast (transformers); mock must be explicit.
docker run -d --name "$NAME" -p "127.0.0.1:${PORT}:8000" -e INFERENCE_BACKEND=mock "$IMAGE" >/dev/null

for _ in $(seq 1 40); do
  if curl -fsS "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done

HEALTH="$(curl -fsS "http://127.0.0.1:${PORT}/healthz")"
echo "healthz: $HEALTH"
echo "$HEALTH" | grep -q '"ok":true'
echo "$HEALTH" | grep -q '"status":"mock"'
echo "$HEALTH" | grep -q '"backend":"mock"'

RUN="$(curl -fsS -X POST "http://127.0.0.1:${PORT}/run" \
  -H 'Content-Type: application/json' \
  -d '{"task":"chat","user":"hello"}')"
echo "run: $RUN"
echo "$RUN" | grep -q '"ok":true'

UID_IN_CONTAINER="$(docker exec "$NAME" id -u)"
echo "uid: $UID_IN_CONTAINER"
test "$UID_IN_CONTAINER" != "0"

if docker exec "$NAME" sh -c 'find /app /models -type f \( -name "*.safetensors" -o -name "*.bin" -o -name "*.gguf" \) | grep -q .'; then
  echo "weights found inside the image" >&2
  exit 1
fi

set +e
DEFAULT_OUT="$(docker run --rm "$IMAGE" python server.py 2>&1)"
DEFAULT_STATUS=$?
set -e
echo "default run exit: $DEFAULT_STATUS"
if [ "$DEFAULT_STATUS" -eq 0 ]; then
  echo "image started without an explicit backend; expected fail-fast" >&2
  exit 1
fi
echo "$DEFAULT_OUT" | grep -qi "configuration error"

if docker exec "$NAME" sh -c 'env | grep -q "LEXI_BIG_API_TOKEN=."'; then
  echo "a token was baked into the image" >&2
  exit 1
fi

echo "docker smoke: PASS"
