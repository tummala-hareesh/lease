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
    """Same files, minus the photos' committed OCR layers and barcodes: the server reads the photos itself."""
    want = [{k: v for k, v in f.items() if k not in ("textlayer", "barcode")}
            for f in goldens.fixture_files(goldens.FIXTURES / base)]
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


# ---------------------------------------------------------------- B6b: the server OCRs the photos itself

def _golden(name="p01.json"):
    return json.loads((goldens.EVIDENCE / name).read_text(encoding="utf-8"))


def _photo_field(ev):
    photos = {d["id"] for d in ev["documents"] if d["source"] == "image"}
    return next(i for i, f in enumerate(ev["fields"]) if f["docId"] in photos and f["value"])


def test_ocr_tolerant_compare_accepts_the_golden_and_a_small_ocr_difference(smoke):
    g = _golden()
    assert smoke.compare_ocr(g, g) == []
    ev = json.loads(json.dumps(g))
    ev["fields"][_photo_field(ev)]["value"] = "SLIGHTLY DIFFERENT"
    ev["footer"]["auditHead"] = "0" * 64  # hashes cover the photo fields too
    assert smoke.compare_ocr(ev, g) == []


def test_ocr_tolerant_compare_still_catches_a_pdf_field(smoke):
    ev = _golden()
    photos = {d["id"] for d in ev["documents"] if d["source"] == "image"}
    i = next(i for i, f in enumerate(ev["fields"]) if f["docId"] not in photos and f["value"])
    ev["fields"][i]["value"] = "TAMPERED"
    assert smoke.compare_ocr(ev, _golden()) != []


def test_ocr_tolerant_compare_fails_a_server_without_ocr(smoke):
    """No OCR on the server: every photo abstains, far below the 90 % of photo items the golden has."""
    g = _golden()
    photos = {d["id"] for d in g["documents"] if d["source"] == "image"}
    ev = json.loads(json.dumps(g))
    ev["fields"] = [f for f in ev["fields"] if f["docId"] not in photos]
    out = smoke.compare_ocr(ev, g)
    assert out and "photo" in out[0]


def test_ocr_tolerant_compare_keeps_signals_and_the_band_strict(smoke):
    ev = _golden()
    ev["assessment"]["band"] = "high"
    assert "$.assessment.band" in smoke.compare_ocr(ev, _golden())


def test_ocr_tolerant_compare_lets_photo_rule_lines_in_the_assessment_vary(smoke):
    g = _golden("p02--mrz_digit_break.json")
    photos = {d["id"] for d in g["documents"] if d["source"] == "image"}
    ev = json.loads(json.dumps(g))
    i = next(i for i, x in enumerate(ev["assessment"]["signals"]) if x["evidence"][0]["docId"] in photos)
    ev["assessment"]["signals"][i]["evidence"][0]["text"] = "read slightly differently"
    assert smoke.compare_ocr(ev, g) == []
    j = next(i for i, x in enumerate(ev["assessment"]["signals"]) if x["evidence"][0]["docId"] not in photos)
    ev["assessment"]["signals"][j]["status"] = "passed"
    assert smoke.compare_ocr(ev, g) != []
