"""Shared helpers for per-document rules (stage 5). Mirrored in js/pipeline/per-doc-signals.js; output must be
byte-identical JSON on both sides, so every number shown in evidence text goes through money() / plain strings.

Rule shape: `evaluate(doc, fields) -> Signal | None` (None = the rule does not apply to this document type).
A rule returns its nominal points when it fires; the stage applies observe mode (0 points, ADR-004).
Unreadable or missing fields -> `abstained`, 0 points, and the reason in the evidence text (ADR-002).
"""
from __future__ import annotations

import math

from ..contract import Document, Evidence, Field, Signal


def field(fields: list[Field], doc_id: str, name: str) -> Field | None:
    return next((f for f in fields if f.doc_id == doc_id and f.name == name), None)


def num(f: Field | None) -> float | None:
    v = None if f is None else f.value
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def text(f: Field | None) -> str | None:
    v = None if f is None else f.value
    return v if isinstance(v, str) and v.strip() else None


def rnd(x: float) -> int:
    """Round half up (as JS Math.round), not Python's half-to-even."""
    return math.floor(x + 0.5)


def cents(x: float) -> int:
    return rnd(x * 100)


def money(c: int) -> str:
    """Integer cents -> "$1,234.56" / "-$12.00" (same digits in JS)."""
    sign, c = ("-" if c < 0 else ""), abs(c)
    whole, frac = divmod(c, 100)
    return f"{sign}${whole:,}.{frac:02d}"


def unread(fields: list[Field], doc: Document, what: str) -> str:
    """Abstain reason: the extractor abstained on the whole document (needs OCR), or the field is not there."""
    if any(f.doc_id == doc.id and f.extractor.startswith("abstain/") for f in fields):
        return f"{what} could not be read yet (photo or scan: needs OCR)."
    return f"{what} could not be read on this document."


def ev(doc_id: str, f: Field | None, txt: str) -> Evidence:
    return Evidence(doc_id=doc_id, page=f.page if f else None, bbox=f.bbox if f else None, text=txt)


class Rule:
    rule_id = ""
    rule_version = "1"
    points = 0
    title = ""
    question = ""
    source_link: str | None = None
    doc_types: tuple[str, ...] = ()  # empty = every document type

    def applies(self, doc: Document) -> bool:
        return not self.doc_types or doc.type in self.doc_types

    def _signal(self, status: str, points: int, evidence: list[Evidence], assessability: str) -> Signal:
        return Signal(rule_id=self.rule_id, rule_version=self.rule_version, status=status, points=points,
                      title=self.title, evidence=evidence, question=self.question, source_link=self.source_link,
                      assessability=assessability)

    def abstain(self, doc: Document, reason: str) -> Signal:
        return self._signal("abstained", 0, [Evidence(doc_id=doc.id, text=reason)], "unassessable")

    def passed(self, evidence: list[Evidence] | None = None) -> Signal:
        return self._signal("passed", 0, evidence or [], "assessable")

    def fired(self, evidence: list[Evidence], points: int | None = None) -> Signal:
        return self._signal("fired", self.points if points is None else points, evidence, "assessable")
