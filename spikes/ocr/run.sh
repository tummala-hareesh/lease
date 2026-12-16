#!/usr/bin/env bash
# B6 spike A: PP-OCRv5 (onnxruntime-web) vs tesseract.js vs paddle.js vs ppu-paddle-ocr, plus Python RapidOCR parity.
# Needs: node >= 20, google-chrome, python3 + uv (or pip), poppler-utils (pdftotext), network (npm, model + CDN downloads).
# Env: VENV (python venv dir, default /tmp/lease-b6-venv), CHROME, QUICK=1 (skip the slow ppu/paddlejs runs).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; SPIKES="$(dirname "$HERE")"
VENV="${VENV:-/tmp/lease-b6-venv}"
NODE="node --experimental-websocket --no-warnings"

# 1. JS deps + ppu bundle
[ -d "$SPIKES/node_modules/onnxruntime-web" ] || npm --prefix "$SPIKES" install --no-audit --no-fund
"$SPIKES/node_modules/.bin/esbuild" "$SPIKES/ppu-entry.js" --bundle --format=esm --platform=browser --outfile="$SPIKES/.build/ppu.js" \
  --log-level=warning --external:onnxruntime-node --external:@napi-rs/canvas --external:fs --external:path --external:crypto

# 2. Python venv (scratch, not in repo)
if [ ! -x "$VENV/bin/python" ]; then
  if command -v uv >/dev/null; then uv venv -q -p 3.12 "$VENV" && VIRTUAL_ENV="$VENV" uv pip install -q rapidocr==3.10.1 onnxruntime pypdfium2 pillow
  else python3 -m venv "$VENV" && "$VENV/bin/pip" install -q rapidocr==3.10.1 onnxruntime pypdfium2 pillow; fi
fi
PY="$VENV/bin/python -I"

# 3. Models (sha256-checked) + character dict from ONNX metadata
mkdir -p "$HERE/models"
$PY - "$HERE" <<'EOF'
import hashlib, json, sys, urllib.request
from pathlib import Path
here = Path(sys.argv[1]); man = json.loads((here / "models.json").read_text())
for m in man["models"]:
    p = here / "models" / m["file"]
    if m.get("derived"):
        continue
    if not p.exists() or hashlib.sha256(p.read_bytes()).hexdigest() != m["sha256"]:
        print("downloading", m["url"]); urllib.request.urlretrieve(m["url"], p)
    h = hashlib.sha256(p.read_bytes()).hexdigest()
    assert h == m["sha256"], f"sha256 mismatch for {p}: {h}"
import onnxruntime as ort
s = ort.InferenceSession(str(here / "models" / "latin_PP-OCRv5_rec_mobile.onnx"))
(here / "models" / "latin_PP-OCRv5_rec_mobile.dict.txt").write_text(s.get_modelmeta().custom_metadata_map["character"])
print("models ok")
EOF

# 4. Test set
$PY "$HERE/prepare.py"
rm -rf "$HERE/data/raw"; mkdir -p "$HERE/data/raw"

# 5. Browser runs
node "$SPIKES/serve.mjs" 8799 & S1=$!
SPIKE_COI=1 node "$SPIKES/serve.mjs" 8798 & S2=$!
trap 'kill $S1 $S2 2>/dev/null || true' EXIT
sleep 1
SUBSET="p01/passport-photo-tilt,p01/passport-photo-blur,p01/drivers_licence-photo-tilt,p01/drivers_licence-photo-blur,p02/passport-photo-tilt,p02/drivers_licence-photo-blur,p01/payslip-1-2026-03-13,p02/employment_letter"
$NODE "$HERE/drive.mjs" --engines ppv5,tesseract
$NODE "$HERE/drive.mjs" --engines ppv5 --threads 4 --base http://127.0.0.1:8798 --tag -t4
$NODE "$HERE/drive.mjs" --engines ppv5,tesseract --throttle 4 --ids "$SUBSET"
if [ "${QUICK:-0}" != "1" ]; then
  $NODE "$HERE/drive.mjs" --engines ppu
  SPIKE_GPU=1 $NODE "$HERE/drive.mjs" --engines paddlejs --ids "$SUBSET" || true
fi

# 6. Python RapidOCR cross-check (same ONNX files)
$PY "$HERE/rapidocr_py.py" "$HERE/models" "$HERE/data/raw/rapidocr-py.json"

# 7. Score -> spikes/ocr/results.json
python3 "$HERE/score.py"
