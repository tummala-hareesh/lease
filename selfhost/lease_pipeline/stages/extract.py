"""Stage 2 Extract: route by source (PDF text layer / MRZ / DL barcode / OCR). Stub: no fields yet (B6)."""
from __future__ import annotations

from ..contract import Document, Field

STAGE_VERSION = "0.0.1"


def run(doc: Document, content: bytes) -> list[Field]:
    return []
