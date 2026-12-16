"""ADR-002: nine pure, versioned stages that take and return contract models."""
import hashlib
import re
from pathlib import Path

import pytest

from lease_pipeline.contract import Assessment, Comparison, Document, Field, Signal
from lease_pipeline.stages import (STAGES, admit, assess, classify, cross_doc_signals, extract, normalize,
                                   per_doc_signals, report, resolve)

PDF = (Path(__file__).resolve().parents[2] / "fixtures/personas/p01/docs/payslip-1-2026-03-13.pdf").read_bytes()
ALL = ("identity", "credit", "references", "income", "employment", "public")
PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 16


def test_nine_stages_in_adr_order_each_versioned():
    assert [n for n, _ in STAGES] == ["admit", "classify", "extract", "normalize", "resolve",
                                      "per_doc_signals", "cross_doc_signals", "assess", "report"]
    for name, mod in STAGES:
        assert re.fullmatch(r"\d+\.\d+\.\d+", mod.STAGE_VERSION), name
        assert callable(getattr(mod, "run")), name


def test_admit_requires_consent_and_hashes():
    with pytest.raises(PermissionError):
        admit.run(PDF, doc_id="d1", consented=())
    doc = admit.run(PDF, doc_id="d1", consented=ALL)
    assert isinstance(doc, Document)
    assert doc.sha256 == hashlib.sha256(PDF).hexdigest()
    assert doc.source == "pdf_text" and doc.type == "unknown"
    assert admit.run(PNG, doc_id="d2", consented=ALL).source == "image"


def test_admit_rejects_unknown_types_and_oversize():
    with pytest.raises(ValueError):
        admit.run(b"MZ\x90\x00 not a document", doc_id="d1", consented=ALL)
    with pytest.raises(ValueError):
        admit.run(PDF + b"\0" * (admit.MAX_BYTES + 1), doc_id="d1", consented=ALL)


def test_classify_extract_resolve_stubs_return_contract_models():
    doc = admit.run(PDF, doc_id="d1", consented=ALL)
    doc2 = classify.run(doc)
    assert isinstance(doc2, Document) and doc2.id == "d1"
    fields = extract.run(doc2, PDF)
    assert isinstance(fields, list) and all(isinstance(f, Field) for f in fields)
    comps = resolve.run([doc2], fields)
    assert isinstance(comps, list) and all(isinstance(c, Comparison) for c in comps)


def _f(name, value, doc="d1"):
    return Field(doc_id=doc, name=name, value=value, extractor="test", confidence=1.0)


def test_normalize_removes_sin_by_name_and_by_shape():
    """ADR-005 5g: SIN never stored, whatever the field is called."""
    fields = [_f("sin", "046 454 286"), _f("social_insurance_number", "046454286"),
              _f("box_12", "046-454-286"), _f("employer", "Example Foods Ltd"), _f("net_pay", 2400.0)]
    t4 = Document(id="d1", type="t4", type_confidence=1.0, source="pdf_text", sha256="0" * 64)
    out = normalize.run(fields, [t4])  # box 12 of a T4 is the SIN box: dropped by document type
    assert [f.name for f in out] == ["employer", "net_pay"]
    dumped = str([f.model_dump() for f in out])
    assert not re.search(r"\d{3}[ -]?\d{3}[ -]?\d{3}", dumped)


def test_signal_stages_and_assess_report():
    doc = admit.run(PDF, doc_id="d1", consented=ALL)
    sigs = per_doc_signals.run([doc], []) + cross_doc_signals.run([doc], [], [])
    assert all(isinstance(s, Signal) for s in sigs)
    fired = Signal(rule_id="D-MRZ-01", rule_version="1", status="fired", points=5, title="t", question="q?",
                   assessability="assessable")
    a = assess.run([fired], missing=["payslip"])
    assert isinstance(a, Assessment) and a.band == "medium" and a.missing == ["payslip"]
    assert assess.run([], missing=[]).band == "low"
    evidence = report.run(assess.evaluate([fired]), documents=[doc], fields=[], comparisons=[])
    assert evidence["disclaimer"] == report.DISCLAIMER
    assert evidence["assessment"]["band"] == "medium" and "outcome" not in evidence


@pytest.mark.parametrize("points,band", [(0, "low"), (2, "low"), (3, "medium"), (7, "medium"), (8, "high")])
def test_assess_bands_match_adr_004(points, band):
    # One high-precision family (the high band also needs strong evidence, ADR-004; see test_stage_assess.py).
    sigs = [Signal(rule_id="D-MRZ-01", rule_version="1", status="fired", points=1, title="t", question="q?",
                   assessability="assessable") for _ in range(points)]
    assert assess.run(sigs, missing=[]).band == band
