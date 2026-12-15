"""B6b: the OCR layer of every fixture photo -> fixtures/**/ocr/<doc>.json (`make ocr-fixtures`).

These are engine output, not generator output: `make fixtures` does not write them and `make fixtures-check` ignores
them. They pin what RapidOCR read so the goldens and the JS tests do not depend on the OCR engine of the machine
(onnxruntime floats differ slightly across CPUs). Rewrite them only when a photo, the models or RapidOCR change;
tests/test_ocr.py checks each one still belongs to its photo (sha256).

Each file is the text layer plus "lines" (the engine's raw lines), so --relayer rebuilds the words after a change to
lease_pipeline.ocr.layer_from_lines without running OCR again.

    python -m lease_pipeline.fixtures_gen.ocr_layers [--only-missing | --relayer]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys

from .. import goldens, ocr


def photos():
    for base in goldens.bases():
        for d in json.loads((base / "manifest.json").read_text(encoding="utf-8"))["documents"]:
            if not d["path"].endswith(".pdf"):
                yield base, d


def _write(out, tl: dict) -> None:
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(tl, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m lease_pipeline.fixtures_gen.ocr_layers")
    ap.add_argument("--only-missing", action="store_true")
    ap.add_argument("--relayer", action="store_true", help="rebuild words from the stored lines (no OCR)")
    a = ap.parse_args(argv)
    if a.relayer:
        n = 0
        for base, d in photos():
            out = (base / ocr.ocr_path(d["path"])).resolve()
            old = json.loads(out.read_text(encoding="utf-8"))
            pg = old["pages"][0]
            tl = ocr.layer_from_lines(old["docId"], old["sha256"], pg["width"], pg["height"], old["lines"],
                                      old["extractor"])
            _write(out, {**tl, "lines": old["lines"]})
            n += 1
        print(f"rebuilt {n} OCR layer(s)")
        return 0
    if ocr.engine() is None:
        print("OCR not available: uv sync --extra ocr && python -m lease_pipeline.ocr --fetch", file=sys.stderr)
        return 1
    n = 0
    for base, d in photos():
        out = (base / ocr.ocr_path(d["path"])).resolve()
        if a.only_missing and out.exists():
            continue
        content = (base / d["path"]).resolve().read_bytes()
        eng = ocr.engine()
        w, h, lines = eng.lines(content)
        tl = ocr.layer_from_lines(d["id"], hashlib.sha256(content).hexdigest(), w, h, lines, eng.name)
        _write(out, {**tl, "lines": lines})
        n += 1
        print(f"{out.relative_to(goldens.REPO)}: {len(tl['pages'][0]['words'])} words", file=sys.stderr)
    print(f"wrote {n} OCR layer(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
