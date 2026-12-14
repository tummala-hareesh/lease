"""B5 stage 0 Admit (ADR-002): consent first (ADR-005 5f), magic-byte sniff, size/page limits, encrypted and
over-complex PDFs refused, sha256, pdf_text vs pdf_scan by text layer, pdfMeta basics. Golden: every fixture
document admits to the Document in its expected/documents.json (source, sha256, pages, file-derived pdfMeta)."""
from __future__ import annotations

import hashlib
import io
import json
import re
from pathlib import Path

import pytest

from lease_pipeline import pipeline_constants as K
from lease_pipeline.contract import Document
from lease_pipeline.stages import admit

REPO = Path(__file__).resolve().parents[2]
FIX = REPO / "fixtures"
BASES = sorted([*(FIX / "personas").iterdir(), *(FIX / "variants").iterdir()])
ALL = ("identity", "credit", "references", "income", "employment", "public")
P01 = FIX / "personas" / "p01" / "docs"
PAYSLIP = (P01 / "payslip-1-2026-03-13.pdf").read_bytes()
JPEG = (P01 / "passport-photo-blur.jpg").read_bytes()
PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 32
HEIC = b"\0\0\0\x18ftypheic\0\0\0\0mif1heic" + b"\0" * 16
META_KEYS = ("creator", "creationDate", "modDate", "revisions", "signed", "fontSubsets")


def refusal(content, **kw):
    kw.setdefault("doc_id", "d1")
    kw.setdefault("consented", ALL)
    with pytest.raises(admit.Refusal) as e:
        admit.run(content, **kw)
    return e.value


def blank_pdf(pages: int = 1, text: str | None = None) -> bytes:
    from reportlab.pdfgen.canvas import Canvas
    buf = io.BytesIO()
    c = Canvas(buf, invariant=1)
    for _ in range(pages):
        if text:
            c.drawString(72, 720, text)
        c.showPage()
    c.save()
    return buf.getvalue()


# ---------- shared constants (JS mirror) ----------


def js_object(rel: str, name: str):
    src = (REPO / rel).read_text(encoding="utf-8")
    m = re.search(r"const " + name + r" = (\{.*?\n\});", src, re.S)
    assert m, f"{name} literal not found in {rel}"
    return json.loads(m.group(1))


def test_limits_purposes_and_refusals_equal_the_js_constants():
    js = js_object("js/pipeline/constants.js", "LEASE_PIPELINE")
    assert js == K.as_json()
    assert K.MAX_BYTES == 20 * 1024 * 1024 and K.MAX_PAGES == 30


def test_purpose_by_type_mirrors_the_browser_doc_purpose_map():
    """Same semantics as js/consent.js DOC_PURPOSE, keyed by contract document type."""
    assert K.PURPOSE_BY_TYPE["passport"] == K.PURPOSE_BY_TYPE["drivers_licence"] == "identity"
    for t in ("payslip", "bank_statement", "employment_letter", "notice_of_assessment", "t4"):
        assert K.PURPOSE_BY_TYPE[t] == "income", t
    assert K.PURPOSE_BY_TYPE["credit_report"] == "credit"
    assert K.PURPOSE_BY_TYPE["previous_lease"] == "references"
    assert K.PURPOSE_BY_TYPE["unknown"] is None
    from typing import get_args
    from lease_pipeline.contract.models import DocumentType
    assert set(K.PURPOSE_BY_TYPE) == set(get_args(DocumentType))


# ---------- consent first ----------


def test_no_consent_at_all_refuses_before_anything_is_read():
    r = refusal(PAYSLIP, consented=())
    assert isinstance(r, PermissionError) and r.code == "consent_missing"
    assert refusal(b"MZ garbage", consented=()).code == "consent_missing", "consent is checked before the sniff"


def test_declared_type_needs_its_own_purpose():
    assert refusal(PAYSLIP, consented=("identity",), declared_type="payslip").code == "consent_missing"
    doc = admit.run(PAYSLIP, doc_id="d1", consented=("income",), declared_type="payslip")
    assert doc.type == "unknown", "admit never types a document; classify does"


def test_type_not_known_yet_admits_with_any_purpose_then_rechecks_after_classify():
    doc = admit.run(PAYSLIP, doc_id="d1", consented=("identity",))
    typed = doc.model_copy(update={"type": "payslip", "type_confidence": 0.9})
    r = admit.recheck_consent(typed, ("identity",))
    assert r is not None and r.code == "consent_missing" and "Income" in r.message
    assert admit.recheck_consent(typed, ("identity", "income")) is None
    assert admit.recheck_consent(doc, ("identity",)) is None, "still unknown: no purpose, nothing to re-check"


# ---------- sniff, limits, PDFs ----------


def test_pdf_jpeg_png_admitted_and_hashed():
    d = admit.run(PAYSLIP, doc_id="d1", consented=ALL)
    assert isinstance(d, Document) and d.sha256 == hashlib.sha256(PAYSLIP).hexdigest()
    assert (d.source, d.pages, d.type, d.type_confidence) == ("pdf_text", 1, "unknown", 0.0)
    for img in (JPEG, PNG):
        i = admit.run(img, doc_id="d2", consented=ALL)
        assert (i.source, i.pages, i.pdf_meta) == ("image", None, None)


def test_heic_refused_with_convert_message_and_other_types_refused():
    r = refusal(HEIC)
    assert r.code == "heic" and "JPEG" in r.message and "PDF" in r.message
    assert refusal(b"\0\0\0\x18ftypmif1" + b"\0" * 20).code == "heic"
    for junk in (b"MZ\x90\x00 exe", b"PK\x03\x04 zip/docx", b"GIF89a....", b"RIFF\0\0\0\0WEBPVP8 ", b"II*\x00tiff",
                 b"hello, plain text"):
        assert refusal(junk).code == "unsupported_type", junk


