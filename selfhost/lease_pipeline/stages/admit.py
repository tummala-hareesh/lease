"""Stage 0 Admit (ADR-002): consent first (ADR-005 5f), magic-byte sniff, size/page limits, sha256.

Produces an untyped contract Document (type "unknown"; stage 1 types it) or raises a structured Refusal.
Browser twin: js/pipeline/admit.js. Limits, purposes and messages: lease_pipeline.pipeline_constants (= JS).

Order of checks: consent -> empty/size -> sniff (HEIC gets its own message) -> PDF only: encrypted, object/stream
caps (raw bytes, before any parser) -> parse (pypdf) -> page limit -> text layer (pdf_text vs pdf_scan).

Consent before the type is known: a declared type must have its purpose consented; with no declared type, at least
one purpose must be consented, and recheck_consent() runs again once classify has typed the document (the same
two gates the browser uses in js/doc-reader.js).
"""
from __future__ import annotations

import hashlib
import io
import re
from collections.abc import Iterable

from ..contract import Document
from ..pipeline_constants import (MAX_BYTES, MAX_PAGES, MAX_PDF_OBJECTS, MAX_PDF_STREAMS, MIN_TEXT_CHARS,
                                  PURPOSE_BY_TYPE, PURPOSE_LABELS, REFUSALS)

STAGE_VERSION = "1.1.0"  # 1.1.0 (B8b): pdfMeta.fontSubsets for X-META-02
__all__ = ["STAGE_VERSION", "MAX_BYTES", "Refusal", "ConsentRefusal", "run", "try_run", "sniff", "consent_check",
           "recheck_consent", "structure_counts", "pdf_date", "pdf_meta", "font_subsets"]

_HEIF_BRANDS = {b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"hevm", b"hevs", b"mif1", b"msf1"}
_WS = re.compile(r"\s")


class Refusal(ValueError):
    """A file admit will not read. `code` is stable (shared with JS); `message` is shown to the landlord."""

    def __init__(self, code: str, message: str | None = None, purpose: str | None = None):
        self.code, self.message, self.purpose = code, message or REFUSALS[code], purpose
        super().__init__(self.message)

    def to_dict(self) -> dict:
        d = {"code": self.code, "message": self.message}
        if self.purpose:
            d["purpose"] = self.purpose
        return d


class ConsentRefusal(Refusal, PermissionError):
    pass


def sniff(content: bytes) -> str | None:
    """pdf | jpeg | png | heic, from magic bytes only (the declared name and MIME type are not trusted)."""
    if content.startswith(b"%PDF-"):
        return "pdf"
    if content.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if content[4:8] == b"ftyp" and content[8:12] in _HEIF_BRANDS:
        return "heic"
    return None


def consent_check(consented: Iterable[str], doc_type: str | None = None) -> ConsentRefusal | None:
    have = set(consented or ())
    if doc_type and doc_type != "unknown":
        purpose = PURPOSE_BY_TYPE.get(doc_type)
        if purpose is None or purpose in have:
            return None
        return ConsentRefusal("consent_missing",
                              REFUSALS["consent_missing"].replace("{purpose}", PURPOSE_LABELS[purpose]), purpose)
    return None if have else ConsentRefusal("consent_missing", REFUSALS["consent_none"])


def recheck_consent(doc: Document, consented: Iterable[str]) -> ConsentRefusal | None:
    """After classify: the typed document's own purpose must be consented, or everything read is dropped."""
    return consent_check(consented, doc.type)


_OBJ = re.compile(rb"\d+\s+\d+\s+obj\b")
_STREAM = re.compile(rb"(?<!end)stream\r?\n")
_ENCRYPT = re.compile(rb"/Encrypt[\s/<\d]")


def structure_counts(content: bytes) -> dict[str, int]:
    """Indirect objects and streams in the raw bytes, and incremental-update revisions (%%EOF markers)."""
    return {"objects": len(_OBJ.findall(content)), "streams": len(_STREAM.findall(content)),
            "revisions": content.count(b"%%EOF")}


_PDF_DATE = re.compile(r"^D:(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:(Z)|([+-])(\d{2})'?(\d{2})'?)?")


