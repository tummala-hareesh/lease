"""B6 stages 2-3 (extract + normalize) against the fixtures' ground truth (expected/fields.json), one document type
at a time (BUILD-ORDER B6). Every digital-PDF document of the type in every persona and variant is a case; the
text layer is the shared fixtures/**/textlayer/<id>.json that js/pipeline reads too.
"""
from __future__ import annotations

import pytest

from lease_pipeline import bench
from lease_pipeline.contract import Field

TYPES_DONE = ["payslip"]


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
