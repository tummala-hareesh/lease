"""PDF text layer as words with positions: the one input both extractors (Python and js/pipeline) read.

Shape (ADR-001 parity: the JS side consumes the very same JSON, produced in the browser by
js/pipeline/pdfjs-textlayer.js from pdf.js getTextContent()):

    {"pages": [{"page": 1, "width": 612.0, "height": 792.0,
                "words": [{"text": "Gross", "x0": 60.0, "y0": 227.07, "x1": 87.5, "y1": 236.57}, ...]}]}

Coordinates are PDF points, top-left origin (the contract BBox convention), rounded to 2 decimals.
pdfplumber (MIT) reads the PDF; never PyMuPDF (AGPL, ADR-001 item 5).
"""
from __future__ import annotations

import io
import json
from pathlib import Path


def _r(x: float) -> float:
    return round(float(x), 2)


def from_pdf(data: bytes) -> dict:
    import pdfplumber  # lazy: only needed when a PDF is actually read

    pages = []
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for n, pg in enumerate(pdf.pages, 1):
            words = [{"text": w["text"], "x0": _r(w["x0"]), "y0": _r(w["top"]), "x1": _r(w["x1"]),
                      "y1": _r(w["bottom"])}
                     for w in pg.extract_words(x_tolerance=3, y_tolerance=3, keep_blank_chars=False)]
            pages.append({"page": n, "width": _r(pg.width), "height": _r(pg.height), "words": words})
    return {"pages": pages}


def dumps(layer: dict) -> bytes:
    return (json.dumps(layer, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8")


def load(path: str | Path) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def path_for(doc_path: str) -> str:
    """docs/<id>.pdf -> textlayer/<id>.json (also ../../personas/<p>/docs/<id>.pdf in variants)."""
    head, _, name = doc_path.rpartition("docs/")
    return f"{head}textlayer/{name.rsplit('.', 1)[0]}.json"
