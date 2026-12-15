"""B6b: pattern pass for OCR'd ID photos. A phone photo loses the tiny printed labels ("4d DL/NO", "3 DOB"), so after
the label pass the values are found by their shape and their order on the card. Only for OCR layers (the layer's
extractor starts with "ocr/"), only for fields the label pass missed; extractor pattern/<type>@<v>, confidence
PATTERN_CONFIDENCE. Mirrors js/pipeline/extract.js (ocrPatterns).

Ontario driver's licence (front), in reading order: licence number (A9999-99999-99999; the first character is the
surname's initial, so a digit OCR read there is mapped back to its look-alike letter), "SURNAME, GIVEN NAMES" (a name
the label pass cut at the comma is dropped: OCR split the line), the address: the lines up to the first date, not
labels, whose last one ends in a postal code (look-alikes repaired by position: K1V read as KIV; an address the label
pass read gets the same repair), else no address (a partial address would compare as a different one), then dates YYYY/MM/DD: birth, issue, expiry (kept only when in that order); the sex letter on the
issue/expiry row; the class code on a later row.

Passport data page: the document number (1-2 letters + 6-7 digits) and the issuing state (3 letters) on its row;
surname, then given names: the next two lines that are letters only; nationality "X / Y" (not the PASSPORT / PASSEPORT
title) and a sex letter on its row; three DD MON YYYY dates: the earliest is birth, then issue, then expiry.
"""
from __future__ import annotations

import re

from .layout import Line, Segment
from .out import Out

STAGE = "0.1.0"
DL = f"pattern/drivers_licence@{STAGE}"
PASSPORT = f"pattern/passport@{STAGE}"
PATTERN_CONFIDENCE = 0.8

