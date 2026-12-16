"""B8 done-when for stage 6 (BUILD-ORDER, ADR-007 7b): each scored cross-document rule fires on its tamper variant
only and is silent (passed or abstained) on clean personas, tricky variants and the other rules' tamper variants.
Info-only rules (X-META-03, X-EMP-02) fire on no fixture: every fixture has original PDFs and employer-domain mail.
Same check on the JS side: tests/pipeline-cross-doc-signals.test.js.
"""
from __future__ import annotations

import json

import pytest

from lease_pipeline import bench_signals as bs
from lease_pipeline.contract import Signal
from lease_pipeline.stages import cross_doc_signals

BASES = bs.all_bases()
IDS = [b.parent.name[0] + "/" + b.name for b in BASES]

# Rule -> the tamper variant that must make it fire. Every scored cross-document rule has one.
TAMPER_FOR = {
    "X-ID-02": "p05--second_id_dob_change",
    "X-YTD-01": "p02--ytd_break",
    "X-DATE-03": "p01--overlapping_statements_balance",
    "X-YTD-04": "p05--ytd_cpp_stall",
    "X-META-02": "p06--shared_font_subsets",
    "X-ID-01": "p01--second_id_name_change",
    "X-ID-04": "p04--financial_name_change",
    "X-PAY-01": "p02--remove_deposit",
    "X-PAY-02": "p01--deposit_payer_conflict",
    "X-INC-01": "p06--letter_salary_inflated",
    "X-EMP-01": "p02--letter_employer_change",
    "X-META-01": "p01--same_session_issuers",
}
# X-PAY-01 also fires where a payslip's net pay was edited (the edited amount is not in the bank credits): the
# per-document tamper p01--payslip_net_change lists both D-PAY-01 and X-PAY-01 in its expectedSignals.
ALSO = {"X-PAY-01": {"p01--payslip_net_change"}}
TRICKY = ("p01--adp_payer", "p01--bonus_stub", "p01--signed_pdf", "p01--split_deposit", "p03--nickname_transliteration",
          "p03--odsp_income", "p05--two_employers_cpp", "p05--word_print_letter")


def _meta(base):
    p = base / "variant.json"
    return json.loads(p.read_text()) if p.exists() else None


@pytest.fixture(scope="module")
def results():
    return {b.name: bs.run_cross(b) for b in BASES}


def test_every_scored_cross_doc_rule_has_a_tamper_variant():
    assert set(TAMPER_FOR) == set(bs.SCORED_CROSS_DOC_RULES)
    names = {b.name for b in BASES}
    for rule, v in TAMPER_FOR.items():
        assert v in names, (rule, v)
        meta = _meta(next(b for b in BASES if b.name == v))
        assert meta["kind"] == "tamper" and rule in meta["expectedSignals"]
    tricky = {b.name for b in BASES if (_meta(b) or {}).get("kind") == "tricky"}
    assert set(TRICKY) <= tricky


@pytest.mark.parametrize("base", BASES, ids=IDS)
def test_fires_exactly_the_expected_cross_doc_rules(base, results):
    meta = _meta(base)
    expected = set(meta["expectedSignals"]) & set(bs.CROSS_DOC_RULES) if meta else set()
    got = bs.fired(results[base.name])
    assert got == expected, {s.rule_id: [e.text for e in s.evidence] for s in results[base.name]
                             if s.status == "fired"}
    for rule, v in TAMPER_FOR.items():
        assert (rule in got) == (base.name == v or base.name in ALSO.get(rule, set())), rule


@pytest.mark.parametrize("base", BASES, ids=IDS)
def test_signals_are_contract_valid_observed_and_complete(base, results):
    sigs = results[base.name]
    assert [s.rule_id for s in sigs] == list(dict.fromkeys(s.rule_id for s in sigs)), "one signal per rule"
    for s in sigs:
        Signal.model_validate(s.model_dump(mode="json", by_alias=True))
        assert (s.points > 0) == (s.status == "fired" and s.rule_id in cross_doc_signals.SCORING), "B13: only scoring rules count"
        if s.status == "abstained":
            assert s.evidence and s.evidence[0].text, "abstained with a reason"
    docs, _, _ = bs.cross_inputs(base)
    types = {d.type for d in docs}
    have = {s.rule_id for s in sigs}
    # every persona sends IDs, payslips, a statement and a letter: the identity, pay and letter rules all report
    if {"passport", "drivers_licence"} & types and "payslip" in types and "bank_statement" in types:
        assert {"X-ID-02", "X-ID-01", "X-ID-04", "X-PAY-01", "X-PAY-02", "X-YTD-01", "X-YTD-04", "X-DATE-03",
                "X-META-01", "X-META-02", "X-META-03"} <= have


def test_tricky_variants_fire_nothing(results):
    for name in TRICKY:
        assert bs.fired(results[name]) == set(), name


def test_the_tamper_variants_are_assessed_not_abstained(results):
    """Fired on the tamper variant means the rule could read what it compares; on the clean persona the same rule
    passes (not abstains), so its silence there is a real pass. Except X-META-02: the clean personas' files use the
    standard PDF fonts (nothing embedded), so there are no subsets to compare; only the tamper variant embeds one."""
    for rule, v in TAMPER_FOR.items():
        persona = v.split("--")[0]
        s = next(s for s in results[persona] if s.rule_id == rule)
        want = "abstained" if rule == "X-META-02" else "passed"
        assert s.status == want, (rule, persona, s.status, [e.text for e in s.evidence])
