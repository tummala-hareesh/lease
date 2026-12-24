"""B6b: OCR for photos (research 08; ADR-003 a). The engine's text lines become the shared text-layer shape
(lease_pipeline.textlayer: pages[].words[] with bbox [x0, top, x1, bottom], top-left origin; here in image pixels), so
stage 2 reads a photo with the same per-type extractors as a PDF text layer.

    layer_from_lines(doc_id, sha256, width, height, lines, engine) -> text layer      pure; js/pipeline/ocr-layer.js
    read(doc_id, content) -> text layer | None     None when no engine is available (stage 2 then abstains)
    available() -> bool                            RapidOCR importable and the pinned models present
    python -m lease_pipeline.ocr --fetch           download the pinned models (sha256-checked) into model_dir()

Engine: RapidOCR (Apache-2.0) with PP-OCRv5 mobile det + latin rec ONNX models (Apache-2.0), angle classifier off:
the same model files the browser runner loads (spike 08, sha256-pinned in MODELS). Install with
`uv sync --extra ocr`. Models live in $LEASE_OCR_MODELS or ~/.cache/lease/ocr (the Docker image bakes them in).
LEASE_OCR=off disables OCR (photos abstain, as before B6b).

Optional second engine, LEASE_OCR_ENGINE=ocria-nano: LlamaIndex's OCRia-nano (CPU) through LiteParse
(`uv sync --extra ocr --extra ocria`, then `lit models pull ocria-nano`; weights under their own licence, never shipped
with LEASE). It only reads text: the document checks stay LEASE's rules. It loses most passport MRZ lines, and D-MRZ-01
depends on them, so RapidOCR reads those (OcriaEngine). Not installed: RapidOCR alone, and /health says so.

Line boxes: PP-OCR's detector grows each text box by d = unclip * w * h / (2 (w + h)) on every side (unclip 1.6), so
neighbouring label and value lines overlap; layer_from_lines takes d off again (the smaller root of
4(1+k) d^2 - (1+2k)(W+H) d + k W H = 0, k = unclip/2, for the W x H box it got). unclip=0 keeps boxes as given
(an engine with tight boxes, e.g. tesseract).

Deskew: a photo taken at an angle tilts every line the same way, and axis-aligned boxes of tilted lines overlap the
next row. The page angle is the median angle of the top edges of the long lines (width >= LONG x height); when it is
at least MIN_DESKEW degrees, every box is turned back by it about the image centre. pages[0].deskew records the angle
taken off (degrees, 0 when none).

Watermarks: a line more than TALL x the median line height (a large diagonal SPECIMEN stamp, a logo) is dropped.

Words: each OCR line is split at spaces; a word's share of the line is its share of the characters (a space counts
SPACE_UNITS), interpolated along the top and bottom edges of the line's quadrilateral, so words on a tilted line get
small boxes. Each word keeps `line`, the index of its OCR line: the layout (extractors/layout.py) never splits one OCR
line into column segments. Coordinates are rounded to 0.1 px, like the PDF text layer.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import logging
import math
import os
import statistics
import sys
from pathlib import Path

SPACE_UNITS = 0.5
UNCLIP = 1.6  # PP-OCR det unclip_ratio (RapidOCR 3.x default; js/pipeline/ocr.js)
LONG = 3.0          # a line at least 3x as wide as tall votes for the page angle
MIN_DESKEW = 0.5    # degrees; below this the boxes are kept as they are
TALL = 2.5          # a line taller than 2.5x the median line height is a watermark, not text
UNSET = object()

MODELS = [
    {"file": "ch_PP-OCRv5_det_mobile.onnx", "role": "det",
     "url": "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv5/det/"
            "ch_PP-OCRv5_det_mobile.onnx",
     "sha256": "4d97c44a20d30a81aad087d6a396b08f786c4635742afc391f6621f5c6ae78ae"},
    {"file": "latin_PP-OCRv5_rec_mobile.onnx", "role": "rec",
     "url": "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv5/rec/"
            "latin_PP-OCRv5_rec_mobile.onnx",
     "sha256": "b20bd37c168a570f583afbc8cd7925603890efbcdc000a59e22c269d160b5f5a"},
]


# ---------------------------------------------------------------- lines -> text layer (pure)

def _r(v: float) -> float:
    return round(v + 0.0, 1)


def _inset(box, unclip: float):
    """The quadrilateral without the detector's padding (corners moved inward by d along the box's own edges)."""
    p = [(float(q[0]), float(q[1])) for q in box]
    if unclip <= 0:
        return p
    W = math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1])
    H = math.hypot(p[3][0] - p[0][0], p[3][1] - p[0][1])
    k = unclip / 2
    a, b, c = 4 * (1 + k), -(1 + 2 * k) * (W + H), k * W * H
    disc = b * b - 4 * a * c
    if W <= 0 or H <= 0 or disc < 0:
        return p
    d = (-b - math.sqrt(disc)) / (2 * a)
    if d <= 0 or 2 * d >= min(W, H):
        return p
    ux, uy = (p[1][0] - p[0][0]) / W, (p[1][1] - p[0][1]) / W
    vx, vy = (p[3][0] - p[0][0]) / H, (p[3][1] - p[0][1]) / H
    su = (1, -1, -1, 1)
    sv = (1, 1, -1, -1)
    return [(x + d * (su[i] * ux + sv[i] * vx), y + d * (su[i] * uy + sv[i] * vy)) for i, (x, y) in enumerate(p)]


def _words(text: str, box, k: int) -> list[dict]:
    (x0, y0), (x1, y1), (x2, y2), (x3, y3) = box
    units = [SPACE_UNITS if c == " " else 1.0 for c in text]
    total = sum(units)
    out, pos, i = [], 0.0, 0
    while i < len(text):
        if text[i] == " ":
            pos += units[i]
            i += 1
            continue
        j = i
        while j < len(text) and text[j] != " ":
            j += 1
        a, b = pos / total, (pos + (j - i)) / total
        pts = [(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f) for f in (a, b)] + \
              [(x3 + (x2 - x3) * f, y3 + (y2 - y3) * f) for f in (a, b)]
        out.append({"text": text[i:j], "bbox": [_r(min(p[0] for p in pts)), _r(min(p[1] for p in pts)),
                                                _r(max(p[0] for p in pts)), _r(max(p[1] for p in pts))],
                    "line": k})
        pos += j - i
        i = j
    return out


def page_angle(boxes) -> float:
    """Median angle (degrees, y down) of the top edges of the long boxes; 0 when there are none."""
    angles = []
    for p in boxes:
        w = math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1])
        h = math.hypot(p[3][0] - p[0][0], p[3][1] - p[0][1])
        if w > 0 and w >= LONG * h:
            angles.append(math.degrees(math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0])))
    if not angles:
        return 0.0
    angles.sort()
    n = len(angles)
    return angles[n // 2] if n % 2 else (angles[n // 2 - 1] + angles[n // 2]) / 2


def _height(p) -> float:
    return math.hypot(p[3][0] - p[0][0], p[3][1] - p[0][1])


def _turn(box, deg: float, cx: float, cy: float):
    a = math.radians(-deg)
    c, s = math.cos(a), math.sin(a)
    return [(cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c) for x, y in box]


def layer_from_lines(doc_id: str, sha256: str, width: float, height: float, lines, engine: str, *,
                     unclip: float = UNCLIP) -> dict:
    """lines: [{text, score, box: [[x, y] x4: top-left, top-right, bottom-right, bottom-left]}] in reading order."""
    kept = []
    for ln in lines or []:
        t = " ".join((ln.get("text") or "").split())
        if t:
            kept.append((t, _inset(ln["box"], unclip)))
    hs = sorted(_height(b) for _, b in kept)
    if hs:
        n = len(hs)
        med = hs[n // 2] if n % 2 else (hs[n // 2 - 1] + hs[n // 2]) / 2
        kept = [(t, b) for t, b in kept if _height(b) <= TALL * med]
    deg = page_angle([b for _, b in kept])
    if abs(deg) < MIN_DESKEW:
        deg = 0.0
    words = []
    for k, (t, b) in enumerate(kept):
        words += _words(t, _turn(b, deg, width / 2, height / 2) if deg else b, k)
    return {"docId": doc_id, "sha256": sha256, "extractor": engine, "numPages": 1, "info": None,
            "pages": [{"page": 1, "width": width, "height": height, "deskew": _r(deg),
                       "text": "\n".join(t for t, _ in kept), "words": words}]}


def ocr_path(doc_path: str, folder: str = "ocr") -> str:
    """docs/<doc>.<ext> -> ocr/<doc>.json (sibling of textlayer/); folder="barcode" for decoded barcodes (B6d)."""
    head, _, name = doc_path.rpartition("docs/")
    return f"{head}{folder}/{name.rsplit('.', 1)[0]}.json"


# ---------------------------------------------------------------- engine

def model_dir() -> Path:
    return Path(os.environ.get("LEASE_OCR_MODELS") or Path.home() / ".cache" / "lease" / "ocr")


def _sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def models_ok(d: Path | None = None) -> bool:
    d = d or model_dir()
    return all((d / m["file"]).is_file() and _sha(d / m["file"]) == m["sha256"] for m in MODELS)


def fetch(d: Path | None = None) -> Path:
    import urllib.request
    d = d or model_dir()
    d.mkdir(parents=True, exist_ok=True)
    for m in MODELS:
        p = d / m["file"]
        if p.is_file() and _sha(p) == m["sha256"]:
            continue
        tmp = p.with_suffix(".part")
        urllib.request.urlretrieve(m["url"], tmp)
        if _sha(tmp) != m["sha256"]:
            tmp.unlink()
            raise RuntimeError(f"sha256 mismatch for {m['file']}")
        tmp.replace(p)
    return d


class RapidEngine:
    def __init__(self, d: Path):
        import rapidocr
        from rapidocr import LangDet, LangRec, ModelType, OCRVersion, RapidOCR
        from importlib.metadata import version
        self.name = f"ocr/rapidocr@{version('rapidocr')}"
        self._eng = RapidOCR(params={
            "Global.use_cls": False, "Global.log_level": "warning",
            "Det.model_path": str(d / MODELS[0]["file"]), "Det.ocr_version": OCRVersion.PPOCRV5,
            "Det.model_type": ModelType.MOBILE, "Det.lang_type": LangDet.CH,
            "Rec.model_path": str(d / MODELS[1]["file"]), "Rec.ocr_version": OCRVersion.PPOCRV5,
            "Rec.model_type": ModelType.MOBILE, "Rec.lang_type": LangRec.LATIN,
        })
        del rapidocr

    def lines(self, content: bytes):
        import io

        import numpy as np
        from PIL import Image, ImageOps
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(content))).convert("RGB")
        arr = np.asarray(img)[:, :, ::-1].copy()  # RGB -> BGR, as cv2.imread gives
        r = self._eng(arr)
        out = [{"text": t, "score": float(s), "box": [[float(x), float(y)] for x, y in b]}
               for b, t, s in zip(r.boxes if r.boxes is not None else [], r.txts or (), r.scores or ())]
        return img.width, img.height, out


# ---------------------------------------------------------------- OCRia-nano (optional)

def slope(items) -> float:
    """Page angle (radians, y down) from the centres of each long line's first and last word: OCRia's boxes are
    axis-aligned, so the tilt shows only in how the words climb. 0 when nothing is long enough."""
    angles = []
    for t in items:
        ws = t.words or []
        if len(ws) < 2:
            continue
        a, b = ws[0], ws[-1]
        dx = (b.x + b.width / 2) - (a.x + a.width / 2)
        if dx > 12 and dx >= LONG * min(a.height, b.height) / 2:
            angles.append(math.atan2((b.y + b.height / 2) - (a.y + a.height / 2), dx))
    return statistics.median(angles) if angles else 0.0


def ocria_lines(items, scale: float) -> list[dict]:
    """OCRia text items (axis-aligned boxes, points) -> the line shape layer_from_lines takes (quads, image pixels)."""
    th = slope(items)
    if abs(th) < math.radians(MIN_DESKEW):
        th = 0.0
    c, s = math.cos(th), math.sin(th)
    k = c * c - s * s
    out = []
    for t in items:
        w, h = t.width * scale, t.height * scale
        cx, cy = t.x * scale + w / 2, t.y * scale + h / 2
        if th:  # the tilted line's own width and height, from the box around it
            w, h = (w * c - h * abs(s)) / k, (h * c - w * abs(s)) / k
            h = h if h >= 4 else max(4.0, 0.4 * t.height * scale)  # a line tilted less than the page
        out.append({"text": t.text, "score": float(t.confidence or 0.0),
                    "box": [[cx + a * w / 2 * c - b * h / 2 * s, cy + a * w / 2 * s + b * h / 2 * c]
                            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]})
    return out


def is_mrz(text: str) -> bool:
    return text.count("<") >= 2


def ocria_dir() -> Path:
    root = os.environ.get("LITEPARSE_MODEL_DIR")
    return (Path(root) if root else Path.home() / ".cache" / "liteparse" / "models") / "ocria-nano"


def ocria_available() -> bool:
    try:
        import liteparse  # noqa: F401
    except ImportError:
        return False
    return (ocria_dir() / "manifest.json").is_file()


class OcriaEngine:
    """OCRia-nano for the page; `mrz` (RapidOCR) for a passport's machine-readable lines."""
    unclip = 0.0  # tight boxes

    def __init__(self, mrz):
        from liteparse import LiteParse
        v = json.loads((ocria_dir() / "manifest.json").read_text(encoding="utf-8")).get("version", "?")
        self._mrz = mrz
        self.name = f"ocr/ocria-nano@{v}" + (f"(mrz:{mrz.name.removeprefix('ocr/')})" if mrz else "")
        self._eng = LiteParse(ocr_backend="ocria-nano", emit_word_boxes=True, quiet=True)

    def lines(self, content: bytes):
        import io

        from PIL import Image, ImageOps
        img = ImageOps.exif_transpose(Image.open(io.BytesIO(content))).convert("RGB")
        buf = io.BytesIO()
        img.save(buf, "PNG", compress_level=1)
        page = self._eng.parse(buf.getvalue()).pages[0]
        out = ocria_lines(page.text_items, img.width / page.width)
        text = " ".join(ln["text"] for ln in out).upper()
        if self._mrz and (is_mrz(text) or "PASSPORT" in text or "PASSEPORT" in text):
            mrz = [{**ln, "box": _inset(ln["box"], UNCLIP)} for ln in self._mrz.lines(content)[2] if is_mrz(ln["text"])]
            if mrz:
                out = [ln for ln in out if not is_mrz(ln["text"])] + mrz
        return img.width, img.height, out


