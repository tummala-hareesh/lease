"""Passport: the MRZ (ICAO 9303 TD3, every check digit incl. composite) and the printed data page.

Printed fields read the value under each bilingual label; MRZ fields are named mrz* so D-MRZ-02 can compare the two.
Check results are booleans (mrzCheck*). Mirrors js/pipeline/extract.js (passport).
"""
from __future__ import annotations

import re

from ..rules.mrz import mrz_check_ok
from . import ocr_patterns
from .layout import Line, Word, below, build_lines
from .out import Out

PRINTED = "pdf_text/passport@0.1.0"
MRZ = "mrz/passport@0.1.0"

LABELS = [
    ("issuingState", re.compile(r"^(?:Issuing state|Issuing country|Country code)", re.I)),
    ("documentNumber", re.compile(r"^(?:Passport No|Passport number|Document No)", re.I)),
    ("surname", re.compile(r"^(?:Surname|Last name)", re.I)),
    ("givenNames", re.compile(r"^(?:Given names|Given name|First names)", re.I)),
    ("nationality", re.compile(r"^Nationality", re.I)),
    ("dateOfBirth", re.compile(r"^Date of birth", re.I)),
    ("sex", re.compile(r"^Sex\b", re.I)),
    ("issueDate", re.compile(r"^Date of issue", re.I)),
    ("expiryDate", re.compile(r"^Date of expiry", re.I)),
]
TD3_1 = re.compile(r"^P[A-Z<][A-Z<]{42}$")
TD3_2 = re.compile(r"^[A-Z0-9<]{44}$")


def printed_below(out: Out, lines: list[Line], labels) -> None:
    for name, rx in labels:
        for ln in lines:
            seg = next((s for s in ln.segments if rx.search(s.text)), None)
            if seg is None:
                continue
            val = below(lines, ln, seg)
            if val is not None:
                out.add_seg(name, val)
                break


def _compact(ln: Line) -> str:
    return "".join(w.text for w in ln.words).replace("«", "<").upper()


def find_td3(lines: list[Line]) -> tuple[str, str, list[Word], list[Word]] | None:
    for a, b in zip(lines, lines[1:]):
        l1, l2 = _compact(a), _compact(b)
        if a.page == b.page and TD3_1.match(l1) and TD3_2.match(l2):
            return l1, l2, a.words, b.words
    return None


def _name_part(s: str) -> str:
    return " ".join(s.replace("<", " ").split())


def mrz_fields(out: Out, lines: list[Line]) -> None:
    td3 = find_td3(lines)
    if td3 is None:
        return
    l1, l2, w1, w2 = td3
    put = lambda name, value, words: out.put(name, value, words, extractor=MRZ)  # noqa: E731
    put("mrz", f"{l1}\n{l2}", w1 + w2)
    sur, _, given = l1[5:].partition("<<")
    put("mrzIssuingState", l1[2:5].replace("<", ""), w1)
    put("mrzSurname", _name_part(sur), w1)
    put("mrzGivenNames", _name_part(given), w1)
    put("mrzDocumentNumber", l2[0:9].replace("<", ""), w2)
    put("mrzNationality", l2[10:13].replace("<", ""), w2)
    put("mrzDateOfBirth", l2[13:19], w2)
    put("mrzSex", "X" if l2[20] == "<" else l2[20], w2)
    put("mrzExpiryDate", l2[21:27], w2)
    put("mrzPersonalNumber", l2[28:42].replace("<", ""), w2)
    put("mrzCheckDocumentNumber", mrz_check_ok(l2[0:9], l2[9]), w2)
    put("mrzCheckDateOfBirth", mrz_check_ok(l2[13:19], l2[19]), w2)
    put("mrzCheckExpiryDate", mrz_check_ok(l2[21:27], l2[27]), w2)
    put("mrzCheckPersonalNumber", mrz_check_ok(l2[28:42], l2[42]), w2)
    put("mrzCheckComposite", mrz_check_ok(l2[0:10] + l2[13:20] + l2[21:43], l2[43]), w2)


def extract(doc_id: str, layer: dict) -> list:
    out = Out(doc_id, PRINTED)
    lines = build_lines(layer)
    printed_below(out, lines, LABELS)
    if ocr_patterns.is_ocr(layer):  # B6b: a photo's labels are often unreadable
        ocr_patterns.passport(out, lines)
    mrz_fields(out, lines)
    return out.fields
