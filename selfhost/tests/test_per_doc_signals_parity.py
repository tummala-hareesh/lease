"""ADR-001 item 3 / ADR-007 7c: stage 5 JS = Python, exactly, on every Signal (status, points, evidence text,
bbox, reasons). Both sides get the same Documents and Python-normalized Fields (extraction parity is
test_extract_parity.py), so a difference here is a difference in the rules. js/pipeline/per-doc-signals.js runs in
node through tests/pipeline-signals-cli.js.
"""
from __future__ import annotations

import pytest

from lease_pipeline import bench_extract
from lease_pipeline import bench_signals as bs
from lease_pipeline.stages import per_doc_signals

from . import test_rules_per_doc as u

pytestmark = pytest.mark.skipif(bench_extract.node() is None, reason="node not installed (CI node job runs JS side)")


def _synthetic() -> dict:
    """The unit tests' edge cases (clean, broken and unreadable inputs for every rule)."""
    d = u.doc
    return {
        "mrz-clean": ([d("passport")], u.fs(**u.MRZ_PRINTED, **u.MRZ_FIELDS)),
        "mrz-diff": ([d("passport")], u.fs(**dict(u.MRZ_PRINTED, sex="M", documentNumber="L898902C4",
                                                  surname="Müller"), **dict(u.MRZ_FIELDS, mrzSurname="MUELLER"))),
        "mrz-bad-digit": ([d("passport")], u.fs(mrz=u.ICAO[0] + "\n" + u.ICAO[1][:42] + "7" + u.ICAO[1][43])),
        "photo": ([d("passport", source="image"), d("payslip", "d2", source="image")], u.OCR_ABSTAIN),
        "dl": ([d("drivers_licence")], u.fs(**dict(u.DL, licenceNumber="C7571-17838-10524"))),
        "dl-format": ([d("drivers_licence")], u.fs(licenceNumber="X12")),
        "pay-two-lines": ([d("payslip")], u.fs(**dict(u.PAY, net=2009.13, ytdGross=100.0, regular=2600.0))),
        "pay-hourly": ([d("payslip")], u.fs(**dict(u.PAY, rate=17.6, hours=30.0, regular=413.6, gross=413.6))),
        "pay-rates": ([d("payslip")], u.fs(**dict(u.PAY, cpp=94.35, ytdCpp=768.30, ei=20.0, ytdEi=215.6))),
        "pay-2031": ([d("payslip")], u.fs(**dict(u.PAY, payDate="2031-01-09"))),
        "bank": ([d("bank_statement")], u.statement([(-50.0, 960.0), (200.0, 1160.0), (-5.0, 1.0)], closing=9.0)),
        "bank-inst": ([d("bank_statement")], u.fs(institution="Testland Savings Bank", institutionNumber="003",
                                                  transit="10482")),
        "bank-format": ([d("bank_statement")], u.fs(institution="Testland Savings Bank", institutionNumber="951",
                                                    transit="1048")),
        "dl-back": ([d("drivers_licence"), d("drivers_licence", "b", source="image")],
                    u.fs(**u.DL, givenNames="Émilie Josée")
                    + u.fs("b", barcodeLicenceNumber="B7571-17839-10524", barcodeSurname="BELANGER",
                           barcodeGivenNames="EMILIE", barcodeDateOfBirth="1991-06-24")),
        "dl-back-ocr": ([d("drivers_licence", source="image"), d("drivers_licence", "b", source="image")],
                        [f.model_copy(update={"extractor": "ocr/x+pdf_text@test"})
                         for f in u.fs(**dict(u.DL, licenceNumber="B757I-17839-10523", surname="Belamger"))]
                        + u.fs("b", barcodeLicenceNumber="B7571-17839-10523", barcodeSurname="BELANGER",
                               barcodeDateOfBirth="1991-06-23")),
        "dl-back-alone": ([d("drivers_licence", "b", source="image"), d("drivers_licence", "c")],
                          u.fs("b", barcodeLicenceNumber="B7571-17839-10523")),
        "pdf": ([d("employment_letter", meta=dict(u.META, revisions=2)),
                 d("bank_statement", "d2", meta=dict(u.META, modDate="2026-03-15T06:00:01-04:00")),
                 d("bank_statement", "d3", meta=dict(u.META, creationDate="2026-03-20T03:00:00-04:00"))],
                u.fs("d3", periodEnd="2026-03-31") + u.fs("d2", periodEnd="2026-02-28")),
    }


def _flat(s: dict) -> list:
    return [s[k] if k != "evidence" else [[e[x] for x in ("docId", "page", "bbox", "text")] for e in s[k]]
            for k in ("ruleId", "ruleVersion", "status", "points", "title", "evidence", "question", "sourceLink",
                      "assessability")]


def _compare(py, js) -> list[str]:
    rows = [s.model_dump(mode="json", by_alias=True) for s in py]
    out = [] if len(rows) == len(js) else [f"signal count: python {len(rows)}, js {len(js)}"]
    for p, j in zip(rows, js):
        if not bench_extract._same(_flat(p), _flat(j)) or set(p) != set(j):
            out.append(f"{p['ruleId']}: python {p}, js {j}")
    return out


def _problems(jobs: dict) -> tuple[dict, dict]:
    js = bs.run_js(jobs)
    return {k: d for k, (docs, fields) in jobs.items() if (d := _compare(per_doc_signals.run(docs, fields), js[k]))}, js


def test_stage_version_is_the_same_on_both_sides():
    import re
    js = (bench_extract.REPO / "js" / "pipeline" / "per-doc-signals.js").read_text(encoding="utf-8")
    assert re.search(r"STAGE_VERSION = '([^']+)'", js).group(1) == per_doc_signals.STAGE_VERSION


def test_js_and_python_signals_identical_on_every_fixture():
    problems, js = _problems({b.parent.name + "/" + b.name: bs.inputs(b) for b in bs.all_bases()})
    assert problems == {}
    assert sum(len(v) for v in js.values()) > 500


def test_js_and_python_signals_identical_on_edge_cases():
    problems, js = _problems(_synthetic())
    assert problems == {}
    fired = {s["ruleId"] for v in js.values() for s in v if s["status"] == "fired"}
    assert fired == {r.rule_id for r in per_doc_signals.DEFAULT_RULES}, "edge cases fire every rule"
