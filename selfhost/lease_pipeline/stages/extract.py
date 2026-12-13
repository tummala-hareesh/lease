"""Stage 2 Extract: route by source (ADR-003). PDF text layer -> per-type extractor; MRZ for passports.

Images and PDFs without a text layer abstain until OCR lands (after the browser OCR spike): one Field per document
with value None, confidence 0 and extractor "abstain/needs_ocr@<version>" so the abstention and its reason are
recorded rather than silently missing (ADR-002: unreadable fields abstain with a reason).
"""
from __future__ import annotations

from ..contract import Document, Field
from ..extractors import EXTRACTORS

STAGE_VERSION = "0.1.0"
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
        return abstain(doc, "mrz" if doc.type == "passport" else "text")
    if textlayer is None and content is not None:
        # B5's shared text-layer dump (pypdf + standard-14 metrics): the same JSON the fixtures carry.
        from ..fixtures_gen.textlayer import dump
        textlayer = dump(doc.id, content)
    if not has_words(textlayer):  # scanned PDF: no text layer
        return abstain(doc, "mrz" if doc.type == "passport" else "text")
    return fn(doc.id, textlayer)
