"""B9 stage 7 Assess (ADR-002, ADR-004): a review-attention band and what is missing, never an outcome.

Scoring (ADR-004): bands <3 low / 3-7 medium / >=8 high; at most 10 points per family; high also needs one
high-precision signal fired or two medium-precision signals from different families; observe-mode signals count 0;
an expired ID is a completeness item with 0 points. Completeness: one item per document type the unit policy requires
(ADR-005 5d). The corpus tests/parity/assess-cases.json is shared with tests/stage-assess.test.js (JS = Python).
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from lease_pipeline.contract import Assessment, Document, Field, Signal
from lease_pipeline.fixtures_gen import catalogue
from lease_pipeline.rules import RULESET_VERSION
from lease_pipeline.stages import assess, per_doc_signals

REPO = Path(__file__).resolve().parents[2]
CORPUS = json.loads((REPO / "tests" / "parity" / "assess-cases.json").read_text(encoding="utf-8"))["cases"]


# ---------------------------------------------------------------- shorthand -> contract objects (same in JS)

def signal(rule_id: str, status: str, points: int) -> Signal:
    return Signal(rule_id=rule_id, rule_version="1", status=status, points=points, title=f"Test rule {rule_id}",
                  question="Can you send the original document?",
                  assessability="unassessable" if status == "abstained" else "assessable")


def document(d: dict) -> Document:
    source = d.get("source", "pdf_text")
    return Document(id=d["id"], type=d["type"], type_confidence=1.0, source=source, sha256="0" * 64,
                    pages=None if source == "image" else 1)


def field(f: dict) -> Field:
    return Field(doc_id=f["docId"], name=f["name"], value=f["value"], page=1, extractor="test", confidence=1.0)


def evaluate(case: dict) -> dict:
    return assess.evaluate([signal(*s) for s in case["signals"]], case.get("missing", []),
                           docs=[document(d) for d in case.get("docs", [])],
                           fields=[field(f) for f in case.get("fields", [])], policy=case.get("policy"),
                           as_of=case.get("asOf"), observe=frozenset(case.get("observe", [])))


# ---------------------------------------------------------------- the shared corpus

@pytest.mark.parametrize("case", CORPUS, ids=[c["why"] for c in CORPUS])
def test_corpus(case):
    out = evaluate(case)
    a, basis, comp = out["assessment"], out["basis"], out["completeness"]
    exp = case["expect"]
    assert isinstance(a, Assessment)
    got = {"band": a.band, "points": basis["points"], "families": basis["families"],
           "strongEvidence": basis["strongEvidence"], "missing": a.missing, "complete": comp["complete"],
           "total": comp["total"], "toCollect": comp["toCollect"], "signalPoints": [s.points for s in a.signals],
           "observed": basis["observed"]}
    assert {k: got[k] for k in exp} == exp
    # the assessment keeps every signal (fired, passed, abstained) in order, and its missing list is the completeness one
    assert [(s.rule_id, s.status) for s in a.signals] == [(s[0], s[1]) for s in case["signals"]]
    assert comp["missing"] == a.missing
    assert a.ruleset_version == RULESET_VERSION


def test_corpus_covers_every_scoring_edge():
    whys = " ".join(c["why"] for c in CORPUS)
    for edge in ("lower bound", "upper bound", "family cap", "per family", "not reduced", "observe mode",
                 "different families", "one family", "precision entry", "expired", "expires today", "policy",
                 "information only"):
        assert edge in whys, edge


# ---------------------------------------------------------------- tables and families

def test_tables_equal_the_js_tables():
    src = (REPO / "js" / "pipeline" / "assess.js").read_text(encoding="utf-8")
    m = re.search(r"const TABLES = (\{.*?\n  \});", src, re.S)
    assert m, "js/pipeline/assess.js declares `const TABLES = {...};` as strict JSON"
    assert json.loads(m.group(1)) == assess.TABLES


def test_stage_versions_equal_on_both_sides_and_past_the_stub():
    src = (REPO / "js" / "pipeline" / "assess.js").read_text(encoding="utf-8")
    assert re.search(r"STAGE_VERSION = '([^']+)'", src).group(1) == assess.STAGE_VERSION
    assert re.search(r"RULESET_VERSION = '([^']+)'", src).group(1) == RULESET_VERSION
    assert assess.STAGE_VERSION not in ("0.0.1", "0.1.0")


FAMILY = {
    "D-MRZ-01": "MRZ", "D-MRZ-02": "MRZ", "D-DL-01": "DL", "D-DL-02": "DL", "D-PAY-01": "PAY", "D-PAY-02": "PAY",
    "D-BANK-01": "BANK", "D-BANK-02": "BANK", "D-PDF-01": "PDF", "D-PDF-02": "PDF", "X-ID-01": "ID", "X-ID-02": "ID",
    "X-ID-04": "ID", "X-PAY-01": "PAY", "X-PAY-02": "PAY", "X-YTD-01": "YTD", "X-YTD-04": "YTD", "X-INC-01": "INC",
    "X-EMP-01": "EMP", "X-META-01": "PDF", "X-META-02": "PDF", "X-DATE-03": "DATE",
}


def test_family_of_every_adr_004_rule():
    assert set(FAMILY) == set(catalogue.RULE_IDS)
    for rid, fam in FAMILY.items():
        assert assess.family(rid) == fam, rid
    assert assess.family("D-NEW-07") == "NEW"  # a new family gets its own cap
    assert assess.family("file_edited") == "file_edited"  # not a D-/X- id: its own family


def test_precision_of_every_adr_004_rule_matches_the_catalogue():
    words = {"H": "high", "M": "medium"}
    for r in catalogue.CATALOGUE:
        assert assess.precision(r.id) == words[r.precision], r.id
    for r in per_doc_signals.DEFAULT_RULES:
        assert assess.precision(r.rule_id) in ("high", "medium"), r.rule_id
    assert assess.precision("Z-NEW-01") is None


def test_numbers_are_adr_004():
    t = assess.TABLES
    assert t["bands"] == {"medium": 3, "high": 8} and t["familyCap"] == 10
    assert [assess.band_for(p) for p in (0, 2, 3, 7, 8, 30)] == ["low", "low", "medium", "medium", "high", "high"]


def test_policy_documents_match_the_browser_policy():
    src = (REPO / "js" / "policy.js").read_text(encoding="utf-8")
    keys = json.loads(re.search(r"const POLICY_DOC_TYPES=(\[[^\]]*\])", src).group(1).replace("'", '"'))
    assert list(assess.TABLES["policyDocs"]) == keys
    labels = (REPO / "js" / "doc-reader.js").read_text(encoding="utf-8")
    for k, v in assess.TABLES["policyDocs"].items():
        assert f"{k}:'{v['label']}'" in labels, k  # same label the browser shows ("Document: Photo ID")


def test_unknown_policy_document_is_refused():
    with pytest.raises(ValueError):
        assess.evaluate([], policy={"version": 1, "requiredDocs": ["passport_photo"]})


def test_run_returns_a_contract_assessment_without_outcome():
    a = assess.run([signal("D-MRZ-01", "fired", 5)], ["payslip"])
    assert isinstance(a, Assessment) and a.band == "medium" and a.missing == ["payslip"]
    dumped = a.model_dump(mode="json", by_alias=True)
    assert set(dumped) == {"rulesetVersion", "band", "missing", "signals"}
    assert not re.search(r"outcome|approv|reject|declin|verdict", json.dumps(dumped), re.I)


def test_pure_inputs_not_mutated():
    sigs = [signal("D-MRZ-01", "fired", 5)]
    assess.evaluate(sigs, observe=frozenset({"D-MRZ-01"}))
    assert sigs[0].points == 5
