"""D-MRZ-01: passport MRZ check digits incl. composite (ICAO Doc 9303). Ports mrzOk/parseMrz from js/extract.js."""
from __future__ import annotations

import re
from typing import Any

from ..contract import Document, Evidence, Field, Signal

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


def parse_td3(lines: list[str]) -> dict[str, Any] | None:
    """Passport (TD3, two 44-char lines). Canadian passports start 'P<CAN'.

    mrz_valid covers document number, birth and expiry digits (as in js/extract.js);
    composite_valid covers the composite digit at position 44.
    """
    rows = [re.sub(r"\s", "", ln).replace("«", "<").upper() for ln in lines]
    rows = [r for r in rows if len(r) >= 26]
    for a, b in zip(rows, rows[1:]):
        if re.match(r"^P[<A-Z]", a) and 40 <= len(a) <= 46 and 40 <= len(b) <= 46:
            dob, exp = _fix_num(b[13:19]), _fix_num(b[21:27])
            valid = mrz_check_ok(b[0:9], b[9]) and mrz_check_ok(dob, b[19]) and mrz_check_ok(exp, b[27])
            composite = len(b) == 44 and mrz_check_ok(b[0:10] + b[13:20] + b[21:43], b[43])
            sur, _, given = a[5:].partition("<<")
            expiry = f"20{exp[0:2]}-{exp[2:4]}-{exp[4:6]}" if exp.isdigit() else None
            return {"name": (given.replace("<", " ").strip() + " " + sur.replace("<", " ").strip()).title(),
                    "country": a[2:5].replace("<", ""), "expiry": expiry, "mrz_valid": valid,
                    "composite_valid": composite}
    return None


class MrzCheckDigitRule:
    """Reads the Field named "mrz" (two lines joined by a newline) of a passport Document."""

    rule_id, rule_version, points = "D-MRZ-01", "1", 5
    title = "Passport: machine-readable zone check digits"
    question = "Can you show us the original passport, or a clearer photo of the photo page?"

    def evaluate(self, doc: Document, fields: list[Field]) -> Signal | None:
        if doc.type != "passport":
            return None
        mrz = next((f for f in fields if f.doc_id == doc.id and f.name == "mrz" and isinstance(f.value, str)), None)
        parsed = parse_td3(mrz.value.splitlines()) if mrz else None
        common = dict(rule_id=self.rule_id, rule_version=self.rule_version, title=self.title,
                      question=self.question, source_link=ICAO_9303)
        if parsed is None:
            return Signal(**common, status="abstained", points=0, assessability="unassessable")
        ok = parsed["mrz_valid"] and parsed["composite_valid"]
        evidence = [Evidence(doc_id=doc.id, page=mrz.page, bbox=mrz.bbox, text=mrz.value)]
        return Signal(**common, status="passed" if ok else "fired", points=0 if ok else self.points,
                      evidence=evidence, assessability="assessable")
