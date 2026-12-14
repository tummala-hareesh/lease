"""ADR-001 item 3 / ADR-007 7c for stage 4: js/pipeline/resolve.js = stages/resolve.py, exactly.

Two checks, both through tests/pipeline-resolve-cli.js:
  1. every comparator on every ordered pair of values in the shared corpus (tests/parity/resolve-cases.json), so the
     two implementations agree well beyond the labelled cases;
  2. run(docs, fields) on every persona and variant, with the same normalized Fields as input.
The nickname table and payroll-provider list are compared as data too.
"""
from __future__ import annotations

import json
import re
import subprocess

import pytest

from lease_pipeline import bench_extract as bench
from lease_pipeline.stages import resolve

from .test_stage_resolve import BASES, COMPARATORS, CORPUS, REPO, fixture_inputs

pytestmark = pytest.mark.skipif(bench.node() is None, reason="node not installed (CI node job runs the JS side)")
CLI = REPO / "tests" / "pipeline-resolve-cli.js"
JS = REPO / "js" / "pipeline" / "resolve.js"


def run_js(jobs: list[dict]) -> dict:
    r = subprocess.run([bench.node() or "node", str(CLI)], input=json.dumps(jobs), capture_output=True, text=True,
                       check=True, encoding="utf-8")
    return json.loads(r.stdout)


@pytest.mark.parametrize("kind", list(COMPARATORS))
def test_comparators_agree_on_every_pair_of_corpus_values(kind):
    values = []
    for c in CORPUS[kind]:
        for v in (c["a"], c["b"]):
            if v not in values:
                values.append(v)
    if kind == "depositPayer":
        employers = [v for v in values if not isinstance(v, list)]
        payers = [v for v in values if isinstance(v, list)]
        pairs = [(e, p) for e in employers for p in payers]
    else:
        pairs = [(a, b) for a in values for b in values]
    jobs = [{"key": str(i), "kind": kind, "a": a, "b": b} for i, (a, b) in enumerate(pairs)]
    js = run_js(jobs)
    diffs = {f"{a!r} vs {b!r}": (py, js[str(i)]) for i, (a, b) in enumerate(pairs)
             if (py := COMPARATORS[kind](a, b)) != js[str(i)]}
    assert diffs == {}
    assert len(pairs) > 20


def test_run_agrees_on_every_fixture():
    jobs, want = [], {}
    for base in BASES:
        docs, fields = fixture_inputs(base)
        jobs.append({"key": base.name, "docs": [d.model_dump(mode="json", by_alias=True) for d in docs],
                     "fields": [f.model_dump(mode="json", by_alias=True) for f in fields]})
        want[base.name] = [c.model_dump(mode="json", by_alias=True) for c in resolve.run(docs, fields)]
    assert run_js(jobs) == want


def _js_json_const(name: str):
    src = JS.read_text(encoding="utf-8")
    m = re.search(rf"const {name} = (\{{.*?\}}|\[.*?\]);\n", src, re.S)
    assert m, name
    return json.loads(m.group(1))


def test_tables_are_the_same_data():
    assert _js_json_const("NICKNAMES") == resolve.NICKNAMES
    assert _js_json_const("PAYROLL_PROVIDERS") == sorted(resolve.PAYROLL_PROVIDERS)
    assert resolve.STAGE_VERSION in JS.read_text(encoding="utf-8")
