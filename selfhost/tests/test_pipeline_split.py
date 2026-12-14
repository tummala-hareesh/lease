"""B11: the runner split in two, as the browser uses it (js/pipeline/run.js has the same three functions):

    read_document(file, *, consent)                      stages 0-3 -> {"document", "fields"} | {"refused"}
    evaluate(documents, fields, *, refused, policy, ...)  stages 4-8 -> the sealed evidence file
    correct_field(fields, doc_id, name, value, nth=0)     a landlord's correction, originalValue kept (ADR-002)

run(files) is read-each + evaluate, so the golden evidence files hold for both paths. The JS side of a correction
must give the same evidence file (node tests/pipeline-run-cli.js --correction).
"""
from __future__ import annotations

import json
import subprocess

import pytest

from lease_pipeline import bench_extract, goldens, pipeline

ALL = ("identity", "credit", "references", "income", "employment", "public")
NOW = "2026-04-15T12:00:00.000Z"
P01 = goldens.FIXTURES / "personas" / "p01"
PAYSLIP = "payslip-1-2026-03-13"


def read_all(files, consent=ALL):
    docs, fields, refused = [], [], []
    for f in files:
        r = pipeline.read_document(f, consent=consent)
        if "refused" in r:
            refused.append(r["refused"])
        else:
            docs.append(r["document"])
            fields += r["fields"]
    return docs, fields, refused


def test_read_document_gives_the_document_and_its_fields_only():
    f = next(x for x in goldens.fixture_files(P01) if x["id"] == PAYSLIP)
    r = pipeline.read_document(f, consent=ALL)
    assert sorted(r) == ["document", "fields"]
    assert r["document"].id == PAYSLIP and r["document"].type == "payslip"
    assert len(r["fields"]) > 5 and all(x.doc_id == PAYSLIP for x in r["fields"])


def test_read_document_refuses_without_consent():
    f = next(x for x in goldens.fixture_files(P01) if x["id"] == PAYSLIP)
    assert pipeline.read_document(f, consent=())["refused"]["code"] == "consent_missing"
    assert pipeline.read_document(f, consent=("identity",))["refused"]["purpose"] == "income"
    with pytest.raises(ValueError, match="unknown document type"):
        pipeline.read_document({**f, "type": "selfie"}, consent=ALL)


@pytest.mark.parametrize("run", goldens.runs(), ids=lambda r: r["base"])
def test_evaluate_of_each_read_equals_the_golden(run):
    docs, fields, refused = read_all(goldens.fixture_files(goldens.FIXTURES / run["base"]), goldens.CONSENT)
    ev = pipeline.evaluate(docs, fields, refused=refused, policy=goldens.POLICY, now=run["now"], header=run["header"])
    assert json.loads(json.dumps(ev)) == json.loads((goldens.EVIDENCE / run["golden"]).read_text(encoding="utf-8"))


def test_correct_field_keeps_the_original_and_undoes():
    f = next(x for x in goldens.fixture_files(P01) if x["id"] == PAYSLIP)
    fields = pipeline.read_document(f, consent=ALL)["fields"]
    net = next(x for x in fields if x.name == "net")
    once = pipeline.correct_field(fields, PAYSLIP, "net", net.value + 100)
    c = next(x for x in once if x.name == "net")
    assert (c.value, c.edited_by_user, c.original_value) == (net.value + 100, True, net.value)
    assert next(x for x in fields if x.name == "net") == net  # input unchanged
    twice = pipeline.correct_field(once, PAYSLIP, "net", net.value + 200)
    assert next(x for x in twice if x.name == "net").original_value == net.value
    assert next(x for x in pipeline.correct_field(twice, PAYSLIP, "net", net.value) if x.name == "net") == net
    with pytest.raises(LookupError, match="no field"):
        pipeline.correct_field(fields, PAYSLIP, "nope", 1)


def correction_case() -> dict:
    """p01 with the first payslip's net pay corrected up by $100: D-PAY-01 fires, the audit names the field only."""
    docs, fields, refused = read_all(goldens.fixture_files(P01))
    net = next(x for x in fields if x.doc_id == PAYSLIP and x.name == "net")
    fixed = pipeline.correct_field(fields, PAYSLIP, "net", net.value + 100)
    return pipeline.evaluate(docs, fixed, refused=refused, now=NOW, header={"ref": "fixture:p01"})


def test_a_correction_reruns_the_signals_and_is_audited_by_name():
    ev = correction_case()
    assert any(s["ruleId"] == "D-PAY-01" and any(e["docId"] == PAYSLIP for e in s["evidence"]) for s in ev["signals"])
    audit = [(e["docType"], e["field"]) for e in ev["audit"]["events"] if e["type"] == "field_corrected"]
    assert audit == [("payslip", "net")]


@pytest.mark.skipif(bench_extract.node() is None, reason="node not installed (CI node job runs JS side)")
def test_js_correction_gives_the_same_evidence_file():
    r = subprocess.run([bench_extract.node() or "node", str(goldens.REPO / "tests" / "pipeline-run-cli.js"),
                        "--correction"], capture_output=True, text=True, check=True, encoding="utf-8",
                       cwd=goldens.REPO)
    assert json.loads(r.stdout) == json.loads(json.dumps(correction_case()))
