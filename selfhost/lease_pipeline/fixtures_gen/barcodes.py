"""B6d: the decoded PDF417 of every fixture licence photo -> fixtures/**/barcode/<doc>.json (`make barcode-fixtures`).

Engine output, like the OCR layers (fixtures_gen.ocr_layers): `make fixtures` keeps these files and `make
fixtures-check` ignores them. They pin what zxing-cpp read so the goldens and the JS tests do not need a decoder;
tests/test_barcode.py checks each one is what a fresh decode reads. A photo with no barcode (a licence front) gets no
file.

    python -m lease_pipeline.fixtures_gen.barcodes
"""
from __future__ import annotations

import json
import sys

from .. import barcode
from ..ocr import ocr_path
from .ocr_layers import photos


def main() -> int:
    if barcode.engine() is None:
        print("barcode decoder not available: uv sync --extra barcode", file=sys.stderr)
        return 1
    done: set = set()
    for base, d in photos():
        out = (base / ocr_path(d["path"], "barcode")).resolve()
        if d["type"] != "drivers_licence" or out in done:  # variants share their persona's unchanged photos
            continue
        done.add(out)
        code = barcode.decode((base / d["path"]).resolve().read_bytes())
        if code is None:
            out.unlink(missing_ok=True)
            continue
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(code, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {sum(o.exists() for o in done)} barcode file(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
