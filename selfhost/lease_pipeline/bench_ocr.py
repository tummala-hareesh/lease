"""B6b: field accuracy on photos (`make bench-report`). Each persona photo is read from its committed OCR layer
(fixtures/**/ocr/, RapidOCR) and compared with what the same document's PDF text layer gives (the photo is a picture of
that PDF). Per type, degradation and part (printed fields, MRZ):

    total   fields the PDF gives          read    fields the photo gave a value for
    exact   read and equal to the PDF's   wrong   read but not close to the PDF's (difflib ratio < 0.85: another
                                                  field's value, not an OCR character slip)

The browser's own engine is held to these within a tolerance by tests/e2e/ocr.spec.js (research 08: no byte parity).
"""
from __future__ import annotations

import difflib
import json
from pathlib import Path

from .extractors import EXTRACTORS
from .goldens import FIXTURES


def _load(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def _close(a, b) -> bool:
    if isinstance(a, bool) or isinstance(b, bool):
        return a == b
    return difflib.SequenceMatcher(None, str(a), str(b)).ratio() >= 0.85


def photo_accuracy(root: Path = FIXTURES) -> list[dict]:
    acc: dict[tuple, dict] = {}
    for base in sorted((root / "personas").iterdir()):
        for d in _load(base / "manifest.json")["documents"]:
            if d.get("role") != "photo_variant" or not (base / "textlayer" / f"{d['of']}.json").exists():
                continue  # a photo of a photo (the tilted licence back): barcode_accuracy
            fn = EXTRACTORS[d["type"]]
            want = {f.name: f.value for f in fn(d["of"], _load(base / "textlayer" / f"{d['of']}.json"))}
            got = {f.name: f.value for f in fn(d["id"], _load(base / "ocr" / f"{d['id']}.json"))}
            for name, v in want.items():
                part = "mrz" if name.startswith("mrz") else "printed"
                r = acc.setdefault((d["type"], d["degradation"], part),
                                   {"type": d["type"], "degradation": d["degradation"], "part": part,
                                    "total": 0, "read": 0, "exact": 0, "wrong": 0})
                r["total"] += 1
                if got.get(name) is not None:
                    r["read"] += 1
                    r["exact"] += got[name] == v
                    r["wrong"] += not _close(got[name], v)
    return [acc[k] for k in sorted(acc)]


def barcode_accuracy(root: Path = FIXTURES) -> dict:
    """B6d: licence back photos (fixtures/**/barcode/, zxing-cpp with the rotation sweep) against expected/fields.json."""
    from .extractors import aamva
    from .ocr import ocr_path
    out = {"photos": 0, "decoded": 0, "fields": 0, "exact": 0, "swept": 0}
    for base in sorted((root / "personas").iterdir()):
        want = {f["name"]: f["value"] for f in _load(base / "expected" / "fields.json")
                if f["docId"] == "drivers_licence-back"}
        for d in _load(base / "manifest.json")["documents"]:
            if not d["id"].startswith("drivers_licence-back"):
                continue
            out["photos"] += 1
            code = base / ocr_path(d["path"], "barcode")
            if not code.exists():
                continue
            c = _load(code)
            out["decoded"] += 1
            out["swept"] += c["angle"] != 0
            got = {f.name: f.value for f in aamva.fields(d["id"], c["text"])}
            out["fields"] += len(want)
            out["exact"] += sum(got.get(k) == v for k, v in want.items())
    return out


def photo_report(root: Path = FIXTURES) -> str:
    rows = ["## Photos (B6b): fields read by OCR vs the same document's PDF", "",
            "| type | degradation | part | fields | read | exact | wrong |", "|---|---|---|---|---|---|---|"]
    for r in photo_accuracy(root):
        rows.append(f"| {r['type']} | {r['degradation']} | {r['part']} | {r['total']} | {r['read']} | "
                    f"{r['exact']} ({100 * r['exact'] // max(1, r['total'])} %) | {r['wrong']} |")
    rows += ["", "MRZ (B6c): OCR'd lines are repaired by position; the MRZ names are read only when line 1 needed no "
                 "repair (no check digit covers them), so a missing MRZ name is on purpose."]
    b = barcode_accuracy(root)
    rows += ["", f"Licence backs (B6d): {b['decoded']}/{b['photos']} photos decoded ({b['swept']} only with the rotation "
                 f"sweep); barcode fields exact {b['exact']}/{b['fields']}."]
    return "\n".join(rows)
