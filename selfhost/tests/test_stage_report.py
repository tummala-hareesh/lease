"""B9 stage 8 Report (ADR-002, ADR-006 6a/6b): the evidence file JSON and its hash-chained audit entries.

The evidence file keeps the browser evidence file's sections (js/evidence.js, B9a: header, fixed disclaimer,
completeness, fired signals with a question each, one-line rules summary, the landlord's own decision, audit head in
the footer) and adds what the pipeline knows: documents with sha256, fields with provenance, comparisons, the full
Assessment, how the band was reached, refused files, stage and rule versions, and the run's audit events (no personal
data; sealed like js/audit.js). Golden snapshot: tests/parity/report-case.json, shared with tests/stage-report.test.js.
"""
from __future__ import annotations

import copy
import json
import re
from pathlib import Path

import pytest

from lease_pipeline import audit
from lease_pipeline.contract import CONTRACT_VERSION, Assessment, Comparison, Document, Field, Signal
from lease_pipeline.rules import RULESET_VERSION
from lease_pipeline.stages import assess, report

REPO = Path(__file__).resolve().parents[2]
CASE_PATH = REPO / "tests" / "parity" / "report-case.json"
CASE = json.loads(CASE_PATH.read_text(encoding="utf-8"))
OUTCOME_WORDS = re.compile(r"\bapprov|\breject|\bdeclin|pass/fail|pass or fail|fraud|suspicious|verdict|"
                           r"rent-to-income|\beligib|\bqualif", re.I)


def build(inp: dict = CASE["input"]) -> dict:
    """The case through stage 7 evaluate, stage 8 run and seal (same steps as the JS test)."""
    docs = [Document.model_validate(d) for d in inp["documents"]]
    fields = [Field.model_validate(f) for f in inp["fields"]]
    ev = assess.evaluate([Signal.model_validate(s) for s in inp["signals"]], docs=docs, fields=fields,
                         policy=inp["policy"], as_of=inp["asOf"], observe=inp["observe"])
    out = report.run(ev, documents=docs, fields=fields,
                     comparisons=[Comparison.model_validate(c) for c in inp["comparisons"]], refused=inp["refused"],
                     policy=inp["policy"], header=inp["header"], generated_at=inp["at"], versions=inp["versions"])
    return report.seal(out, at=inp["at"])


@pytest.fixture(scope="module")
def ev() -> dict:
    return build()


def test_golden_snapshot(ev):
    assert CASE["expect"] is not None, "run `make goldens` to write the snapshot, then review it"
    assert json.loads(json.dumps(ev)) == CASE["expect"]


def test_stage_versions_equal_on_both_sides_and_past_the_stub():
    src = (REPO / "js" / "pipeline" / "report.js").read_text(encoding="utf-8")
    assert re.search(r"STAGE_VERSION = '([^']+)'", src).group(1) == report.STAGE_VERSION
    assert re.search(r"CONTRACT_VERSION = '([^']+)'", src).group(1) == CONTRACT_VERSION
    assert report.STAGE_VERSION != "0.0.1"


def test_sections_follow_the_browser_evidence_file(ev):
    assert ev["format"] == "lease-evidence-file" and ev["version"] == 2
    # B9a's sections (js/evidence.js evidenceFileModel) are all there, with the same keys
    for k in ("header", "disclaimer", "completeness", "signals", "rules", "decision", "footer"):
        assert k in ev, k
    assert set(ev["header"]) == {"title", "ref", "applicant", "unit", "policyVersion", "ruleset", "generatedAt"}
    assert set(ev["completeness"]) == {"complete", "total", "text", "missing", "toCollect"}
    assert {"ruleset", "fired", "passed", "abstained", "line"} <= set(ev["rules"])
    assert set(ev["decision"]) == {"label", "note", "text", "date"}
    assert set(ev["footer"]) == {"auditHead", "auditEvents", "note"}
    # and the pipeline's own
    for k in ("documents", "refused", "fields", "comparisons", "assessment", "bandBasis", "versions", "audit"):
        assert k in ev, k


