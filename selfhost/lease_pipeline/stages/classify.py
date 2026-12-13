"""Stage 1 Classify: rules first, user can override. Stub: leaves the Document unknown (B5)."""
from __future__ import annotations

from ..contract import Document

STAGE_VERSION = "0.0.1"


def run(doc: Document, text: str = "") -> Document:
    return doc
