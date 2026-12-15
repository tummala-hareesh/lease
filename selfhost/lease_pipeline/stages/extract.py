"""Stage 2 Extract: route by source (ADR-003). PDF text layer -> per-type extractor; MRZ for passports.

A photo is read from its OCR text layer (lease_pipeline.ocr, B6b): the same per-type extractors, and every Field
names the engine first ("ocr/rapidocr@3.10.1+pdf_text/passport@0.1.0") so the evidence file says how a value was read
(B6c repairs an OCR'd MRZ first). The back of a licence is read from its PDF417 barcode (lease_pipeline.barcode, B6d):
barcode* Fields named after the decoder ("barcode/zxing-cpp@3.2.2+aamva/drivers_licence@0.1.0"). A photo with no OCR layer and a PDF without a text layer
abstain: one Field per document with value None, confidence 0 and extractor "abstain/needs_ocr@<version>" so the
abstention and its reason are recorded rather than silently missing (ADR-002: unreadable fields abstain with a reason).
"""
from __future__ import annotations

from ..contract import Document, Field
from ..extractors import EXTRACTORS, aamva

STAGE_VERSION = "0.4.0"  # 0.2.0 (B6b): photos read from their OCR layer; 0.3.0 (B6d): licence barcodes;
# 0.4.0 (B14): T4, Notice of Assessment, credit report
NEEDS_OCR = f"abstain/needs_ocr@{STAGE_VERSION}"


def abstain(doc: Document, name: str = "text") -> list[Field]:
    return [Field(doc_id=doc.id, name=name, value=None, extractor=NEEDS_OCR, confidence=0.0)]


def has_words(layer: dict | None) -> bool:
    return bool(layer) and any(p.get("words") for p in layer.get("pages", []))


def _prefixed(engine: str, fields: list[Field]) -> list[Field]:
    return [f.model_copy(update={"extractor": f"{engine}+{f.extractor}"}) for f in fields]


def run(doc: Document, content: bytes | None = None, *, textlayer: dict | None = None,
        barcode: dict | None = None) -> list[Field]:
    fn = EXTRACTORS.get(doc.type)
    if fn is None:
        return []
    if doc.source == "image":
        coded = _prefixed(barcode["engine"], aamva.fields(doc.id, barcode["text"])) \
            if barcode and doc.type == "drivers_licence" else []
        if not has_words(textlayer):
            return coded or abstain(doc, "mrz" if doc.type == "passport" else "text")
        return _prefixed(textlayer["extractor"], fn(doc.id, textlayer)) + coded
    if textlayer is None and content is not None:
        # B5's shared text-layer dump (pypdf + standard-14 metrics): the same JSON the fixtures carry.
        from ..textlayer import dump
        textlayer = dump(doc.id, content)
    if not has_words(textlayer):  # scanned PDF: no text layer
        return abstain(doc, "mrz" if doc.type == "passport" else "text")
    return fn(doc.id, textlayer)