def test_fixed_disclaimer_equals_the_browser(ev):
    assert ev["disclaimer"] == report.DISCLAIMER == "Automated signals for review. Not a determination of authenticity."
    src = (REPO / "js" / "evidence.js").read_text(encoding="utf-8")
    assert f"const EVIDENCE_DISCLAIMER='{report.DISCLAIMER}'" in src


def test_header_policy_and_versions(ev):
    h = ev["header"]
    assert (h["ref"], h["unit"], h["policyVersion"], h["ruleset"], h["generatedAt"]) == (
        "screening:S1", "14 Elm St, Unit 2, Oakville", 2, RULESET_VERSION, "2026-04-15T12:00:00.000Z")
    v = ev["versions"]
    assert v["contract"] == CONTRACT_VERSION and v["ruleset"] == RULESET_VERSION
    assert list(v["stages"]) == ["admit", "classify", "extract", "normalize", "resolve", "per_doc_signals",
                                 "cross_doc_signals", "assess", "report"]
    assert v["rules"]["D-MRZ-01"] == "2"


def test_documents_fields_comparisons_are_contract_objects_with_provenance(ev):
    assert [Document.model_validate(d).sha256 for d in ev["documents"]] == [d["sha256"] for d in
                                                                           CASE["input"]["documents"]]
    for f in ev["fields"]:
        Field.model_validate(f)
        assert {"page", "bbox", "extractor", "confidence", "editedByUser", "originalValue"} <= set(f)
    assert [Comparison.model_validate(c).level for c in ev["comparisons"]] == ["unknown", "exact"]
    assert ev["refused"] == CASE["input"]["refused"]


def test_signals_are_the_fired_ones_each_with_a_question(ev):
    assert [s["ruleId"] for s in ev["signals"]] == ["D-PAY-01", "D-PDF-01"]
    for s in ev["signals"]:
        assert Signal.model_validate(s).status == "fired" and s["question"].endswith("?")
    assert [s["points"] for s in ev["signals"]] == [6, 0], "observe mode: D-PDF-01 is shown with 0 points"
    a = Assessment.model_validate(ev["assessment"])
    assert [s.status for s in a.signals] == ["passed", "abstained", "abstained", "fired", "fired", "passed"]
    assert a.band == "medium" and ev["bandBasis"]["points"] == 6
    assert ev["bandBasis"]["observed"] == ["D-PDF-01"], "fired in observe mode: listed, counted 0"


def test_rules_line_partitions_every_rule_once(ev):
    r = ev["rules"]
    assert r["fired"] == ["D-PAY-01", "D-PDF-01"]
    assert r["passed"] == ["D-MRZ-01", "D-PDF-02"], "passed on one document beats abstained on another"
    assert r["abstained"] == ["D-MRZ-02"] and r["notApplicable"] == ["D-DL-01"]
    assert r["line"] == ("6 rules ran, the same for every applicant: 2 fired, 2 passed, 1 abstained, "
                         "1 did not apply (no document of that kind).")


def test_completeness_from_policy_and_expired_id(ev):
    c = ev["completeness"]
    assert (c["complete"], c["total"], c["text"]) == (1, 3, "Evidence: 1 of 3 complete")
    assert c["missing"] == ["Identity verification: ask for a current ID (the one supplied has expired)",
                            "Document: Bank statement"]
    assert c["toCollect"][0]["question"] == "Please show a current, unexpired government photo ID."
    assert ev["assessment"]["missing"] == c["missing"]


