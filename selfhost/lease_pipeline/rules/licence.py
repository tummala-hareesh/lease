"""D-DL-01: Ontario driver's licence number <-> surname initial and birth date (ADR-004; research 01 finding 9).

Layout A####-#####-#####: the letter is the surname initial; digits 9-10 are the birth year (YY) and the last two
the day of birth (DD). The month digits are UNVERIFIED (older licences offset them for sex) and are never read, nor
are the eight name-code digits. Mirrored in js/pipeline/per-doc-signals.js.
"""
from __future__ import annotations

import re

from ..contract import Document, Evidence, Field, Signal
from .common import Rule, ev, field, text, unread
from .mrz import mrz_form

_NUMBER = re.compile(r"^[A-Z]\d{14}$")
_ISO = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def surname_initial(surname: str) -> str | None:
    form = mrz_form(surname)
    return form[0] if form else None


class OntarioLicenceNumberRule(Rule):
    rule_id, rule_version, points = "D-DL-01", "1", 4
    title = "Ontario licence number matches surname initial and birth date (year, day)"
    question = "Can you show us the original driver's licence?"
    doc_types = ("drivers_licence",)

    def evaluate(self, doc: Document, fields: list[Field]) -> Signal | None:
        if not self.applies(doc):
            return None
        nf = field(fields, doc.id, "licenceNumber")
        raw = text(nf)
        if raw is None:
            return self.abstain(doc, unread(fields, doc, "The licence number"))
        number = re.sub(r"[\s-]", "", raw).upper()
        if not _NUMBER.match(number):
            return self.abstain(doc, f"The licence number {raw} is not in the Ontario format (A####-#####-#####).")
        dobf, surf = field(fields, doc.id, "dateOfBirth"), field(fields, doc.id, "surname")
        dob = text(dobf) if text(dobf) and _ISO.match(text(dobf)) else None
        initial = surname_initial(text(surf)) if text(surf) else None
        checks: list[tuple[str, str, str, Field | None]] = []
        if initial:
            checks.append(("surname initial", number[0], initial, surf))
        if dob:
            checks.append(("birth year (YY)", number[9:11], dob[2:4], dobf))
            checks.append(("day of birth (DD)", number[13:15], dob[8:10], dobf))
        if not checks:
            return self.abstain(doc, "The surname and date of birth on the licence could not be read.")
        differ = [(label, got, want, f) for label, got, want, f in checks if got != want]
        if not differ:
            return self.passed([Evidence(doc_id=doc.id, text=f"Licence number {raw} matches "
                                         + ", ".join(c[0] for c in checks) + ".")])
        out = [ev(doc.id, nf, f"Licence number {raw}")]
        for label, got, want, f in differ:
            out.append(ev(doc.id, f, f"{label}: the number has {got}, the card shows {want}"))
        return self.fired(out)