UP = "A-ZÀ-ÖØ-Þ"  # upper-case Latin letters incl. accented (explicit ranges: same in JS and Python)
DL_NUMBER = re.compile(r"^([A-Z0-9])([0-9]{4}-[0-9]{5}-[0-9]{5})$")
LOOKALIKE = {"0": "O", "1": "I", "2": "Z", "5": "S", "6": "G", "8": "B"}
DIGIT = {v: k for k, v in LOOKALIKE.items()} | {"L": "1", "D": "0", "Q": "0"}
POSTAL = re.compile(r"^(.*, ON) ([A-Z0-9]{3}) ([A-Z0-9]{3})$")
NAME_LINE = re.compile(rf"^[{UP}][{UP}'\- ]*, [{UP}][{UP}'\- ]*$")
YMD = re.compile(r"^[0-9]{4}/[0-9]{2}/[0-9]{2}$")
CLASS = re.compile(r"^[A-Z]{1,2}[0-9]?$")
SEX = re.compile(r"^[MFX]$")
LETTERS = re.compile(rf"^[{UP}][{UP}'\- ]*$")
PASSPORT_NO = re.compile(r"^[A-Z]{1,2}[0-9]{6,7}$")
STATE = re.compile(r"^[A-Z]{3}$")
NATIONALITY = re.compile(rf"^[{UP}]{{4,}} / [{UP}]{{4,}}$")
DMY = re.compile(r"^([0-9]{2}) ([A-Z]{3}) ([0-9]{4})$")
MONTHS = {m: i + 1 for i, m in enumerate("JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split())}


def is_ocr(layer: dict) -> bool:
    return str(layer.get("extractor") or "").startswith("ocr/")


def licence_number(s: str) -> str | None:
    m = DL_NUMBER.match(s)
    if not m:
        return None
    first = LOOKALIKE.get(m.group(1), m.group(1))
    return first + m.group(2) if re.match(r"^[A-Z]$", first) else None


def postal(s: str) -> str | None:
    """'CITY, ON A9A 9A9' with look-alikes repaired by position (letter, digit, letter, digit, letter, digit)."""
    m = POSTAL.match(s)
    if not m:
        return None
    code = m.group(2) + m.group(3)
    fixed = "".join((LOOKALIKE.get(c, c) if k % 2 == 0 else DIGIT.get(c, c)) for k, c in enumerate(code))
    if not re.match(r"^[A-Z][0-9][A-Z][0-9][A-Z][0-9]$", fixed):
        return None
    return f"{m.group(1)} {fixed[:3]} {fixed[3:]}"


def _ordered(lines: list[Line]) -> list[Line]:
    return sorted(lines, key=lambda ln: (ln.page, ln.y0))


def _segs(lines: list[Line]):
    for i, ln in enumerate(lines):
        for s in ln.segments:
            yield i, s


def _put(out: Out, name: str, value, seg: Segment | list, extractor: str) -> None:
    if not out.has(name):
        out.put(name, value, seg.words if isinstance(seg, Segment) else seg, extractor=extractor,
                confidence=PATTERN_CONFIDENCE)


def _name(lines: list[Line], after: int):
    """(line index, segments) of the first 'SURNAME, GIVEN' after the licence number: one segment, or a segment
    ending in ',' and the next one on its row (OCR read the two halves as two lines)."""
    for i, ln in enumerate(lines):
        if i <= after:
            continue
        for k, s in enumerate(ln.segments):
            if NAME_LINE.match(s.text):
                return i, [s]
            if s.text.endswith(",") and k + 1 < len(ln.segments):
                both = [s, ln.segments[k + 1]]
                if NAME_LINE.match(" ".join(x.text for x in both)):
                    return i, both
    return None


def repair_address(out: Out) -> None:
    """An address the label pass read: its postal code with look-alikes repaired too (K1V read as KIV)."""
    for k, f in enumerate(out.fields):
        if f.name == "address" and isinstance(f.value, str):
            fixed = postal(f.value)
            if fixed and fixed != f.value:
                out.fields[k] = f.model_copy(update={"value": fixed})


def licence(out: Out, lines: list[Line]) -> None:
    repair_address(out)
    lines = _ordered(lines)
    segs = list(_segs(lines))
    num = next(((i, s, v) for i, s in segs if (v := licence_number(s.text))), None)
    if num is None:
        return
    _put(out, "licenceNumber", num[2], num[1], DL)
    cut = next((f for f in out.fields if f.name == "name" and str(f.value).endswith(",")), None)
    if cut is not None:  # and the surname / given names split from it
        for n in ("name", "surname", "givenNames"):
            out.drop(n)
    name = _name(lines, num[0])
    dates = [(i, s) for i, s in segs if i > num[0] and YMD.match(s.text)]
    if name is not None:
        _put(out, "name", " ".join(s.text for s in name[1]), [w for s in name[1] for w in s.words], DL)
        stop = dates[0][0] if dates else len(lines)
        addr = [s for ln in lines[name[0] + 1:stop] for s in ln.segments[:1] if "/" not in s.text][:2]
        last = postal(addr[-1].text) if addr else None
        if last and re.match(r"^[0-9]", addr[0].text):
            text = ", ".join([s.text for s in addr[:-1]] + [last])
            _put(out, "address", text, [w for s in addr for w in s.words], DL)
    if len(dates) >= 3:
        (bi, b), (ii, iss), (ei, exp) = dates[:3]
        if b.text < iss.text < exp.text:
            _put(out, "dateOfBirth", b.text, b, DL)
            _put(out, "issueDate", iss.text, iss, DL)
            _put(out, "expiryDate", exp.text, exp, DL)
            sex = next((s for i, s in segs if i == ei and SEX.match(s.text)), None)
            if sex is not None:
                _put(out, "sex", sex.text, sex, DL)
            cls = next((s for i, s in segs if i > ei and CLASS.match(s.text)), None)
            if cls is not None:
                _put(out, "licenceClass", cls.text, cls, DL)


def _dmy_key(s: str) -> str | None:
    m = DMY.match(s)
    if not m or m.group(2) not in MONTHS:
        return None
    return f"{m.group(3)}{MONTHS[m.group(2)]:02d}{m.group(1)}"


def passport(out: Out, lines: list[Line]) -> None:
    lines = _ordered(lines)
    segs = list(_segs(lines))
    num = next(((i, s) for i, s in segs if PASSPORT_NO.match(s.text)), None)
    if num is None:
        return
    _put(out, "documentNumber", num[1].text, num[1], PASSPORT)
    state = next((s for i, s in segs if i == num[0] and STATE.match(s.text)), None)
    if state is not None:
        _put(out, "issuingState", state.text, state, PASSPORT)
    dates = [(i, s, k) for i, s in segs if i > num[0] and (k := _dmy_key(s.text))]
    stop = dates[0][0] if dates else len(lines)
    names = [ln.segments[0] for ln in lines[num[0] + 1:stop]
             if len(ln.segments) == 1 and LETTERS.match(ln.segments[0].text) and len(ln.segments[0].text) > 1]
    if len(names) >= 2:
        _put(out, "surname", names[0].text, names[0], PASSPORT)
        _put(out, "givenNames", names[1].text, names[1], PASSPORT)
    nat = next(((i, s) for i, s in segs if i > num[0] and NATIONALITY.match(s.text)
                and not s.text.startswith("PASSPORT")), None)
    if nat is not None:
        _put(out, "nationality", nat[1].text, nat[1], PASSPORT)
        sex = next((s for i, s in segs if i == nat[0] and SEX.match(s.text)), None)
        if sex is not None:
            _put(out, "sex", sex.text, sex, PASSPORT)
    if len(dates) == 3:
        b, iss, exp = sorted(dates, key=lambda d: d[2])
        _put(out, "dateOfBirth", b[1].text, b[1], PASSPORT)
        _put(out, "issueDate", iss[1].text, iss[1], PASSPORT)
        _put(out, "expiryDate", exp[1].text, exp[1], PASSPORT)
