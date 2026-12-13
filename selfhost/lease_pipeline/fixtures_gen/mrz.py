"""ICAO Doc 9303 TD3 (passport) machine-readable zone builder, with every check digit incl. the composite."""
from __future__ import annotations

import re
import unicodedata
from datetime import date

WEIGHTS = (7, 3, 1)


def _val(c: str) -> int:
    if c == "<":
        return 0
    if c.isdigit():
        return int(c)
    return ord(c) - 55  # A=10 ... Z=35


def check_digit(data: str) -> str:
    return str(sum(_val(c) * WEIGHTS[i % 3] for i, c in enumerate(data)) % 10)


def mrz_name(s: str) -> str:
    """Transliterate a Latin-script name for the MRZ: strip accents, drop apostrophes, spaces/hyphens -> '<'."""
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().upper()
    s = s.replace("'", "").replace("’", "")
    return re.sub(r"[^A-Z]+", "<", s).strip("<")


def yymmdd(d: date) -> str:
    return d.strftime("%y%m%d")


def td3(*, issuing: str, surname: str, given_names: str, number: str, nationality: str, dob: date, sex: str,
        expiry: date, personal_number: str = "", doc_code: str = "P") -> tuple[str, str]:
    name = mrz_name(surname) + "<<" + mrz_name(given_names)
    line1 = (doc_code.ljust(2, "<") + issuing.ljust(3, "<") + name)[:44].ljust(44, "<")
    num = number.ljust(9, "<")
    pn = personal_number.ljust(14, "<")
    mrz_sex = sex if sex in ("F", "M") else "<"  # 'X' is printed on the page, '<' in the MRZ
    b, e = yymmdd(dob), yymmdd(expiry)
    body = (num + check_digit(num) + nationality.ljust(3, "<") + b + check_digit(b) + mrz_sex + e + check_digit(e)
            + pn + check_digit(pn))
    line2 = body + check_digit(body[0:10] + body[13:20] + body[21:43])
    assert len(line1) == len(line2) == 44
    return line1, line2


# (data slice, check position) for each TD3 line-2 check digit.
CHECKS = {"documentNumber": (slice(0, 9), 9), "dateOfBirth": (slice(13, 19), 19), "expiryDate": (slice(21, 27), 27),
          "personalNumber": (slice(28, 42), 42)}


def _ok(data: str, cd: str) -> bool:
    if cd == "<":
        return check_digit(data) == "0"
    return cd.isdigit() and check_digit(data) == cd


def verify_td3(line1: str, line2: str) -> dict[str, bool]:
    out = {k: _ok(line2[s], line2[i]) for k, (s, i) in CHECKS.items()}
    out["composite"] = _ok(line2[0:10] + line2[13:20] + line2[21:43], line2[43])
    return out


def break_check_digit(line2: str, which: str) -> str:
    """Tamper operator helper: replace one check digit with a wrong one (deterministic: +1 mod 10)."""
    i = 43 if which == "composite" else CHECKS[which][1]
    cd = line2[i]
    wrong = str((int(cd) + 1) % 10) if cd.isdigit() else "1"
    return line2[:i] + wrong + line2[i + 1:]
