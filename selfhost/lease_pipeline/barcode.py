"""B6d: the PDF417 barcode on the back of a licence, read by the self-host (zxing-cpp, Apache-2.0; the browser runs the
same library compiled to WebAssembly, zxing-wasm: js/pipeline/barcode.js).

decode(content) tries the image as it is, then rotated by +-2..+-20 degrees (2-degree steps): zxing-cpp's PDF417
detector tolerates only about 2 degrees of skew, and the sweep is what reads a tilted phone photo (research 08: 10/10
tilted photos with it, 0/10 without; no misreads). It returns {"engine", "format", "text", "angle"} or None.

read(content) is the pipeline's entry: None when the engine is off (LEASE_BARCODE=off) or not installed (the barcode
extra), so the licence back abstains as before.
"""
from __future__ import annotations

import io
import os
from importlib import metadata

ANGLES = tuple(s * a for a in range(2, 21, 2) for s in (1, -1))
UNSET = object()
_engine: object = UNSET


def _name() -> str:
    return f"barcode/zxing-cpp@{metadata.version('zxing-cpp')}"


def available() -> bool:
    try:
        import zxingcpp  # noqa: F401
    except ImportError:
        return False
    return True


def engine() -> str | None:
    global _engine
    if _engine is UNSET:
        _engine = None if os.environ.get("LEASE_BARCODE", "").lower() == "off" or not available() else _name()
    return _engine  # type: ignore[return-value]


def _reset() -> None:
    global _engine
    _engine = UNSET


def decode(content: bytes, angles: tuple[int, ...] = ANGLES) -> dict | None:
    import zxingcpp
    from PIL import Image, ImageOps

    try:
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(content))).convert("RGB")
    except Exception:  # not an image
        return None
    for a in (0, *angles):
        im = img if a == 0 else img.rotate(a, expand=True, resample=Image.BILINEAR, fillcolor=(255, 255, 255))
        for r in zxingcpp.read_barcodes(im, formats=zxingcpp.BarcodeFormat.PDF417):
            if r.valid and r.bytes:
                return {"engine": _name(), "format": "PDF417", "text": bytes(r.bytes).decode("latin-1"), "angle": a}
    return None


def read(content: bytes) -> dict | None:
    return decode(content) if engine() else None
