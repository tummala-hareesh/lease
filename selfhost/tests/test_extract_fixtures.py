"""B6 stages 2-3 (extract + normalize) against the fixtures' ground truth (expected/fields.json), one document type
at a time (BUILD-ORDER B6). Every digital-PDF document of the type in every persona and variant is a case; the
text layer is the shared fixtures/**/textlayer/<id>.json that js/pipeline reads too.
"""
from __future__ import annotations

import json

import pytest

from lease_pipeline import bench
from lease_pipeline.contract import Field

TYPES_DONE = ["payslip", "bank_statement"]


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
