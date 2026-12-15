"""B6 stages 2-3 (extract + normalize) against the fixtures' ground truth (expected/fields.json), one document type
at a time (BUILD-ORDER B6). Every digital-PDF document of the type in every persona and variant is a case; the
text layer is the shared fixtures/**/textlayer/<id>.json that js/pipeline reads too.
"""
from __future__ import annotations

import json

import pytest

from lease_pipeline import bench_extract as bench
from lease_pipeline.contract import Field

TYPES_DONE = ["payslip", "bank_statement", "passport", "employment_letter", "drivers_licence", "t4",
              "notice_of_assessment", "credit_report"]


def _cases(t):
    cs = bench.cases(t)
    assert cs, f"no {t} fixtures"
    return pytest.mark.parametrize("case", cs, ids=[c.id for c in cs])


@pytest.mark.parametrize("doc_type", TYPES_DONE)
def test_every_case_has_a_text_layer(doc_type):
    for c in bench.cases(doc_type):
        assert c.layer_path.is_file(), c.id
        assert c.layer()["pages"][0]["words"], c.id


@_cases("payslip")
def test_payslip_fields_match_ground_truth(case):
    got = bench.run_case(case)
    assert all(isinstance(f, Field) for f in got)
    assert bench.misses(case, got) == []
    assert {f.extractor for f in got} == {"pdf_text/payslip@0.1.0"}


@_cases("bank_statement")
def test_bank_statement_fields_match_ground_truth(case):
    got = bench.run_case(case)
    assert bench.misses(case, got) == []
    assert {f.extractor for f in got} == {"pdf_text/bank_statement@0.1.0"}
    # never the full account number: only a masked form and the last 4 digits
    acct = {f.name: f.value for f in got if f.name.startswith("account") and f.name != "accountHolder"}
    assert set(acct) == {"accountMasked", "accountLast4"}
    assert len(acct["accountLast4"]) == 4 and acct["accountMasked"].endswith(acct["accountLast4"])
    assert sum(c.isdigit() for c in acct["accountMasked"]) == 4
    # every transaction row is read, with its running balance, as printed (persona.json is the ground truth)
    st = next(s for s in json.loads((case.base / "persona.json").read_text())["statements"] if s["id"] == case.doc.id)
    v = {f.name: f.value for f in got}
    assert sum(1 for k in v if k.endswith("].amount")) == len(st["transactions"])
    for i, t in enumerate(st["transactions"]):
        assert (v[f"transactions[{i}].date"], v[f"transactions[{i}].description"]) == (t["date"], t["description"])
        assert (v[f"transactions[{i}].amount"], v[f"transactions[{i}].balance"]) == (t["amount"], t["balance"])


def test_full_account_number_is_never_kept():
    from lease_pipeline.extractors import bank
    assert bank.mask_account("1234567890") == ("XXXXXX7890", "7890")
    assert bank.mask_account("12-345 6789") == ("XXXXX6789", "6789")
    assert bank.mask_account("XXXXXX4821") == ("XXXXXX4821", "4821")


MRZ_CHECKS = ["mrzCheckDocumentNumber", "mrzCheckDateOfBirth", "mrzCheckExpiryDate", "mrzCheckPersonalNumber",
              "mrzCheckComposite"]


@_cases("passport")
def test_passport_fields_match_ground_truth(case):
    got = bench.run_case(case)
    assert bench.misses(case, got) == []
    assert {f.extractor for f in got} == {"pdf_text/passport@0.1.0", "mrz/passport@0.1.0"}
    v = {f.name: f.value for f in got}
    # MRZ parsed (ICAO 9303 TD3) next to the printed page, for D-MRZ-01 / D-MRZ-02
    pp = json.loads((case.base / "persona.json").read_text())["passport"]
    assert v["mrzDocumentNumber"] == pp["number"]
    assert v["mrzIssuingState"] == pp["issuingState"] and v["mrzNationality"] == pp["nationality"]
    assert v["mrzExpiryDate"] == pp["expiryDate"] == v["expiryDate"]
    assert v["mrzDateOfBirth"] == v["dateOfBirth"] and v["mrzSex"] == v["sex"]
    broken = case.base.name == "p02--mrz_digit_break"
    assert {k: v[k] for k in MRZ_CHECKS} == {k: not (broken and k == "mrzCheckDocumentNumber") for k in MRZ_CHECKS}


def test_passport_mrz_names_are_mrz_transliterations():
    c = next(c for c in bench.cases("passport") if c.id == "p01/passport")
    v = {f.name: f.value for f in bench.run_case(c)}
    assert (v["mrzSurname"], v["mrzGivenNames"]) == ("BELANGER", "EMILIE JOSEE")
    assert (v["surname"], v["givenNames"]) == ("Bélanger", "Émilie Josée")


