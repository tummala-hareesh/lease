#!/usr/bin/env bash
# B6 spike B: PDF417 (synthetic AAMVA payloads) decoded by zxing-wasm in headless Chrome and by zxing-cpp in Python.
# Needs: node >= 20, google-chrome, python3 + uv (or pip), network (npm). Env: VENV (default /tmp/lease-b6-pdf417-venv).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; SPIKES="$(dirname "$HERE")"
VENV="${VENV:-/tmp/lease-b6-pdf417-venv}"
NODE="node --experimental-websocket --no-warnings"

[ -d "$SPIKES/node_modules/zxing-wasm" ] || npm --prefix "$SPIKES" install --no-audit --no-fund
if [ ! -x "$VENV/bin/python" ]; then
  if command -v uv >/dev/null; then uv venv -q -p 3.12 "$VENV" && VIRTUAL_ENV="$VENV" uv pip install -q zxing-cpp==3.2.2 pdf417gen==0.8.1 pillow numpy
  else python3 -m venv "$VENV" && "$VENV/bin/pip" install -q zxing-cpp==3.2.2 pdf417gen==0.8.1 pillow numpy; fi
fi
PY="$VENV/bin/python -I"

$PY "$HERE/generate.py"
rm -rf "$HERE/data/raw"; mkdir -p "$HERE/data/raw"
$PY "$HERE/decode_py.py" "$HERE/data/raw/zxing-cpp-py.json"

node "$SPIKES/serve.mjs" 8799 & S1=$!
trap 'kill $S1 2>/dev/null || true' EXIT
sleep 1
$NODE "$HERE/drive.mjs"
$NODE "$HERE/drive.mjs" --throttle 4
python3 "$HERE/score.py"
