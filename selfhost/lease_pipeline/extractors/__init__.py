"""Deterministic extractors per document type (ADR-003): PDF text layer first, MRZ for passports.

Each takes (doc_id, text layer) and returns contract Fields with raw printed values; stage 3 (normalize) types them.
js/pipeline/extract.js mirrors every extractor (ADR-001 parity).
"""
from __future__ import annotations

from collections.abc import Callable

from . import bank, letter, licence, passport, payslip

EXTRACTORS: dict[str, Callable] = {
    "payslip": payslip.extract,
    "bank_statement": bank.extract,
    "passport": passport.extract,
    "employment_letter": letter.extract,
    "drivers_licence": licence.extract,
}
