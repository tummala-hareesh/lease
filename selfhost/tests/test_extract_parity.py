"""ADR-001 item 3 / ADR-007 7c: JS = Python on the PDF text path, exactly, for every Field (not only the ones the
ground truth lists: transactions, MRZ check results, bboxes and extractor ids too). Both read the same
fixtures/**/textlayer/*.json; js/pipeline runs in node through tests/pipeline-cli.js.
"""
from __future__ import annotations

import pytest

from lease_pipeline import bench_extract as bench

from .test_extract_fixtures import TYPES_DONE

pytestmark = pytest.mark.skipif(bench.node() is None, reason="node not installed (CI node job runs the JS side)")


@pytest.mark.parametrize("doc_type", TYPES_DONE)
def test_js_and_python_extract_identical_fields(doc_type):
    cs = bench.cases(doc_type)
    js = bench.run_js(cs)
    assert all(js[c.id] for c in cs), "js produced no fields"
    problems = {c.id: d for c in cs if (d := bench.parity_diffs(bench.run_case(c), js[c.id]))}
    assert problems == {}
