"""D-DL-01: Ontario driver's licence number <-> surname initial and birth date (ADR-004; research 01 finding 9).
D-DL-02 (B6d): the PDF417 barcode on the back <-> the front (below).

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
BARCODE_NUMBER = "barcodeLicenceNumber"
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
        if raw is None and field(fields, doc.id, BARCODE_NUMBER) is not None:
            return None  # the back of the licence: D-DL-02 judges it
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


# ---------------------------------------------------------------- D-DL-02 (B6d)

NO_BACK = "The back of the licence (its barcode) was not provided or could not be read."
NO_FRONT = "The front of the licence was not read, so the barcode cannot be compared with it."
_FOLD = str.maketrans({"O": "0", "Q": "0", "D": "0", "I": "1", "L": "1", "S": "5", "B": "8", "Z": "2", "G": "6"})


def _edits(a: str, b: str) -> int:
    row = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        prev, row[0] = row[0], i
        for j, cb in enumerate(b, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (ca != cb))
    return row[-1]


def _close(a: str, b: str, ocr: bool) -> bool:
    return _edits(a, b) <= (max(len(a), len(b)) // 8 if ocr else 0)


def barcode_same(kind: str, front: str, code: str, ocr: bool) -> bool | None:
    """Does a front value match the barcode's? None when one cannot be compared (a non-Latin name)."""
    if kind == "licenceNumber":
        a, b = re.sub(r"[\s-]", "", front).upper(), re.sub(r"[\s-]", "", code).upper()
        return a.translate(_FOLD) == b.translate(_FOLD) if ocr else a == b
    if kind == "dateOfBirth":
        return front == code
    a, b = mrz_form(front), mrz_form(code)
    if a is None or b is None or not b:
        return None
    if kind == "givenNames":  # the barcode may carry the first given name only (DAD empty)
        a = " ".join(a.split()[:len(b.split())])
    return _close(a, b, ocr)


class LicenceBarcodeRule(Rule):
    """D-DL-02. On the back (barcode* Fields): every front in the file set (a printed licenceNumber), compared on what a
    re-issued card keeps. Issue and expiry dates, address and sex are not compared: a new card changes them."""

    rule_id, rule_version, points = "D-DL-02", "1", 5
    title = "Ontario licence barcode matches the front"
    question = "Can you show us the back of the driver's licence?"
    doc_types = ("drivers_licence",)

    PAIRS = (("licenceNumber", BARCODE_NUMBER, "licence number"), ("dateOfBirth", "barcodeDateOfBirth", "date of birth"),
             ("surname", "barcodeSurname", "surname"), ("givenNames", "barcodeGivenNames", "given names"))

    def evaluate(self, doc: Document, fields: list[Field]) -> Signal | None:
        if not self.applies(doc):
            return None
        backs = {f.doc_id for f in fields if f.name == BARCODE_NUMBER}
        if doc.id not in backs:
            return None if backs else self.abstain(doc, NO_BACK)
        fronts = list(dict.fromkeys(f.doc_id for f in fields if f.name == "licenceNumber" and text(f)))
        compared, differ = 0, []
        for fid in fronts:
            for kind, code_name, label in self.PAIRS:
                pf, bf = field(fields, fid, kind), field(fields, doc.id, code_name)
                if text(pf) is None or text(bf) is None:
                    continue
                same = barcode_same(kind, text(pf), text(bf), str(pf.extractor or "").startswith("ocr"))
                if same is None:
                    continue
                compared += 1
                if not same:
                    differ.append(ev(fid, pf, f"Front ({fid}) {label}: {pf.value}"))
                    differ.append(ev(doc.id, bf, f"Barcode {label}: {bf.value}"))
        if compared == 0:
            return self.abstain(doc, NO_FRONT)
        if differ:
            return self.fired(differ)
        n = len(fronts)
        return self.passed([Evidence(doc_id=doc.id, text=f"The barcode matches the front ({compared} fields on {n} "
                                                          f"licence front{'s' if n > 1 else ''}).")])
