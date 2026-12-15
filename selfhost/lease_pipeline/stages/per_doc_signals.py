"""Stage 5 Per-document signals (ADR-002, ADR-004). Rules return a Signal (fired|passed|abstained) or None if they do
not apply to the document type. Browser twin: js/pipeline/per-doc-signals.js (JS = Python, tests/pipeline-signals-cli.js).

Rules run in ADR-004 order of precision. Every rule starts in **observe mode**: it runs and its result is stored
(fired, passed and abstained alike), but a fired signal carries 0 points until the rule leaves OBSERVE after passing
the golden fixtures with acceptable false positives (ADR-004 scoring). D-DL-02 (licence barcode, B6d) comes last:
it is new, and runs on the back of a licence, a document the others mostly leave alone.
"""
from __future__ import annotations

from typing import Protocol

from ..contract import Document, Field, Signal
from ..rules.bank import InstitutionTransitRule, RunningBalanceRule
from ..rules.licence import LicenceBarcodeRule, OntarioLicenceNumberRule
from ..rules.mrz import MrzCheckDigitRule, MrzPrintedPageRule
from ..rules.payslip import PayslipArithmeticRule, PayslipRatesRule
from ..rules.pdf import ContentAfterCreationRule, EditedAfterCreationRule

STAGE_VERSION = "0.3.0"  # 0.1.0 (B8a): ADR-004 catalogue, all observed; 0.2.0 (B6d): D-DL-02; 0.3.0 (B13): SCORING


class PerDocRule(Protocol):
    rule_id: str
    rule_version: str

    def evaluate(self, doc: Document, fields: list[Field]) -> Signal | None: ...


DEFAULT_RULES: list[PerDocRule] = [
    MrzCheckDigitRule(), MrzPrintedPageRule(), OntarioLicenceNumberRule(), PayslipArithmeticRule(),
    RunningBalanceRule(), ContentAfterCreationRule(), PayslipRatesRule(), InstitutionTransitRule(),
    EditedAfterCreationRule(), LicenceBarcodeRule(),
]

# Rules whose fired signals count 0 points for now (ADR-004: new rules start in observe mode).
# B13 (2026-12-15, tests/parity/rule-decisions.json): high-precision rules on text-layer PDFs score; ID rules (photos,
# OCR) and medium-precision rules stay in observe mode until real documents are measured.
SCORING: frozenset[str] = frozenset({"D-PAY-01", "D-BANK-01", "D-PDF-02"})
OBSERVE: frozenset[str] = frozenset(r.rule_id for r in DEFAULT_RULES) - SCORING


def observed(s: Signal, observe: frozenset[str] | set[str]) -> Signal:
    return s.model_copy(update={"points": 0}) if s.rule_id in observe and s.points else s


def run(docs: list[Document], fields: list[Field], rules: list[PerDocRule] | None = None,
        observe: frozenset[str] | set[str] = OBSERVE) -> list[Signal]:
    out = []
    for rule in DEFAULT_RULES if rules is None else rules:
        for doc in docs:
            if (s := rule.evaluate(doc, fields)) is not None:
                out.append(observed(s, observe))
    return out
