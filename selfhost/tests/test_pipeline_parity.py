"""ADR-001 item 3 / ADR-007 7c: the end-to-end runner gives the same evidence file in JS and Python, on every fixture
folder (personas and variants): documents, fields, comparisons, signals, assessment, versions and the sealed audit
chain (same hashes). The clock is injected (tests/parity/evidence/index.json), so nothing is left out of the
comparison. js/pipeline/run.js runs in node through tests/pipeline-run-cli.js with the fixtures' text layers (what
pdf.js gives the browser); Python reads the PDF bytes itself.
"""
from __future__ import annotations

import json
import subprocess

import pytest

from lease_pipeline import bench_extract, goldens

pytestmark = pytest.mark.skipif(bench_extract.node() is None, reason="node not installed (CI node job runs JS side)")


@pytest.fixture(scope="module")
def js() -> dict:
    r = subprocess.run([bench_extract.node() or "node", str(goldens.REPO / "tests" / "pipeline-run-cli.js")],
                       capture_output=True, text=True, check=True, encoding="utf-8", cwd=goldens.REPO)
    return json.loads(r.stdout)


def _diff(a, b, at="$") -> list[str]:
    if isinstance(a, dict) and isinstance(b, dict):
        out = [f"{at}: keys {sorted(set(a) ^ set(b))}"] if set(a) != set(b) else []
        return out + [d for k in sorted(set(a) & set(b)) for d in _diff(a[k], b[k], f"{at}.{k}")]
    if isinstance(a, list) and isinstance(b, list):
        out = [f"{at}: length python {len(a)}, js {len(b)}"] if len(a) != len(b) else []
        return out + [d for i, (x, y) in enumerate(zip(a, b)) for d in _diff(x, y, f"{at}[{i}]")]
    if isinstance(a, bool) or isinstance(b, bool):
        same = a is b
    else:
        same = bench_extract._same(a, b)  # numbers numerically: 2400.0 in Python is 2400 from JS
    return [] if same else [f"{at}: python {a!r}, js {b!r}"]


def test_runner_stage_list_and_versions_match():
    src = (goldens.REPO / "js" / "pipeline" / "run.js").read_text(encoding="utf-8")
    for name in ("admit", "classify", "extract", "normalize", "resolve", "per_doc_signals", "cross_doc_signals",
                 "assess", "report"):
        assert f"{name}:" in src, name


@pytest.mark.parametrize("run", goldens.runs(), ids=lambda r: r["base"])
def test_js_equals_python_on_every_fixture_folder(run, js):
    py = json.loads(json.dumps(goldens.run_fixture(run["base"])))
    got = js[run["golden"]]
    problems = _diff(py, got)
    assert problems == [], problems[:20]


def test_hash_chains_are_identical(js):
    for run in goldens.runs():
        assert js[run["golden"]]["footer"]["auditHead"] == goldens.run_fixture(run["base"])["footer"]["auditHead"]
