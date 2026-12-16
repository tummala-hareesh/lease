"""B7 stage 4 Resolve (ADR-002): names, dates of birth, addresses, employers and deposit payers -> Comparisons.

Done when (BUILD-ORDER B7): tricky-name variants resolve and nothing produces a false conflict; a genuine mismatch is
a `conflict`; unreadable inputs are `unknown`, never a guess. The comparator corpus in tests/parity/resolve-cases.json
is shared with tests/stage-resolve.test.js; JS = Python is checked in test_resolve_parity.py.
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from lease_pipeline import bench_extract as bench
from lease_pipeline.contract import Comparison, Document, Field
from lease_pipeline.stages import resolve

REPO = Path(__file__).resolve().parents[2]
CORPUS = json.loads((REPO / "tests" / "parity" / "resolve-cases.json").read_text(encoding="utf-8"))
COMPARATORS = {"name": resolve.compare_names, "dateOfBirth": resolve.compare_dob,
               "address": resolve.compare_addresses, "employer": resolve.compare_employers,
               "depositPayer": resolve.compare_payer}
CASES = [(kind, c) for kind in COMPARATORS for c in CORPUS[kind]]


def test_stage_is_versioned_past_the_stub():
    assert resolve.STAGE_VERSION != "0.0.1"
    assert resolve.LEVELS == ("exact", "equivalent", "compatible", "partial", "conflict", "unknown")


@pytest.mark.parametrize("kind,case", CASES, ids=[f"{k}:{c['why']}:{c['a']}" for k, c in CASES])
def test_comparator_corpus(kind, case):
    fn = COMPARATORS[kind]
    assert fn(case["a"], case["b"]) == case["level"], case["why"]


@pytest.mark.parametrize("kind", ["name", "dateOfBirth", "address", "employer"])
def test_comparators_are_symmetric(kind):
    fn = COMPARATORS[kind]
    for c in CORPUS[kind]:
        assert fn(c["a"], c["b"]) == fn(c["b"], c["a"]), c


# ---------------------------------------------------------------- run(docs, fields)

def _doc(i, t):
    return Document(id=i, type=t, type_confidence=1.0, source="pdf_text", sha256="0" * 64)


def _f(doc, name, value, conf=1.0):
    return Field(doc_id=doc, name=name, value=value, extractor="test", confidence=conf)


def _levels(comps):
    return [(c.field, c.doc_a, c.doc_b, c.level) for c in comps]


def test_run_compares_each_attribute_pairwise_in_document_order():
    docs = [_doc("pp", "passport"), _doc("dl", "drivers_licence"), _doc("ps", "payslip"), _doc("bs", "bank_statement")]
    fields = [
        _f("pp", "surname", "Okafor-Mensah"), _f("pp", "givenNames", "Kwame Adjei"),
        _f("pp", "dateOfBirth", "1985-11-04"),
        _f("dl", "name", "Kwame Adjei Okafor-Mensah"), _f("dl", "dateOfBirth", "1985-11-04"),
        _f("dl", "address", "1209 Heron Bay Road, Unit 6, Mississauga, ON L5B 0Z8"),
        _f("ps", "employee", "Kwame Okafor-Mensah"), _f("ps", "employer", "Brambleton Logistics Ltd."),
        _f("bs", "accountHolder", "KWAME ADJEI OKAFOR-MENSAH"),
        _f("bs", "transactions[0].description", "PAYROLL DEP MAPLE PAYROLL CO"), _f("bs", "transactions[0].amount", 725.77),
        _f("bs", "transactions[1].description", "E-TRANSFER SENT RENT"), _f("bs", "transactions[1].amount", -1875.0),
    ]
    comps = resolve.run(docs, fields)
    assert all(isinstance(c, Comparison) for c in comps)
    assert _levels(comps) == [
        ("name", "pp", "dl", "exact"), ("name", "pp", "ps", "compatible"), ("name", "pp", "bs", "exact"),
        ("name", "dl", "ps", "compatible"), ("name", "dl", "bs", "exact"), ("name", "ps", "bs", "compatible"),
        ("dateOfBirth", "pp", "dl", "exact"),
        ("depositPayer", "ps", "bs", "unknown"),  # paid through a payroll provider: abstain
    ]


def test_run_unreadable_or_low_confidence_inputs_are_unknown_never_a_guess():
    docs = [_doc("pp", "passport"), _doc("dl", "drivers_licence"), _doc("ph", "passport")]
    fields = [
        _f("pp", "surname", "Bélanger"), _f("pp", "givenNames", "Émilie Josée"), _f("pp", "dateOfBirth", "1991-06-23"),
        _f("dl", "name", "Émilie Josée Bélanger", conf=0.5), _f("dl", "dateOfBirth", "23/06/1991", conf=0.5),
        _f("ph", "mrz", None, conf=0.0),  # photo: abstained until OCR
    ]
    assert _levels(resolve.run(docs, fields)) == [
        ("name", "pp", "dl", "unknown"), ("name", "pp", "ph", "unknown"), ("name", "dl", "ph", "unknown"),
        ("dateOfBirth", "pp", "dl", "unknown"), ("dateOfBirth", "pp", "ph", "unknown"),
        ("dateOfBirth", "dl", "ph", "unknown"),
    ]


def test_run_passport_falls_back_to_the_mrz_name_and_date():
    docs = [_doc("pp", "passport"), _doc("dl", "drivers_licence")]
    fields = [_f("pp", "mrzSurname", "OKAFOR MENSAH"), _f("pp", "mrzGivenNames", "KWAME ADJEI"),
              _f("pp", "mrzDateOfBirth", "1985-11-04"),
              _f("dl", "name", "Kwame Adjei Okafor-Mensah"), _f("dl", "dateOfBirth", "1985-11-04")]
    assert _levels(resolve.run(docs, fields)) == [("name", "pp", "dl", "equivalent"),
                                                  ("dateOfBirth", "pp", "dl", "exact")]


def test_run_genuine_dob_mismatch_is_a_conflict():
    docs = [_doc("pp", "passport"), _doc("dl", "drivers_licence")]
    fields = [_f("pp", "surname", "Venkataraman"), _f("pp", "givenNames", "Anjali Rao"),
              _f("pp", "dateOfBirth", "1994-09-02"),
              _f("dl", "name", "Anjali Rao Venkataraman"), _f("dl", "dateOfBirth", "1994-09-03")]
    assert ("dateOfBirth", "pp", "dl", "conflict") in _levels(resolve.run(docs, fields))


def test_run_two_employers_are_not_a_conflict_but_a_letter_from_nowhere_is():
    docs = [_doc("a1", "payslip"), _doc("b1", "payslip"), _doc("a2", "payslip"), _doc("lt", "employment_letter")]
    fields = [_f("a1", "employer", "Orchard Lane Dental Studio Professional Corporation"),
              _f("b1", "employer", "Copperkettle Bakery Co-operative Inc."),
              _f("a2", "employer", "Orchard Lane Dental Studio Professional Corporation"),
              _f("lt", "employer", "Orchard Lane Dental Studio Professional Corporation")]
    got = [x for x in _levels(resolve.run(docs, fields)) if x[0] == "employer"]
    assert got == [("employer", "a1", "a2", "exact"), ("employer", "a1", "lt", "exact"),
                   ("employer", "a2", "lt", "exact")]
    fields[-1] = _f("lt", "employer", "Northwind Trading Ltd.")
    got = [x for x in _levels(resolve.run(docs, fields)) if x[0] == "employer"]
    assert got == [("employer", "a1", "a2", "exact"), ("employer", "a1", "lt", "conflict"),
                   ("employer", "b1", "lt", "conflict"), ("employer", "a2", "lt", "conflict")]


def test_run_deposit_payers_only_payroll_credits_count():
    docs = [_doc("ps", "payslip"), _doc("bs", "bank_statement"), _doc("b2", "bank_statement")]
    fields = [_f("ps", "employer", "Pemberton Community Market Co-operative Inc."),
              _f("bs", "transactions[0].description", "GOVT DEP ONT ODSP"), _f("bs", "transactions[0].amount", 1408.0),
              _f("bs", "transactions[1].description", "PAYROLL DEP PEMBERTON COMMUNITY MARKET C"),
              _f("bs", "transactions[1].amount", 412.5),
              _f("b2", "transactions[0].description", "PAYROLL DEP NORTHWIND TRADING"),
              _f("b2", "transactions[0].amount", -20.0)]  # a debit, not a deposit
    assert [x for x in _levels(resolve.run(docs, fields)) if x[0] == "depositPayer"] == [
        ("depositPayer", "ps", "bs", "compatible"), ("depositPayer", "ps", "b2", "unknown")]


def test_run_is_pure_and_deterministic():
    docs = [_doc("pp", "passport"), _doc("dl", "drivers_licence")]
    fields = [_f("pp", "surname", "Zhang"), _f("pp", "givenNames", "Weilin"), _f("dl", "name", "Wei-Lin Zhang")]
    before = [f.model_dump() for f in fields]
    assert resolve.run(docs, fields) == resolve.run(docs, fields)
    assert [f.model_dump() for f in fields] == before


# ---------------------------------------------------------------- fixtures (extract -> normalize -> resolve)

BASES = bench.bases()


def fixture_inputs(base: Path) -> tuple[list[Document], list[Field]]:
    """Primary documents (photo variants are alternative captures, not extra documents) through stages 2-3."""
    man = {m["id"]: m for m in json.loads((base / "manifest.json").read_text(encoding="utf-8"))["documents"]}
    cases = {c.doc.id: c for c in bench.cases() if c.base == base}
    docs = [Document.model_validate(d) for d in json.loads((base / "expected" / "documents.json").read_text("utf-8"))
            if man[d["id"]]["role"] == "primary"]
    fields = [f for d in docs for f in bench.run_case(cases[d.id])]
    return docs, fields


def expected(base: Path) -> list[dict]:
    return json.loads((base / "expected" / "comparisons.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("base", BASES, ids=[b.name for b in BASES])
def test_fixture_comparisons_match_ground_truth(base):
    docs, fields = fixture_inputs(base)
    got = [c.model_dump(mode="json", by_alias=True) for c in resolve.run(docs, fields)]
    assert got == expected(base)


@pytest.mark.parametrize("base", BASES, ids=[b.name for b in BASES])
def test_no_false_conflicts(base):
    """Personas and tricky variants: no conflict at all. A tamper variant: conflicts only in the field its
    cross-document signal reads (B8b added the name, employer and payer tampers)."""
    variant = base / "variant.json"
    meta = json.loads(variant.read_text(encoding="utf-8")) if variant.exists() else {"kind": "persona"}
    conflicts = [c for c in expected(base) if c["level"] == "conflict"]
    if meta["kind"] == "tamper" and "X-ID-02" in meta["expectedSignals"]:
        assert conflicts == [{"field": "dateOfBirth", "docA": "passport", "docB": "drivers_licence",
                              "level": "conflict"}]
    elif meta["kind"] == "tamper" and set(meta["expectedSignals"]) & set(CONFLICT_FIELD):
        fields = {CONFLICT_FIELD[r] for r in meta["expectedSignals"] if r in CONFLICT_FIELD}
        assert conflicts and {c["field"] for c in conflicts} == fields
    else:
        assert conflicts == []


# Tamper signal -> the only Comparison field allowed to conflict in its variant.
CONFLICT_FIELD = {"X-ID-01": "name", "X-ID-04": "name", "X-EMP-01": "employer", "X-PAY-02": "depositPayer"}


def test_name_employer_and_payer_tampers_conflict_where_expected():
    def conflicts(name):
        base = next(b for b in BASES if b.name == name)
        return {(c["field"], c["docA"], c["docB"]) for c in expected(base) if c["level"] == "conflict"}
    assert ("name", "passport", "drivers_licence") in conflicts("p01--second_id_name_change")
    assert not {c for c in conflicts("p01--second_id_name_change") if "passport" in c and "drivers_licence" not in c}
    fin = conflicts("p04--financial_name_change")  # the statements' name against every other document
    assert all(c[1].startswith("bank_statement") or c[2].startswith("bank_statement") for c in fin)
    assert {c[2] for c in fin} == {"bank_statement-2026-01", "bank_statement-2026-02", "bank_statement-2026-03",
                                   "notice_of_assessment-2025", "credit_report"}  # B14: both print the legal name
    assert {c[0] for c in conflicts("p02--letter_employer_change")} == {"employer"}
    assert {c[0] for c in conflicts("p01--deposit_payer_conflict")} == {"depositPayer"}


def _levels_for(base_name, field, doc_prefix):
    base = next(b for b in BASES if b.name == base_name)
    return {c["level"] for c in expected(base) if c["field"] == field and c["docB"].startswith(doc_prefix)}


def test_tricky_name_fixtures_resolve():
    assert _levels_for("p01", "name", "bank_statement") == {"exact"}           # accents on every document
    assert _levels_for("p02", "name", "payslip") == {"exact"}                  # hyphenated surname
    assert _levels_for("p03--nickname_transliteration", "name", "bank_statement") == {"equivalent", "exact"}
    assert _levels_for("p04", "name", "bank_statement") == {"compatible", "exact"}  # Bob vs Robert James
    assert _levels_for("p05", "name", "payslip") == {"compatible", "exact"}         # A. R. vs Anjali Rao
    assert _levels_for("p06", "name", "payslip") == {"exact"}                       # cedilla


def test_payroll_provider_deposits_abstain():
    assert _levels_for("p02", "depositPayer", "bank_statement") == {"unknown"}
    assert _levels_for("p01--adp_payer", "depositPayer", "bank_statement") == {"unknown"}
    assert _levels_for("p01", "depositPayer", "bank_statement") == {"equivalent"}
    assert _levels_for("p03--odsp_income", "depositPayer", "bank_statement") <= {"compatible", "unknown"}
