"""Passport rules (ICAO Doc 9303 TD3). Mirrored in js/pipeline/per-doc-signals.js.

D-MRZ-01: every MRZ check digit incl. personal number and composite. Ports mrzOk/parseMrz from js/extract.js.
D-MRZ-02: MRZ <-> printed data page (document number, names, date of birth, expiry, sex, nationality). Names are
compared in MRZ form (accents stripped, apostrophes dropped, hyphens and spaces as separators); the ICAO digraphs
(Ä -> AE, Ö -> OE, Ü -> UE, ß -> SS, Å -> AA, Æ -> AE, Ø -> OE) are accepted as well, and a full name line allows
truncation. Dates compare on YYMMDD (the MRZ has no century). Non-Latin printed names are not compared.
"""
from __future__ import annotations

import re
import unicodedata
from typing import Any

from ..contract import Document, Evidence, Field, Signal
from .common import Rule, ev, field, text

ICAO_9303 = "https://www.icao.int/publications/pages/publication.aspx?docnum=9303"


def _mrz_val(c: str) -> int:
    if c == "<":
        return 0
    if c.isdigit():
        return int(c)
    return ord(c) - 55  # A=10 ... Z=35


def mrz_check_ok(data: str, check: str | None) -> bool:
    if not check or not re.fullmatch(r"[0-9<]", check):
        return False
    total = sum(_mrz_val(ch) * (7, 3, 1)[i % 3] for i, ch in enumerate(data))
    return total % 10 == (0 if check == "<" else int(check))


def _fix_num(s: str) -> str:
    return s.translate(str.maketrans({"O": "0", "I": "1", "L": "1", "B": "8", "S": "5", "Z": "2"}))


def _td3(lines: list[str]) -> tuple[dict[str, Any], list[str]] | None:
    rows = [re.sub(r"\s", "", ln).replace("«", "<").upper() for ln in lines]
    rows = [r for r in rows if len(r) >= 26]
    for a, b in zip(rows, rows[1:]):
        if re.match(r"^P[<A-Z]", a) and 40 <= len(a) <= 46 and 40 <= len(b) <= 46:
            dob, exp = _fix_num(b[13:19]), _fix_num(b[21:27])
            digits = [("document number", mrz_check_ok(b[0:9], b[9])), ("date of birth", mrz_check_ok(dob, b[19])),
                      ("expiry date", mrz_check_ok(exp, b[27]))]
            full = len(b) == 44
            personal = full and mrz_check_ok(b[28:42], b[42])
            composite = full and mrz_check_ok(b[0:10] + b[13:20] + b[21:43], b[43])
            sur, _, given = a[5:].partition("<<")
            expiry = f"20{exp[0:2]}-{exp[2:4]}-{exp[4:6]}" if exp.isdigit() else None
            failed = [label for label, ok in digits + [("personal number", personal), ("composite", composite)]
                      if not ok]
            return ({"name": (given.replace("<", " ").strip() + " " + sur.replace("<", " ").strip()).title(),
                     "country": a[2:5].replace("<", ""), "expiry": expiry, "mrz_valid": all(ok for _, ok in digits),
                     "composite_valid": composite}, failed)
    return None


def parse_td3(lines: list[str]) -> dict[str, Any] | None:
    """Passport (TD3, two 44-char lines). Canadian passports start 'P<CAN'.

    mrz_valid covers document number, birth and expiry digits (as in js/extract.js);
    composite_valid covers the composite digit at position 44.
    """
    r = _td3(lines)
    return r[0] if r else None


def td3_failed_digits(lines: list[str]) -> list[str] | None:
    """Labels of the TD3 check digits that do not add up, incl. personal number (43) and composite (44)."""
    r = _td3(lines)
    return r[1] if r else None


def _mrz_unread_reason(mrz: Field | None) -> str:
    if mrz is None:
        return "No machine-readable zone was read on this document."
    if mrz.value is None:
        return "The machine-readable zone could not be read yet (photo or scan: needs OCR)."
    return "The machine-readable zone is not in the passport (TD3) format."


# B11 + spike 08 (docs/research/08-b6-spikes): OCR reads only about half of MRZ lines exactly, with any engine. Until
# MRZ repair exists (alphabet A-Z0-9<, O/0 and I/1 by field position, check digits re-run), an MRZ from a photo or scan
# is not checked: D-MRZ-01 and D-MRZ-02 abstain rather than fire on a misread (= js/pipeline/per-doc-signals.js).
MRZ_OCR_REASON = ("Could not read the machine-readable zone reliably: it was read from a photo or scan (OCR). "
                  "Ask to see the original ID.")


def ocr_mrz(doc: Document, mrz: Field | None) -> bool:
    return mrz is not None and isinstance(mrz.value, str) and (
        doc.source in ("image", "pdf_scan") or str(mrz.extractor or "").startswith("ocr"))


