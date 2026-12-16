"""B6 spike B, Python side: decode the synthetic PDF417 images with zxing-cpp (the self-host path).
Two modes per image: `plain` (one read_barcodes call) and `sweep` (if plain fails, retry on copies rotated by
+-2..+-20 degrees in 2-degree steps; zxing-cpp's PDF417 reader only tolerates ~2 degrees of skew).
usage: python decode_py.py OUT_JSON   (needs zxing-cpp, pillow)
"""
import json
import sys
import time
from pathlib import Path

import zxingcpp
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(__file__).resolve().parent / "data"
ANGLES = [s * a for a in range(2, 21, 2) for s in (1, -1)]


def read(img):
    return [b.bytes.decode("latin-1") for b in zxingcpp.read_barcodes(img, formats=zxingcpp.BarcodeFormat.PDF417)]


def main(out: str) -> None:
    man = json.loads((DATA / "manifest.json").read_text())
    res = []
    for it in man["items"]:
        img = Image.open(ROOT / it["image"]).convert("RGB")
        t0 = time.perf_counter()
        texts = read(img)
        plain_ms = (time.perf_counter() - t0) * 1000
        plain = list(texts)
        angle = 0 if texts else None
        if not texts:
            for a in ANGLES:
                texts = read(img.rotate(a, expand=True, resample=Image.BILINEAR))
                if texts:
                    angle = a
                    break
        res.append({"id": it["id"], "plainMs": plain_ms, "sweepMs": (time.perf_counter() - t0) * 1000,
                    "plainTexts": plain, "sweepTexts": texts, "sweepAngle": angle})
    Path(out).write_text(json.dumps({"engine": "zxing-cpp-py", "results": res}, indent=1))


if __name__ == "__main__":
    main(sys.argv[1])
