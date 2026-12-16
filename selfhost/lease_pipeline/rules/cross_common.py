"""Shared helpers for cross-document rules (stage 6). Mirrored in js/pipeline/cross-doc-signals.js; output must be
byte-identical JSON on both sides (money through money(), dates as ISO strings, no float formatting).

Rule shape: `evaluate(docs, fields, comparisons) -> Signal | None`. A cross-document rule gives ONE Signal for the
whole application: fired, passed or abstained (stored either way: proof the same rules ran for everyone), or None
when the applicant sent none of the document types it compares. Name, date-of-birth, employer and deposit-payer
agreement come from stage 4's Comparisons (B7) and are never re-matched here. A value read with confidence below
0.8 counts as not read (the same floor as stage 4).
"""
from __future__ import annotations

import re
from datetime import date

from ..contract import Comparison, Document, Evidence, Field, Signal
from ..stages.resolve import MIN_CONF, NAME_FIELDS, RANK, SOURCES
from .common import Rule, cents

ID_TYPES = ("passport", "drivers_licence", "pr_card")
FINANCIAL_TYPES = ("payslip", "bank_statement", "employment_letter", "t4", "notice_of_assessment", "credit_report")
SAME = ("exact", "equivalent", "compatible")  # levels that count as the same name / employer
PERIODS = {"weekly": 52, "biweekly": 26, "semimonthly": 24, "monthly": 12}
_ISO = re.compile(r"^(\d{4})-(\d{2})-(\d{2})\Z", re.ASCII)  # = JS: ASCII digits, no trailing newline
_LABELS = {"passport": "passport", "drivers_licence": "driver's licence", "pr_card": "PR card",
           "employment_letter": "employment letter", "credit_report": "credit report",
           "notice_of_assessment": "notice of assessment", "t4": "T4", "reference_letter": "reference letter",
           "previous_lease": "previous lease"}


def by_doc(fields: list[Field]) -> dict[str, dict[str, Field]]:
    """doc id -> field name -> the first field of that name (as stage 4 reads them)."""
    out: dict[str, dict[str, Field]] = {}
    for f in fields:
        out.setdefault(f.doc_id, {}).setdefault(f.name, f)
    return out


def ok(f: Field | None) -> bool:
    return f is not None and f.confidence >= MIN_CONF


def num(f: Field | None) -> float | None:
    v = f.value if ok(f) else None
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def txt(f: Field | None) -> str | None:
    v = f.value if ok(f) else None
    return v if isinstance(v, str) and v.strip() else None


def cents_of(f: Field | None) -> int | None:
    v = num(f)
    return None if v is None else cents(v)


_EPOCH = date(1970, 1, 1).toordinal()


def days(s: str | None) -> int | None:
    """ISO date -> days since 1970-01-01 (None if not a valid date)."""
    m = _ISO.match(s) if isinstance(s, str) else None
    if not m:
        return None
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    leap = (y % 4 == 0 and y % 100 != 0) or y % 400 == 0
    month_days = [31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    if y < 1 or not (1 <= mo <= 12 and 1 <= d <= month_days[mo - 1]):
        return None
    return date(y, mo, d).toordinal() - _EPOCH


def iso(n: int) -> str:
    """Days since 1970-01-01 -> ISO date (inverse of days())."""
    return date.fromordinal(n + _EPOCH).isoformat()


def weekday(n: int) -> int:
    """Monday = 0 ... Sunday = 6 (1970-01-01 was a Thursday)."""
    return (n + 3) % 7


def shift_business_days(n: int, k: int) -> int:
    """Move k business days (Monday-Friday; statutory holidays are not modelled) from day n; k may be negative."""
    step = 1 if k > 0 else -1
    left = abs(k)
    while left:
        n += step
        if weekday(n) < 5:
            left -= 1
    return n


def best(levels: list[str]) -> str:
    known = [lv for lv in levels if lv != "unknown"]
    return min(known, key=RANK.__getitem__) if known else "unknown"


def level(comparisons: list[Comparison], fld: str, a: str, b: str) -> str | None:
    for c in comparisons:
        if c.field == fld and ((c.doc_a == a and c.doc_b == b) or (c.doc_a == b and c.doc_b == a)):
            return c.level
    return None


def name_of(fs: dict[str, Field]) -> tuple[str | None, Field | None]:
    """The name stage 4 compares (same field order), and the field to point at."""
    for n in NAME_FIELDS:
        if n in fs:
            return (txt(fs[n]), fs[n])
    for g, s in (("givenNames", "surname"), ("mrzGivenNames", "mrzSurname")):
        if g in fs or s in fs:
            gv, sv = txt(fs.get(g)), txt(fs.get(s))
            return (f"{gv} {sv}" if gv and sv else None), fs.get(s) or fs.get(g)
    return None, None


def value_of(fs: dict[str, Field], attr: str) -> tuple[str | None, Field | None]:
    for n in SOURCES[attr]:
        if n in fs:
            return txt(fs[n]), fs[n]
    return None, None


def label(doc: Document, fs: dict[str, Field]) -> str:
    if doc.type == "payslip":
        d = txt(fs.get("payDate"))
        return f"payslip of {d}" if d else "payslip"
    if doc.type == "bank_statement":
        a, b = txt(fs.get("periodStart")), txt(fs.get("periodEnd"))
        return f"bank statement of {a} to {b}" if a and b else "bank statement"
    return _LABELS.get(doc.type, doc.type.replace("_", " "))


def ev(doc_id: str, f: Field | None, text: str) -> Evidence:
    return Evidence(doc_id=doc_id, page=f.page if f else None, bbox=f.bbox if f else None, text=text)


def note(doc_id: str, text: str) -> Evidence:
    return Evidence(doc_id=doc_id, text=text)


def cap(s: str) -> str:
    return s[:1].upper() + s[1:]


def plural(n: int, one: str, many: str | None = None) -> str:
    return f"{n} {one if n == 1 else (many or one + 's')}"


class CrossRule(Rule):
    """A Rule over the whole application (stage 6)."""

    precision = "M"  # ADR-004 expected precision: H | M (stage 7 uses it for the "high needs strong evidence" rule)
    info = False     # info-only rules (ADR-004 "Info only"): always 0 points, never leave observe

    def abstain_at(self, doc_id: str, reason: str) -> Signal:
        return self._signal("abstained", 0, [note(doc_id, reason)], "unassessable")

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        raise NotImplementedError
