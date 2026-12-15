"""B6c: MRZ repair for OCR'd passports (ICAO 9303 TD3; research 08 rec. 3). Mirrors js/pipeline/extract.js (mrzRepair).

OCR reads about half of MRZ lines exactly (spike 08). Most slips are look-alikes in the wrong class of position (1 for
I in a name, O for 0 in a date, | for I) and filler runs one '<' short or long. repair_td3 takes two OCR'd lines and:

1. cleans them: spaces removed, '«' -> '<', upper case;
2. fixes the length to 44: line 1 by padding or trimming its trailing filler; line 2 by stretching or shrinking its
   longest filler run in the personal-number field (an inserted '<' counts as repaired);
3. repairs each character by its position's class: letters (line 1 from position 2, nationality), digits (check
   digits, dates), either (document and personal numbers: left as read, there is no telling 0 from O there), sex.

Names: no check digit covers line 1, and a repair there can be wrong with nothing to show it (OCR read EMILIE as
EM1L1|E: two characters for one I, so the repair gives EMILIIE). names_ok is True only when line 1's names were read
with nothing to repair (upper-case letters and '<' only); otherwise the MRZ names are not used.

Every line-2 position changed or inserted is listed in `repaired`. Line 2 holds every check digit (SPANS: the positions
each one covers), so a rule can tell a check digit that fails on characters read as printed (a real mismatch) from
one that fails on characters the repair had to guess (an unreliable read). None: not a TD3 MRZ, or a character that is
not a look-alike in a position that needs one.
"""
from __future__ import annotations

from dataclasses import dataclass

TO_LETTER = {"0": "O", "1": "I", "2": "Z", "5": "S", "6": "G", "8": "B", "|": "I", "!": "I", "}": "J", "]": "J"}
TO_DIGIT = {"O": "0", "Q": "0", "D": "0", "I": "1", "L": "1", "|": "1", "!": "1", "Z": "2", "S": "5", "G": "6",
            "B": "8"}
LETTERS, DIGITS = set("ABCDEFGHIJKLMNOPQRSTUVWXYZ"), set("0123456789")
ALPHABET = LETTERS | DIGITS | {"<"}

LETTER2 = tuple(range(10, 13))
DIGIT2 = (9, *range(13, 20), *range(21, 28), 43)
SPANS = {
    "document number": tuple(range(0, 10)),
    "date of birth": tuple(range(13, 20)),
    "expiry date": tuple(range(21, 28)),
    "personal number": tuple(range(28, 43)),
    "composite": (*range(0, 10), *range(13, 20), *range(21, 44)),
}


@dataclass(frozen=True)
class Td3:
    lines: tuple[str, str]
    repaired: tuple[int, ...]
    names_ok: bool


def _clean(s: str) -> str:
    return "".join(s.split()).replace("«", "<")


def _line1(raw: str) -> tuple[str, bool] | None:
    s = _clean(raw)
    if not s or s[0] not in "Pp" or not 40 <= len(s) <= 48:
        return None
    names_ok = True
    out = ["P"]
    for k, c in enumerate(s[1:], 1):
        read = c
        c = c.upper()
        if k >= 2 and c in TO_LETTER:
            c = TO_LETTER[c]
        if c not in ALPHABET or (k >= 2 and c in DIGITS):
            if k < 5:
                return None
            c = "<"
        if k >= 5 and c != read:
            names_ok = False
        out.append(c)
    s = "".join(out)
    if len(s) < 44:
        s += "<" * (44 - len(s))
    elif len(s) > 44:
        if set(s[44:]) != {"<"}:
            return None
        s = s[:44]
    return s, names_ok


def _fit(s: str) -> tuple[str, tuple[int, ...]] | None:
    """Line 2 at 44 characters: the longest filler run in the personal number (28-41) stretched or shrunk."""
    delta = 44 - len(s)
    if delta == 0:
        return s, ()
    best = None
    i = 26
    while i < len(s) - 2:
        if s[i] == "<":
            j = i
            while j < len(s) - 2 and s[j] == "<":
                j += 1
            if j - i >= 3 and (best is None or j - i > best[1] - best[0]):
                best = (i, j)
            i = j
        else:
            i += 1
    if best is None or (best[1] - best[0]) + delta < 1:
        return None
    a, b = best
    run = b - a + delta
    fitted = s[:a] + "<" * run + s[b:]
    inserted = tuple(range(a + (b - a), a + run)) if delta > 0 else ()
    return fitted, inserted


def _line2(raw: str) -> tuple[str, tuple[int, ...]] | None:
    s = _clean(raw).upper()
    if not 40 <= len(s) <= 48:
        return None
    fit = _fit(s)
    if fit is None:
        return None
    s, inserted = fit
    out, repaired = [], set(inserted)
    for k, c in enumerate(s):
        want = c
        if k in DIGIT2 or (k == 42 and c != "<"):
            want = TO_DIGIT.get(c, c)
            if want not in DIGITS and not (k == 42 and want == "<"):
                return None
        elif k in LETTER2:
            want = TO_LETTER.get(c, c)
            if want not in LETTERS and want != "<":
                return None
        elif k == 20:
            if c not in "MFX<":
                return None
        elif c not in ALPHABET:
            return None
        if want != c:
            repaired.add(k)
        out.append(want)
    return "".join(out), tuple(sorted(repaired))


def repair_td3(line1: str, line2: str) -> Td3 | None:
    a = _line1(line1)
    b = _line2(line2)
    if a is None or b is None:
        return None
    return Td3((a[0], b[0]), b[1], a[1])