def test_photo_without_ocr_abstains_with_reason():
    from lease_pipeline.contract import Document
    from lease_pipeline.stages import extract
    photo = Document(id="passport-photo-tilt", type="passport", type_confidence=1.0, source="image", sha256="0" * 64)
    (f,) = extract.run(photo, b"\xff\xd8\xff")
    assert (f.name, f.value, f.confidence, f.extractor) == ("mrz", None, 0.0, "abstain/needs_ocr@0.4.0")
    scan = photo.model_copy(update={"source": "pdf_scan"})
    assert extract.run(scan, textlayer={"pages": [{"page": 1, "width": 612, "height": 792, "words": []}]})[0].value \
        is None


@_cases("employment_letter")
def test_employment_letter_fields_match_ground_truth(case):
    got = bench.run_case(case)
    assert bench.misses(case, got) == []
    assert {f.extractor for f in got} == {"pdf_text/employment_letter@0.1.0"}
    v = {f.name: f.value for f in got}
    # signer and contact, for X-EMP-01 and the free-mail info item (ADR-004)
    emp = json.loads((case.base / "persona.json").read_text())["employers"][0]
    hr_name, _, hr_title = emp["hrContact"].partition(", ")
    assert (v["signerName"], v["signerTitle"]) == (hr_name, hr_title)
    assert v["contactPhone"] == emp["phone"]
    assert v["hoursPerWeek"] == emp["hoursPerWeek"]


def test_letter_contact_email_and_domain():
    from lease_pipeline.extractors import letter
    words = []
    for i, line in enumerate(["March 2, 2026", "This letter confirms that Ana Lima is employed by Corvid Labs Inc.",
                              "as a Analyst on a part-time basis since May 1, 2024.",
                              "Please contact hr@corvid-labs.example if you need to verify this information."]):
        x = 54.0
        for t in line.split(" "):
            words.append({"text": t, "x0": x, "y0": 100.0 + 20 * i, "x1": x + 5 * len(t), "y1": 110.0 + 20 * i})
            x += 5 * len(t) + 2.5
    v = {f.name: f.value for f in letter.extract("l", {"pages": [{"page": 1, "width": 612, "height": 792,
                                                                    "words": words}]})}
    assert v["contactEmail"] == "hr@corvid-labs.example" and v["contactDomain"] == "corvid-labs.example"
    assert (v["employee"], v["employer"], v["employmentType"]) == ("Ana Lima", "Corvid Labs Inc.", "part-time")


@_cases("drivers_licence")
def test_drivers_licence_fields_match_ground_truth(case):
    got = bench.run_case(case)
    assert bench.misses(case, got) == []
    assert {f.extractor for f in got} == {"pdf_text/drivers_licence@0.1.0"}
    v = {f.name: f.value for f in got}
    # name split as well (surname first on the card), for D-DL-01 (surname initial) and X-ID-01
    persona = json.loads((case.base / "persona.json").read_text())
    # the card's own surname when a variant prints another one (p01--second_id_name_change), else the identity's
    printed = (persona.get("driversLicence") or {}).get("surname") or persona["identity"]["familyName"]
    assert v["surname"].upper() == printed.upper()
    assert v["licenceNumber"][0] == v["surname"][0].upper()


# ---------------------------------------------------------------- B14: T4, Notice of Assessment, credit report
# The legacy browser reader (js/extract.js xT4 / xNoa / xCredit) read these; B14 moves them into the pipeline with the
# same facts: tax year, employer, employee, box 14, box 22; tax year, total and net income; bureau, score, report date,
# collections, late payments, inquiries, public records.

@_cases("t4")
def test_t4_fields_match_ground_truth(case):
    got = bench.run_case(case)
    assert bench.misses(case, got) == []
    assert {f.extractor for f in got} == {"pdf_text/t4@0.1.0"}
    assert {f.name for f in got} >= {"taxYear", "employer", "employee", "employmentIncome", "incomeTaxDeducted"}
    assert not any("sin" in f.name.lower() for f in got)  # the SIN box is never read


@_cases("notice_of_assessment")
def test_notice_of_assessment_fields_match_ground_truth(case):
    got = bench.run_case(case)
    assert bench.misses(case, got) == []
    assert {f.extractor for f in got} == {"pdf_text/notice_of_assessment@0.1.0"}
    assert {f.name for f in got} >= {"taxYear", "taxpayerName", "address", "assessmentDate", "totalIncome",
                                       "netIncome"}


@_cases("credit_report")
def test_credit_report_fields_match_ground_truth(case):
    got = bench.run_case(case)
    assert bench.misses(case, got) == []
    assert {f.extractor for f in got} == {"pdf_text/credit_report@0.1.0"}
    v = {f.name: f.value for f in got}
    assert v["bureau"] in ("Equifax", "TransUnion") and 300 <= v["score"] <= 900
    assert {"fullName", "dateOfBirth", "address", "reportDate", "collections", "bankruptcies", "latePayments", "inquiries", "publicRecords"} <= set(v)


def test_b14_documents_are_in_the_personas():
    have = {(c.base.name, c.doc.type) for t in ("t4", "notice_of_assessment", "credit_report") for c in bench.cases(t)}
    assert {("p01", "t4"), ("p01", "credit_report"), ("p04", "notice_of_assessment"),
            ("p04", "credit_report")} <= have