_engine = UNSET


def available() -> bool:
    try:
        import rapidocr  # noqa: F401
    except ImportError:
        return False
    return models_ok()


def engine():
    """The process-wide engine (built on first use), or None: LEASE_OCR=off, RapidOCR missing or models missing."""
    global _engine
    if _engine is UNSET:
        if os.environ.get("LEASE_OCR", "").lower() == "off":
            _engine = None
            return _engine
        eng = RapidEngine(model_dir()) if available() else None
        if os.environ.get("LEASE_OCR_ENGINE", "").lower() == "ocria-nano":
            if ocria_available():
                eng = OcriaEngine(eng)
            else:
                logging.getLogger(__name__).warning("LEASE_OCR_ENGINE=ocria-nano, but LiteParse or its models are not "
                                                    "installed; using %s", eng.name if eng else "no OCR")
        _engine = eng
    return _engine


def engine_name() -> str | None:
    """The engine that reads photos here ("ocria-nano@1.5.2(mrz:rapidocr@3.10.1)"), or None."""
    eng = _engine if _engine is not UNSET else engine()
    return eng.name.removeprefix("ocr/") if eng else None


def read(doc_id: str, content: bytes) -> dict | None:
    eng = _engine if _engine is not UNSET else engine()
    if eng is None:
        return None
    w, h, lines = eng.lines(content)
    return layer_from_lines(doc_id, hashlib.sha256(content).hexdigest(), w, h, lines, eng.name,
                            unclip=getattr(eng, "unclip", UNCLIP))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m lease_pipeline.ocr")
    ap.add_argument("--fetch", action="store_true", help="download the pinned models into model_dir()")
    a = ap.parse_args(argv)
    if a.fetch:
        print(f"models ok in {fetch()}")
    print("OCR available" if available() else "OCR not available (uv sync --extra ocr; --fetch)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
