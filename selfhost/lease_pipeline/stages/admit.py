"""Stage 0 Admit: only after consent; type sniff, size limit, sha256. Produces an untyped Document."""
from __future__ import annotations

import hashlib

from ..contract import Document

STAGE_VERSION = "0.1.0"
MAX_BYTES = 20 * 1024 * 1024

_MAGIC = ((b"%PDF-", "pdf_text"), (b"\x89PNG\r\n\x1a\n", "image"), (b"\xff\xd8\xff", "image"),
          (b"RIFF", "image"), (b"II*\x00", "image"), (b"MM\x00*", "image"))


def run(content: bytes, *, doc_id: str, consent_recorded: bool) -> Document:
    if not consent_recorded:
        raise PermissionError("consent for this document type must be recorded before it is read (ADR-005 5f)")
    if len(content) > MAX_BYTES:
        raise ValueError(f"file larger than {MAX_BYTES} bytes")
    source = next((s for magic, s in _MAGIC if content.startswith(magic)), None)
    if source is None:
        raise ValueError("not a PDF or a supported image")
    # pdf_text vs pdf_scan is decided once a text layer is looked for (stage 2); default to pdf_text.
    return Document(id=doc_id, type="unknown", type_confidence=0.0, source=source,
                    sha256=hashlib.sha256(content).hexdigest(), pages=None)
