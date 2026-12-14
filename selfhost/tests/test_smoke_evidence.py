"""B12 CI smoke (ADR-007 7e): scripts/smoke_evidence.py posts one fixture folder to a running self-host and compares the
answer with its golden. It runs on the CI host's plain python3 (stdlib only), so here: it sends exactly the files
lease_pipeline.goldens.fixture_files sends, and its request gives the golden through the API.
"""
from __future__ import annotations

import ast
import importlib.util
import json
import sys

import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from lease_pipeline import goldens

SCRIPT = goldens.REPO / "selfhost" / "scripts" / "smoke_evidence.py"


@pytest.fixture(scope="module")
def smoke():
    spec = importlib.util.spec_from_file_location("smoke_evidence", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_stdlib_only():
    tree = ast.parse(SCRIPT.read_text(encoding="utf-8"))
    roots = {a.name.split(".")[0] for n in ast.walk(tree) if isinstance(n, ast.Import) for a in n.names}
    roots |= {n.module.split(".")[0] for n in ast.walk(tree) if isinstance(n, ast.ImportFrom) and n.module}
    assert roots <= set(sys.stdlib_module_names) | {"__future__"}, roots - set(sys.stdlib_module_names)


@pytest.mark.parametrize("base", ["personas/p01", "variants/p02--mrz_digit_break"])
def test_sends_the_goldens_files(smoke, base):
    want = goldens.fixture_files(goldens.FIXTURES / base)
    got = smoke.fixture_files(goldens.FIXTURES / base)
    assert got == want


def test_its_request_gives_the_golden(smoke, monkeypatch):
    monkeypatch.delenv("LEASE_SELFHOST_TOKEN", raising=False)
    body, ctype, golden = smoke.build(goldens.REPO, "personas/p01")
    with TestClient(create_app()) as c:
        r = c.post("/v1/evidence-file", content=body, headers={"Content-Type": ctype})
    assert r.status_code == 200, r.text
    assert r.json() == golden == json.loads((goldens.EVIDENCE / "p01.json").read_text(encoding="utf-8"))
    assert smoke.compare(r.json(), golden) == []
    assert smoke.compare({**golden, "header": {}}, golden) == ["$.header"]
