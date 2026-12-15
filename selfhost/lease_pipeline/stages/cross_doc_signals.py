"""Stage 6 Cross-document signals (ADR-002, ADR-004) over Documents, Fields and stage 4's Comparisons. Browser twin:
js/pipeline/cross-doc-signals.js (JS = Python, selfhost/tests/test_cross_doc_signals_parity.py).

One Signal per rule for the whole application (fired | passed | abstained; None when the applicant sent none of the
document types a rule compares), in ADR-004 order of precision. Name, date-of-birth, employer and deposit-payer
agreement come from stage 4 (B7), never re-matched. Every rule starts in **observe mode**: it runs and its result is
stored, but a fired signal carries 0 points until the rule leaves OBSERVE after passing the golden fixtures with
acceptable false positives (ADR-004 scoring). INFO rules (ADR-004 "Info only") always carry 0 points.

Not here (ADR-004): X-ADDR-*, X-DUP-*, X-YTD-03, X-INC-02/04 (deferred), X-ID-05 and X-INC-03 (info, need the credit
report / NOA extractors). Never: rent-to-income, income thresholds, income source, thin credit, missing NOA.
"""
from __future__ import annotations

from typing import Protocol

from ..contract import Comparison, Document, Field, Signal
from ..rules.deposits import DepositPayerRule, NetPayDepositRule
from ..rules.employment import EmployerNameRule, FreeMailContactRule, LetterSalaryRule
from ..rules.identity import IdDateOfBirthRule, IdFinancialNameRule, IdNameRule
from ..rules.meta import CopiesOnlyRule, SameToolRule, SharedFontSubsetsRule
from ..rules.statements import OverlappingStatementsRule
from ..rules.ytd import YtdCppEiRule, YtdGrossRule

STAGE_VERSION = "0.2.0"  # 0.1.0 (B8b): ADR-004 cross-document catalogue, all in observe mode; 0.2.0 (B13): SCORING


class CrossDocRule(Protocol):
    rule_id: str
    rule_version: str
    info: bool

    def evaluate(self, docs: list[Document], fields: list[Field],
                 comparisons: list[Comparison]) -> Signal | None: ...


DEFAULT_RULES: list[CrossDocRule] = [
    IdDateOfBirthRule(), YtdGrossRule(), OverlappingStatementsRule(), YtdCppEiRule(), SharedFontSubsetsRule(),
    IdNameRule(), IdFinancialNameRule(), NetPayDepositRule(), DepositPayerRule(), LetterSalaryRule(),
    EmployerNameRule(), SameToolRule(),
    CopiesOnlyRule(), FreeMailContactRule(),  # info only
]

# Info-only rules: 0 points by design (ADR-004 "Info only"), whatever the observe set says.
INFO: frozenset[str] = frozenset(r.rule_id for r in DEFAULT_RULES if r.info)
# Rules whose fired signals count 0 points for now (ADR-004: new rules start in observe mode).
# B13 (2026-12-15, tests/parity/rule-decisions.json): high-precision rules on text-layer PDFs score; ID rules (photos,
# OCR) and medium-precision rules stay in observe mode until real documents are measured.
SCORING: frozenset[str] = frozenset({"X-YTD-01", "X-YTD-04", "X-META-02", "X-DATE-03"})
OBSERVE: frozenset[str] = frozenset(r.rule_id for r in DEFAULT_RULES) - SCORING


def observed(s: Signal, observe: frozenset[str] | set[str]) -> Signal:
    return s.model_copy(update={"points": 0}) if (s.rule_id in observe or s.rule_id in INFO) and s.points else s


def run(docs: list[Document], fields: list[Field], comparisons: list[Comparison],
        rules: list[CrossDocRule] | None = None, observe: frozenset[str] | set[str] = OBSERVE) -> list[Signal]:
    out = []
    for rule in DEFAULT_RULES if rules is None else rules:
        if (s := rule.evaluate(docs, fields, comparisons)) is not None:
            out.append(observed(s, observe))
    return out
