"""B6d D-DL-02: the licence back's barcode against every licence front (shared cases: tests/parity/dl-barcode-cases.json,
also read by tests/pipeline-per-doc-signals.test.js)."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from lease_pipeline.contract import Document, Field
from lease_pipeline.rules.licence import LicenceBarcodeRule
from lease_pipeline.stages.per_doc_signals import DEFAULT_RULES

C = json.loads((Path(__file__).resolve().parents[2] / "tests" / "parity" / "dl-barcode-cases.json").read_text("utf-8"))


def case_inputs(case):
    docs, fields = [], []
    for d in case["docs"]:
        back = "front" not in d and d["id"].startswith("b")
        source = d.get("source", "image")
        docs.append(Document(id=d["id"], type="drivers_licence", type_confidence=1.0, source=source, sha256="0" * 64,
                             pages=1))
        values = {**C["back"], **d.get("back", {})} if back else {**C["front"], **d.get("front", {})}
        ext = "barcode/zxing@test+aamva/drivers_licence@0.1.0" if back else \
            ("ocr/rapidocr@test+pdf_text/drivers_licence@0.1.0" if source == "image" else "pdf_text/drivers_licence@0.1.0")
        fields += [Field(doc_id=d["id"], name=k, value=v, page=1, extractor=ext, confidence=1.0) for k, v in values.items()]
    return docs, fields


def test_rule_identity_and_registered():
    r = LicenceBarcodeRule()
    assert (r.rule_id, r.rule_version, r.points) == ("D-DL-02", "1", 5)
    assert any(isinstance(x, LicenceBarcodeRule) for x in DEFAULT_RULES)


@pytest.mark.parametrize("case", C["cases"], ids=[c["name"] for c in C["cases"]])
def test_shared_cases(case):
    docs, fields = case_inputs(case)
    rule = LicenceBarcodeRule()
    for d in docs:
        s = rule.evaluate(d, fields)
        want = case["expect"][d.id]
        assert (s.status if s else None) == want, d.id
        if want == "abstained":
            assert s.evidence[0].text == C["reasons"][case["reason"]] and s.points == 0
        if want == "fired":
            assert s.points == 5
            if "evidence" in case:
                assert [e.text for e in s.evidence] == case["evidence"]


def test_d_dl_01_leaves_the_back_alone():
    """The back has no printed licence number: D-DL-01 gives it no signal (no abstention noise); D-DL-02 judges it."""
    from lease_pipeline.rules.licence import OntarioLicenceNumberRule
    docs, fields = case_inputs(C["cases"][0])
    rule = OntarioLicenceNumberRule()
    assert rule.evaluate(docs[1], fields) is None
    assert rule.evaluate(docs[0], fields).status == "passed"
