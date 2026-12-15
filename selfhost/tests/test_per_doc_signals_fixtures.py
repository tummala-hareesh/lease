"""B8 done-when for stage 5 (BUILD-ORDER, ADR-007 7b): each per-document rule fires on its tamper variant only and
is silent (passed or abstained) on clean personas, tricky variants and the other rules' tamper variants.
Same check on the JS side: tests/pipeline-per-doc-signals.test.js.
"""
from __future__ import annotations

import json

import pytest

from lease_pipeline import bench_signals as bs
from lease_pipeline.contract import Signal
from lease_pipeline.stages import per_doc_signals

BASES = bs.all_bases()
IDS = [b.parent.name[0] + "/" + b.name for b in BASES]

# Rule -> the tamper variant(s) that must make it fire. Every per-document rule has at least one.
TAMPER_FOR = {
    "D-MRZ-01": {"p02--mrz_digit_break"},
    "D-MRZ-02": {"p06--passport_printed_number_edit"},
    "D-DL-01": {"p04--dl_number_day_edit"},
    "D-DL-02": {"p04--dl_number_day_edit"},
    "D-PAY-01": {"p01--payslip_net_change"},
    "D-BANK-01": {"p04--bank_row_amount_edit"},
    "D-PDF-02": {"p02--pdf_created_before_content"},
    "D-PAY-02": {"p06--payslip_cpp_shift"},
    "D-BANK-02": {"p03--institution_number_mismatch"},
    "D-PDF-01": {"p01--pdf_incremental_amount_edit"},
}


def _meta(base):
    p = base / "variant.json"
    return json.loads(p.read_text()) if p.exists() else None


@pytest.fixture(scope="module")
def results():
    return {b.name: bs.run(b) for b in BASES}


def test_every_per_doc_rule_has_a_tamper_variant():
    assert set(TAMPER_FOR) == set(bs.PER_DOC_RULES)
    names = {b.name for b in BASES}
    for rule, variants in TAMPER_FOR.items():
        assert variants <= names, (rule, variants - names)
        for v in variants:
            meta = _meta(next(b for b in BASES if b.name == v))
            assert meta["kind"] == "tamper" and rule in meta["expectedSignals"]


@pytest.mark.parametrize("base", BASES, ids=IDS)
def test_fires_exactly_the_expected_per_doc_rules(base, results):
    meta = _meta(base)
    expected = set(meta["expectedSignals"]) & set(bs.PER_DOC_RULES) if meta else set()
    got = bs.fired(results[base.name])
    assert got == expected, {s.rule_id: [e.text for e in s.evidence] for s in results[base.name]
                             if s.status == "fired"}
    for rule, variants in TAMPER_FOR.items():
        assert (rule in got) == (base.name in variants)


@pytest.mark.parametrize("base", BASES, ids=IDS)
def test_signals_are_contract_valid_observed_and_complete(base, results):
    sigs = results[base.name]
    for s in sigs:
        Signal.model_validate(s.model_dump(mode="json", by_alias=True))
        assert (s.points > 0) == (s.status == "fired" and s.rule_id in per_doc_signals.SCORING), "B13: only scoring rules count"
        if s.status == "abstained":
            assert s.evidence and s.evidence[0].text, "abstained with a reason"
    # every document gets every rule that applies to its type (passed and abstained stored, not only fired)
    docs, _ = bs.inputs(base)
    for d in docs:
        mine = {s.rule_id for s in sigs if any(e.doc_id == d.id for e in s.evidence)}
        if d.type == "passport":
            assert {"D-MRZ-01", "D-MRZ-02", "D-PDF-01", "D-PDF-02"} <= mine, d.id
        if d.type == "payslip":
            assert {"D-PAY-01", "D-PAY-02", "D-PDF-01", "D-PDF-02"} <= mine, d.id


def test_photos_abstain_and_digital_pdfs_are_assessed(results):
    sigs = results["p01"]
    photo = [s for s in sigs if s.evidence and s.evidence[0].doc_id == "passport-photo-tilt"]
    assert photo and all(s.status == "abstained" for s in photo)
    pdf = [s for s in sigs if s.evidence and s.evidence[0].doc_id == "passport"]
    assert pdf and all(s.status == "passed" for s in pdf)


def test_tricky_two_employers_cpp_partial_passes(results):
    sigs = [s for s in results["p05--two_employers_cpp"] if s.rule_id == "D-PAY-02"]
    assert sigs and all(s.status == "passed" for s in sigs)


def test_signed_pdf_is_exempt(results):
    s = next(s for s in results["p01--signed_pdf"] if s.rule_id == "D-PDF-01"
             and s.evidence[0].doc_id == "employment_letter")
    assert s.status == "passed" and "signed" in s.evidence[0].text
