"""Stage 2 Extract: route by source (ADR-003). PDF text layer -> per-type extractor; MRZ for passports.

A photo is read from its OCR text layer (lease_pipeline.ocr, B6b): the same per-type extractors, and every Field
names the engine first ("ocr/rapidocr@3.10.1+pdf_text/passport@0.1.0") so the evidence file says how a value was read
(the MRZ rules abstain on OCR'd MRZ until MRZ repair, B6c). A photo with no OCR layer and a PDF without a text layer
abstain: one Field per document with value None, confidence 0 and extractor "abstain/needs_ocr@<version>" so the
abstention and its reason are recorded rather than silently missing (ADR-002: unreadable fields abstain with a reason).
"""
from __future__ import annotations

from ..contract import Document, Field
from ..extractors import EXTRACTORS

STAGE_VERSION = "0.2.0"  # 0.2.0 (B6b): photos are read from their OCR layer
NEEDS_OCR = f"abstain/needs_ocr@{STAGE_VERSION}"


def abstain(doc: Document, name: str = "text") -> list[Field]:
    return [Field(doc_id=doc.id, name=name, value=None, extractor=NEEDS_OCR, confidence=0.0)]


def has_words(layer: dict | None) -> bool:
    return bool(layer) and any(p.get("words") for p in layer.get("pages", []))


def run(doc: Document, content: bytes | None = None, *, textlayer: dict | None = None) -> list[Field]:
    fn = EXTRACTORS.get(doc.type)
    if fn is None:
        return []
    if doc.source == "image":
        if not has_words(textlayer):
            return abstain(doc, "mrz" if doc.type == "passport" else "text")
        engine = textlayer["extractor"]
        return [f.model_copy(update={"extractor": f"{engine}+{f.extractor}"}) for f in fn(doc.id, textlayer)]
    if textlayer is None and content is not None:
        # B5's shared text-layer dump (pypdf + standard-14 metrics): the same JSON the fixtures carry.
        from ..textlayer import dump
        textlayer = dump(doc.id, content)
    if not has_words(textlayer):  # scanned PDF: no text layer
        return abstain(doc, "mrz" if doc.type == "passport" else "text")
    return fn(doc.id, textlayer)
