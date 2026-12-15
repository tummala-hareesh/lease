"""B13: the dated decision per rule (tests/parity/rule-decisions.json) is what the stages do. Same check on the JS side:
tests/rule-decisions.test.js."""
from __future__ import annotations

import json
from pathlib import Path

from lease_pipeline.stages import assess, cross_doc_signals, per_doc_signals

D = json.loads((Path(__file__).resolve().parents[2] / "tests" / "parity" / "rule-decisions.json").read_text("utf-8"))


def test_every_rule_has_a_dated_decision():
    ids = [r.rule_id for r in per_doc_signals.DEFAULT_RULES + cross_doc_signals.DEFAULT_RULES]
    assert sorted(ids) == sorted(D["rules"])
    assert D["decided"] == "2026-12-15"
    assert all(v["decision"] in ("score", "observe", "info") and v["reason"] for v in D["rules"].values())
    info = {r.rule_id for r in cross_doc_signals.DEFAULT_RULES if r.info}
    assert info == {k for k, v in D["rules"].items() if v["decision"] == "info"}


def test_observe_sets_follow_the_decisions():
    observe = {k for k, v in D["rules"].items() if v["decision"] in ("observe", "info")}
    assert set(per_doc_signals.OBSERVE) | set(cross_doc_signals.OBSERVE) == observe
    assert set(per_doc_signals.OBSERVE) <= {r.rule_id for r in per_doc_signals.DEFAULT_RULES}


def test_only_high_precision_rules_score():
    prec = assess.TABLES["precision"]
    scoring = [k for k, v in D["rules"].items() if v["decision"] == "score"]
    assert len(scoring) == 7 and all(prec[k] == "high" for k in scoring)