def test_no_outcome_anywhere_and_neutral_wording(ev):
    text = json.dumps({k: v for k, v in ev.items() if k not in ("fields", "documents")})
    assert not OUTCOME_WORDS.search(text), OUTCOME_WORDS.search(text)
    assert "outcome" not in json.dumps(ev).lower()
    assert ev["decision"]["text"] == "" and ev["decision"]["date"] == "", "LEASE never fills the landlord's decision"
    assert ev["decision"]["label"] == "Landlord's decision and reason"


def test_audit_events_chain_verify_and_carry_no_personal_data(ev):
    events = ev["audit"]["events"]
    assert [e["type"] for e in events] == (["document_admitted"] * 3 + ["document_refused", "field_corrected"]
                                           + ["stage_run"] * 9 + ["signals_run"])
    assert [e["seq"] for e in events] == list(range(1, 16))
    assert {e["at"] for e in events} == {"2026-04-15T12:00:00.000Z"} and {e["ref"] for e in events} == {"screening:S1"}
    assert events[0] == {"seq": 1, "at": "2026-04-15T12:00:00.000Z", "type": "document_admitted",
                         "ref": "screening:S1", "docType": "passport", "sha256": "1" * 64,
                         "prev": audit.GENESIS, "hash": events[0]["hash"]}
    assert events[4]["field"] == "net" and "originalValue" not in events[4] and "value" not in events[4]
    sr = events[-1]
    assert (sr["ruleset"], sr["fired"], sr["passed"], sr["abstained"]) == (
        RULESET_VERSION, ["D-PAY-01", "D-PDF-01"], ["D-MRZ-01", "D-PDF-02"], ["D-MRZ-02"])
    v = audit.verify(events)
    assert v == {"ok": True, "brokenAt": None, "sealed": 15, "head": events[-1]["hash"]}
    assert ev["footer"]["auditHead"] == events[-1]["hash"] and ev["footer"]["auditEvents"] == 15
    assert ev["audit"]["prev"] == audit.GENESIS
    log = json.dumps(events)
    assert not re.search(r"Jordan|Lee|Elm St|Acme|2610|2,61|Oakville|credit-report|payslip-1", log)


def test_audit_tampering_breaks_the_chain(ev):
    events = copy.deepcopy(ev["audit"]["events"])
    events[5]["version"] = "9.9.9"
    assert audit.verify(events)["brokenAt"] == 5
    events = copy.deepcopy(ev["audit"]["events"])
    del events[3]
    assert audit.verify(events)["ok"] is False


def test_seal_continues_an_existing_log():
    prior = build()["audit"]["events"]
    again = report.seal(report.run(assess.evaluate([]), documents=[], fields=[], comparisons=[],
                                   generated_at="2026-04-16T09:00:00.000Z"),
                        at="2026-04-16T09:00:00.000Z", audit_log=prior)
    ev2 = again["audit"]["events"]
    assert again["audit"]["prev"] == prior[-1]["hash"] and ev2[0]["prev"] == prior[-1]["hash"]
    assert ev2[0]["seq"] == len(prior) + 1 and ev2[0]["ref"] == "application"
    assert audit.verify(prior + ev2)["ok"] and again["footer"]["auditEvents"] == len(prior) + len(ev2)


def test_canonical_json_matches_js_audit():
    assert audit.canonical_json({"b": [1, True, None], "a": "é\n\"", "c": {"z": 2.0, "y": 0.5}}) == \
        '{"a":"é\\n\\"","b":[1,true,null],"c":{"y":0.5,"z":2}}'


def test_without_policy_or_documents():
    out = report.seal(report.run(assess.evaluate([]), documents=[], fields=[], comparisons=[],
                                 generated_at="2026-04-15T12:00:00.000Z"), at="2026-04-15T12:00:00.000Z")
    assert out["header"]["policyVersion"] is None
    assert out["completeness"]["text"] == "Evidence: no documents required by a unit policy"
    assert out["rules"]["line"] == "0 rules ran, the same for every applicant: 0 fired, 0 passed, 0 abstained."
    assert out["assessment"]["band"] == "low"
