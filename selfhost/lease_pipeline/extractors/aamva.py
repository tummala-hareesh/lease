"""B6d: AAMVA DL/ID barcode payload (the PDF417 on the back of a North American licence). Mirrors js/pipeline/extract.js
(AAMVA).

parse(text) -> {"iin", "elements"} | None: the header ("@", "ANSI " + issuer number), the first subfile (by its
designator's offset; by its type when the offset is off), one element per line ("DAQ" + value).
fields(doc_id, text) -> barcode* Fields: the licence number (in the front's 5-5-5 form when it has that shape), names,
dates (ISO), sex. Address and the rest stay out: D-DL-02 compares only what a re-issued card keeps.
"""
from __future__ import annotations

import re

from ..contract import Field

EXTRACTOR = "aamva/drivers_licence@0.1.0"
SEX = {"1": "M", "2": "F", "9": "X", "M": "M", "F": "F", "X": "X"}
_EMPTY = {"", "NONE", "UNAVL", "UNK"}


def parse(text: str) -> dict | None:
    i = text.find("ANSI ")
    if not text.startswith("@") or i < 0 or len(text) < i + 27:
        return None
    iin, typ = text[i + 5:i + 11], text[i + 17:i + 19]
    off, ln = text[i + 19:i + 23], text[i + 23:i + 27]
    if not (iin.isascii() and iin.isdigit() and off.isascii() and off.isdigit() and ln.isascii() and ln.isdigit()):
        return None
    start = int(off)
    if not text.startswith(typ, start):
        start = text.find(typ, i + 27)
        if start < 0:
            return None
    sub = text[start + 2:start + int(ln)]
    el: dict[str, str] = {}
    for line in re.split(r"[\n\r]", sub):
        if re.match(r"^D[A-Z]{2}", line) and line[:3] not in el:
            el[line[:3]] = line[3:].strip()
    return {"iin": iin, "elements": el} if el.get("DAQ") else None


def _iso(y: int, m: int, d: int) -> str | None:
    if not 1 <= m <= 12:
        return None
    days = [31, 29 if (y % 4 == 0 and y % 100 != 0) or y % 400 == 0 else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return f"{y:04d}-{m:02d}-{d:02d}" if 1 <= d <= days[m - 1] else None


def date(s: str) -> str | None:
    """CCYYMMDD (Canada) or MMDDCCYY (United States)."""
    if not re.fullmatch(r"[0-9]{8}", s or ""):
        return None
    if 1900 <= int(s[:4]) <= 2100:
        return _iso(int(s[:4]), int(s[4:6]), int(s[6:]))
    return _iso(int(s[4:]), int(s[:2]), int(s[2:4]))


def licence_number(s: str) -> str:
    return f"{s[0]}{s[1:5]}-{s[5:10]}-{s[10:]}" if re.fullmatch(r"[A-Z][0-9]{14}", s) else s


def fields(doc_id: str, text: str) -> list[Field]:
    a = parse(text)
    if a is None:
        return []
    el = a["elements"]
    given = " ".join(v for v in (el.get("DAC") or el.get("DCT", ""), el.get("DAD", "")) if v not in _EMPTY)
    values = [
        ("barcodeLicenceNumber", licence_number(el["DAQ"])),
        ("barcodeSurname", el.get("DCS")),
        ("barcodeGivenNames", given or None),
        ("barcodeDateOfBirth", date(el.get("DBB", ""))),
        ("barcodeIssueDate", date(el.get("DBD", ""))),
        ("barcodeExpiryDate", date(el.get("DBA", ""))),
        ("barcodeSex", SEX.get(el.get("DBC", ""))),
        ("barcodeIssuer", a["iin"]),
    ]
    return [Field(doc_id=doc_id, name=n, value=v, page=1, extractor=EXTRACTOR, confidence=1.0)
            for n, v in values if v not in (None, "")]