def test_empty_and_oversize_refused():
    assert refusal(b"").code == "empty"
    assert refusal(PAYSLIP + b"\0" * K.MAX_BYTES).code == "too_large"


def test_encrypted_pdf_refused_politely():
    from pypdf import PdfReader, PdfWriter
    w = PdfWriter(clone_from=PdfReader(io.BytesIO(PAYSLIP)))
    w.encrypt(user_password="", owner_password="owner")
    buf = io.BytesIO()
    w.write(buf)
    r = refusal(buf.getvalue())
    assert r.code == "encrypted" and "password" in r.message.lower()


def test_page_limit():
    assert admit.run(blank_pdf(K.MAX_PAGES, "x" * 40), doc_id="d", consented=ALL).pages == K.MAX_PAGES
    assert refusal(blank_pdf(K.MAX_PAGES + 1)).code == "too_many_pages"


def test_pdf_bomb_guard_counts_objects_and_streams_before_parsing():
    objs = b"".join(b"%d 0 obj\n<<>>\nendobj\n" % i for i in range(K.MAX_PDF_OBJECTS + 1))
    assert refusal(b"%PDF-1.7\n" + objs + b"%%EOF\n").code == "pdf_too_complex"
    streams = b"".join(b"%d 0 obj\n<</Length 1>>stream\nx\nendstream\nendobj\n" % i
                       for i in range(K.MAX_PDF_STREAMS + 1))
    assert refusal(b"%PDF-1.7\n" + streams + b"%%EOF\n").code == "pdf_too_complex"
    assert admit.structure_counts(PAYSLIP)["objects"] < 50


def test_broken_pdf_refused_as_unreadable():
    assert refusal(b"%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n").code == "pdf_unreadable"


def test_pdf_scan_when_no_text_layer():
    assert admit.run(blank_pdf(2), doc_id="d", consented=ALL).source == "pdf_scan"
    assert admit.run(blank_pdf(1, "Earnings statement for the period"), doc_id="d", consented=ALL).source == \
        "pdf_text"


def test_refusal_is_structured_and_try_run_never_raises():
    out = admit.try_run(HEIC, doc_id="d1", consented=ALL)
    assert out["document"] is None and out["refusal"] == {"code": "heic", "message": K.REFUSALS["heic"]}
    ok = admit.try_run(PAYSLIP, doc_id="d1", consented=ALL)
    assert ok["refusal"] is None and Document.model_validate(ok["document"]).id == "d1"


def test_pdf_date_to_iso():
    assert admit.pdf_date("D:20260412191200-04'00'") == "2026-04-12T19:12:00-04:00"
    assert admit.pdf_date("D:20260202030000Z") == "2026-02-02T03:00:00+00:00"
    assert admit.pdf_date("D:2026") is None and admit.pdf_date(None) is None


# ---------- golden: every fixture document ----------


def _docs():
    for base in BASES:
        expected = {d["id"]: d for d in json.loads((base / "expected" / "documents.json").read_text())}
        for m in json.loads((base / "manifest.json").read_text())["documents"]:
            yield base, m, expected[m["id"]]


@pytest.mark.parametrize("base", BASES, ids=lambda b: b.name)
def test_every_fixture_document_admits_to_its_expected_document(base):
    for b, m, exp in (x for x in _docs() if x[0] == base):
        data = (b / m["path"]).read_bytes()
        doc = admit.run(data, doc_id=m["id"], name=Path(m["path"]).name, consented=ALL)
        got = doc.model_dump(mode="json", by_alias=True)
        for k in ("id", "source", "sha256", "pages"):
            assert got[k] == exp[k], (m["id"], k)
        if exp["pdfMeta"] is None:
            assert got["pdfMeta"] is None
        else:
            assert {k: got["pdfMeta"].get(k) for k in META_KEYS} == {k: exp["pdfMeta"].get(k) for k in META_KEYS}, \
                m["id"]
            # the signer appends itself to the Producer (signed_pdf: "...; pyHanko 0.38.2"); the file is the truth
            assert got["pdfMeta"]["producer"].startswith(exp["pdfMeta"]["producer"]), m["id"]


def test_stage_version_bumped():
    assert admit.STAGE_VERSION == "1.1.0"  # 1.1.0 (B8b): pdfMeta.fontSubsets


def test_font_subsets_are_read_from_the_raw_bytes():
    """X-META-02 input: embedded subset fonts (6 capitals + "+"), sorted, space separated; base-14 fonts are not
    embedded and do not count; no subsets -> no key (the fixtures' standard fonts keep their pdfMeta unchanged)."""
    raw = (b"%PDF-1.4\n1 0 obj << /Type /Font /BaseFont /QWERTY+ArialMT >> endobj\n"
           b"2 0 obj << /Type /Font /BaseFont/ABCDEF+Arial-BoldMT /Subtype /TrueType >> endobj\n"
           b"3 0 obj << /Type /Font /BaseFont /Helvetica >> endobj\n"
           b"4 0 obj << /BaseFont /QWERTY+ArialMT >> endobj\n%%EOF\n")
    assert admit.font_subsets(raw) == "ABCDEF+Arial-BoldMT QWERTY+ArialMT"
    assert admit.font_subsets(PAYSLIP) is None
    assert admit.pdf_meta({}, raw)["fontSubsets"] == "ABCDEF+Arial-BoldMT QWERTY+ArialMT"
    assert "fontSubsets" not in admit.pdf_meta({}, PAYSLIP)
