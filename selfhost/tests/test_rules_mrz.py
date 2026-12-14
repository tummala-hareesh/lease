"""D-MRZ-01 (ADR-004) as a contract-level rule: Document + Fields in, one Signal out (fired|passed|abstained)."""
import json
from pathlib import Path

from lease_pipeline.contract import Document, Field, Signal
from lease_pipeline.rules import RULESET_VERSION
from lease_pipeline.rules.mrz import MrzCheckDigitRule, MrzPrintedPageRule, mrz_check_ok, parse_td3

ICAO = ["P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<", "L898902C36UTO7408122F1204159ZE184226B<<<<<10"]
PASSPORT = Document(id="p1", type="passport", type_confidence=1.0, source="pdf_text", sha256="0" * 64, pages=1)
PAYSLIP = Document(id="s1", type="payslip", type_confidence=1.0, source="pdf_text", sha256="1" * 64, pages=1)


def mrz_field(lines, doc="p1"):
    return Field(doc_id=doc, name="mrz", value="\n".join(lines), page=1, extractor="mrz", confidence=1.0)


def test_icao_specimen_including_composite():
    f = parse_td3(ICAO)
    assert f["mrz_valid"] is True and f["composite_valid"] is True and f["name"] == "Anna Maria Eriksson"
    assert mrz_check_ok("L898902C3", "6") and not mrz_check_ok("L898902C3", "7")


def test_rule_identity():
    r = MrzCheckDigitRule()
    assert (r.rule_id, r.rule_version, r.points) == ("D-MRZ-01", "2", 5)
    assert RULESET_VERSION == "ON-2026.12"


def test_passes_on_valid_mrz():
    s = MrzCheckDigitRule().evaluate(PASSPORT, [mrz_field(ICAO)])
    assert isinstance(s, Signal) and s.status == "passed" and s.points == 0 and s.question


def test_fires_on_bad_document_number_digit_with_evidence():
    bad = [ICAO[0], ICAO[1][:9] + "7" + ICAO[1][10:]]
    s = MrzCheckDigitRule().evaluate(PASSPORT, [mrz_field(bad)])
    assert s.status == "fired" and s.points == 5 and s.assessability == "assessable"
    assert s.evidence[0].doc_id == "p1" and s.evidence[0].page == 1 and bad[1] in s.evidence[0].text
    assert s.question.endswith("?") and s.source_link


def test_fires_on_bad_composite_only():
    bad = [ICAO[0], ICAO[1][:43] + "9"]
    s = MrzCheckDigitRule().evaluate(PASSPORT, [mrz_field(bad)])
    assert s.status == "fired"


def test_abstains_when_unreadable_or_missing():
    for fields in ([], [mrz_field(["garbage", "more garbage"])]):
        s = MrzCheckDigitRule().evaluate(PASSPORT, fields)
        assert s.status == "abstained" and s.points == 0 and s.assessability == "unassessable"


def test_not_applicable_to_other_documents():
    assert MrzCheckDigitRule().evaluate(PAYSLIP, []) is None


def test_ocr_read_mrz_abstains_never_fires():
    """B11 + spike 08: OCR reads only about half of MRZ lines exactly. Until MRZ repair exists, an MRZ from a photo or
    scan abstains (0 points) in D-MRZ-01 and D-MRZ-02; a text-PDF MRZ is still checked. Shared cases with
    tests/pipeline-per-doc-signals.test.js (JS = Python)."""
    c = json.loads((Path(__file__).resolve().parents[2] / "tests" / "parity" / "mrz-ocr-cases.json")
                   .read_text(encoding="utf-8"))
    rules = {"D-MRZ-01": MrzCheckDigitRule(), "D-MRZ-02": MrzPrintedPageRule()}
    values = {**c["printed"], **c["mrzFields"], "mrz": c["mrzMisread"]}
    for case in c["cases"]:
        doc = Document(id="p1", type="passport", type_confidence=1.0, source=case["source"], sha256="0" * 64, pages=1)
        fields = [Field(doc_id="p1", name=k, value=v, page=1, confidence=1.0,
                        extractor=case["extractor"] if k.startswith("mrz") else "pdf_text@test")
                  for k, v in values.items()]
        for rule_id, status in case["expect"].items():
            s = rules[rule_id].evaluate(doc, fields)
            assert s.status == status, (case["name"], rule_id)
            if status == "abstained":
                assert s.points == 0 and s.assessability == "unassessable" and s.evidence[0].text == c["reason"]
            else:
                assert s.points > 0