def pdf_date(raw: str | None) -> str | None:
    """PDF date string -> ISO 8601 (D:20260412191200-04'00' -> 2026-04-12T19:12:00-04:00); None if not a full one."""
    m = _PDF_DATE.match(raw or "")
    if not m:
        return None
    y, mo, d, h, mi, s, z, sign, oh, om = m.groups()
    tz = "+00:00" if z else (f"{sign}{oh}:{om}" if sign else "")
    return f"{y}-{mo}-{d}T{h}:{mi}:{s}{tz}"


_SUBSET = re.compile(rb"/BaseFont\s*/([A-Z]{6}\+[^\s/\[\]<>(){}%]+)")


def font_subsets(content: bytes) -> str | None:
    """Embedded subset font names ("ABCDEF+Arial-BoldMT"), sorted and space separated, from the raw bytes; None if
    there are none. Font dictionaries inside compressed object streams are not seen (then: None, not a finding)."""
    names = sorted({m.decode("latin-1") for m in _SUBSET.findall(content)})
    return " ".join(names) or None


def pdf_meta(info: dict, content: bytes) -> dict:
    """pdfMeta basics, from the document info (as pdf.js getMetadata().info gives it) and the raw bytes.
    `fontSubsets` only when the file embeds subset fonts (X-META-02)."""
    def s(k):
        v = info.get(k)
        return str(v) if v is not None else None
    out = {"producer": s("Producer"), "creator": s("Creator"), "creationDate": pdf_date(s("CreationDate")),
           "modDate": pdf_date(s("ModDate")), "revisions": structure_counts(content)["revisions"],
           "signed": b"/ByteRange" in content}
    if subsets := font_subsets(content):
        out["fontSubsets"] = subsets
    return out


def _pdf_info(content: bytes) -> tuple[int, int, dict]:
    """(pages, non-space text characters, info dict) via pypdf (BSD); raises Refusal('pdf_unreadable')."""
    try:
        from pypdf import PdfReader
        r = PdfReader(io.BytesIO(content))
        if r.is_encrypted:
            raise Refusal("encrypted")
        pages = len(r.pages)
        if pages > MAX_PAGES:
            raise Refusal("too_many_pages")
        if pages < 1:
            raise Refusal("pdf_unreadable")
        chars = sum(len(_WS.sub("", p.extract_text() or "")) for p in r.pages)
        meta = r.metadata or {}
        info = {k: meta.get("/" + k) for k in ("Producer", "Creator", "CreationDate", "ModDate")}
    except Refusal:
        raise
    except Exception as e:  # any parser failure on an untrusted file
        raise Refusal("pdf_unreadable") from e
    return pages, chars, info


def run(content: bytes, *, doc_id: str, name: str = "", consented: Iterable[str] = (),
        declared_type: str | None = None) -> Document:
    refusal = consent_check(consented, declared_type)
    if refusal:
        raise refusal
    if not content:
        raise Refusal("empty")
    if len(content) > MAX_BYTES:
        raise Refusal("too_large")
    kind = sniff(content)
    if kind is None and name.lower().endswith((".heic", ".heif")):
        kind = "heic"
    if kind == "heic":
        raise Refusal("heic")
    if kind is None:
        raise Refusal("unsupported_type")
    sha = hashlib.sha256(content).hexdigest()
    if kind != "pdf":
        return Document(id=doc_id, type="unknown", type_confidence=0.0, source="image", sha256=sha, pages=None)
    if _ENCRYPT.search(content):
        raise Refusal("encrypted")
    counts = structure_counts(content)
    if counts["objects"] > MAX_PDF_OBJECTS or counts["streams"] > MAX_PDF_STREAMS:
        raise Refusal("pdf_too_complex")
    pages, chars, info = _pdf_info(content)
    return Document(id=doc_id, type="unknown", type_confidence=0.0,
                    source="pdf_text" if chars >= MIN_TEXT_CHARS else "pdf_scan", sha256=sha, pages=pages,
                    pdf_meta=pdf_meta(info, content))


def try_run(content: bytes, **kw) -> dict:
    """{"document": Document JSON | None, "refusal": {code, message[, purpose]} | None}; never raises a Refusal."""
    try:
        return {"document": run(content, **kw).model_dump(mode="json", by_alias=True), "refusal": None}
    except Refusal as r:
        return {"document": None, "refusal": r.to_dict()}