class MrzCheckDigitRule(Rule):
    """D-MRZ-01. Reads the Field named "mrz" (two lines joined by a newline) of a passport Document."""

    rule_id, rule_version, points = "D-MRZ-01", "2", 5
    title = "Passport: machine-readable zone check digits"
    question = "Can you show us the original passport, or a clearer photo of the photo page?"
    source_link = ICAO_9303
    doc_types = ("passport",)

    def evaluate(self, doc: Document, fields: list[Field]) -> Signal | None:
        if not self.applies(doc):
            return None
        mrz = field(fields, doc.id, "mrz")
        if ocr_mrz(doc, mrz):
            return self.abstain(doc, MRZ_OCR_REASON)
        failed = td3_failed_digits(mrz.value.splitlines()) if mrz is not None and isinstance(mrz.value, str) \
            else None
        if failed is None:
            return self.abstain(doc, _mrz_unread_reason(mrz))
        if not failed:
            return self.passed([ev(doc.id, mrz, mrz.value)])
        return self.fired([ev(doc.id, mrz, mrz.value + "\nCheck digits that do not add up: " + ", ".join(failed))])


_DIGRAPHS = str.maketrans({"Ä": "AE", "ä": "AE", "Ö": "OE", "ö": "OE", "Ü": "UE", "ü": "UE", "ß": "SS", "ẞ": "SS",
                           "Å": "AA", "å": "AA", "Æ": "AE", "æ": "AE", "Ø": "OE", "ø": "OE", "Œ": "OE", "œ": "OE"})


def mrz_form(s: str, digraphs: bool = False) -> str | None:
    """A printed name in MRZ form ("Bélanger-Roy" -> "BELANGER ROY"); None if it has non-Latin letters."""
    if digraphs:
        s = s.translate(_DIGRAPHS)
    s = unicodedata.normalize("NFKD", s)
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    if any(ch.isalpha() and not ch.isascii() for ch in s):
        return None
    s = s.upper().replace("'", "").replace("’", "")
    return " ".join(re.sub(r"[^A-Z]+", " ", s).split())


def _name_ok(printed: str, mrz: str, truncated: bool) -> bool | None:
    forms = [f for f in (mrz_form(printed), mrz_form(printed, digraphs=True)) if f is not None]
    if not forms:
        return None
    return any(f == mrz or (truncated and mrz and f.startswith(mrz)) for f in forms)


def _compact(s: str) -> str:
    return re.sub(r"[\s<]", "", s).upper()


class MrzPrintedPageRule(Rule):
    """D-MRZ-02. Printed data-page fields vs the mrz* fields the passport extractor reads from the same page."""

    rule_id, rule_version, points = "D-MRZ-02", "1", 4
    title = "Passport: machine-readable zone matches the printed page"
    question = "Can you show us the original passport so we can compare the printed details?"
    source_link = ICAO_9303
    doc_types = ("passport",)

    PAIRS = (("documentNumber", "mrzDocumentNumber", "document number"), ("surname", "mrzSurname", "surname"),
             ("givenNames", "mrzGivenNames", "given names"), ("dateOfBirth", "mrzDateOfBirth", "date of birth"),
             ("expiryDate", "mrzExpiryDate", "expiry date"), ("sex", "mrzSex", "sex"),
             ("nationality", "mrzNationality", "nationality"))

    def _same(self, kind: str, printed: Field, mrz: Field, truncated: bool) -> bool | None:
        p, m = text(printed), mrz.value if isinstance(mrz.value, str) else None
        if p is None or m is None:
            return None
        if kind in ("dateOfBirth", "expiryDate"):
            iso = re.compile(r"^\d{4}-\d{2}-\d{2}$")
            return p[2:] == m[2:] if iso.match(p) and iso.match(m) else None
        if kind in ("surname", "givenNames"):
            return _name_ok(p, m, truncated)
        if kind == "sex":
            return p.upper() == m.upper() or (p.upper() == "X" and m in ("X", "<", ""))
        if kind == "nationality":
            return p == m if re.fullmatch(r"[A-Z]{3}", p) else None
        return _compact(p) == _compact(m)

    def evaluate(self, doc: Document, fields: list[Field]) -> Signal | None:
        if not self.applies(doc):
            return None
        mrz = field(fields, doc.id, "mrz")
        if ocr_mrz(doc, mrz):
            return self.abstain(doc, MRZ_OCR_REASON)
        if mrz is None or not isinstance(mrz.value, str) or field(fields, doc.id, "mrzDocumentNumber") is None:
            return self.abstain(doc, _mrz_unread_reason(mrz))
        truncated = not mrz.value.split("\n")[0].endswith("<")
        compared, differ = 0, []
        for kind, mrz_name, label in self.PAIRS:
            pf, mf = field(fields, doc.id, kind), field(fields, doc.id, mrz_name)
            same = None if pf is None or mf is None else self._same(kind, pf, mf, truncated)
            if same is None:
                continue
            compared += 1
            if not same:
                differ.append(ev(doc.id, pf, f"Printed {label}: {pf.value}"))
                differ.append(ev(doc.id, mf, f"Machine-readable zone {label}: {mf.value}"))
        if compared == 0:
            return self.abstain(doc, "The printed data page was not read, so it cannot be compared with the "
                                     "machine-readable zone.")
        if differ:
            return self.fired(differ)
        return self.passed([Evidence(doc_id=doc.id, text=f"{compared} printed fields match the machine-readable "
                                                          "zone.")])
