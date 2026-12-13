"""Stage 3 Normalize: typed records. SIN removed here (ADR-005 5g).

About 10% of random 9-digit numbers pass the SIN Luhn check, so value shape alone would eat bank account numbers.
A field is dropped when:
  1. its name says SIN / NAS / social insurance (any document type), or
  2. its value carries a SIN / NAS / social-insurance label next to a SIN-shaped number (any document type), or
  3. its value is a SIN-shaped, Luhn-valid number on a document type that prints SINs (T4, NOA, payslip).
Bank-statement account fields are never dropped by value shape (rule 3 does not apply to bank statements).
"""
from __future__ import annotations

import re

from ..contract import Document, Field

STAGE_VERSION = "0.2.0"

_SIN_NAME = re.compile(r"(^|[^a-z])(sin|nas)([^a-z]|$)|social_?insurance|assurance_?sociale", re.I)
_SIN_VALUE = re.compile(r"^\s*(\d{3})([ -]?)(\d{3})\2(\d{3})\s*$")
_SIN_IN_TEXT = re.compile(r"(?<!\d)(\d{3})([ -]?)(\d{3})\2(\d{3})(?!\d)")
_SIN_LABEL = re.compile(r"\b(?:s\.?\s?i\.?\s?n\.?|n\.?\s?a\.?\s?s\.?|social\s+insurance|assurance\s+sociale)\b", re.I)
SIN_DOC_TYPES = frozenset({"t4", "notice_of_assessment", "payslip"})


def _snake(name: str) -> str:
    return re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", name)


def _luhn(digits: str) -> bool:
    total = 0
    for i, d in enumerate(int(c) for c in reversed(digits)):
        total += d if i % 2 == 0 else (d * 2 - 9 if d > 4 else d * 2)
    return total % 10 == 0


def _sin_shaped(value: object) -> bool:
    m = _SIN_VALUE.match(value) if isinstance(value, str) else None
    return bool(m and _luhn("".join(m.group(1, 3, 4))))


def _labelled_sin(value: object) -> bool:
    return isinstance(value, str) and bool(_SIN_LABEL.search(value) and _SIN_IN_TEXT.search(value))


def is_sin_like(f: Field, doc_type: str | None = None) -> bool:
    if _SIN_NAME.search(_snake(f.name)) or _labelled_sin(f.value):
        return True
    return doc_type in SIN_DOC_TYPES and _sin_shaped(f.value)


def run(fields: list[Field], documents: list[Document] | None = None) -> list[Field]:
    types = {d.id: d.type for d in documents or []}
    return [f for f in fields if not is_sin_like(f, types.get(f.doc_id))]
