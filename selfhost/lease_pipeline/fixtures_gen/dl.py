"""Synthetic Ontario driver's licence numbers.

Layout A####-#####-##### (15 characters). The last six digits are YY MM DD of birth, so YY straddles the second
and third groups: A1234-5678Y-YMMDD. Per ADR-004 D-DL-01 only the **surname initial, YY and DD** are relied on;
the month digits are UNVERIFIED (older licences offset them for sex), so this generator fills them with **seeded
filler** (01-12 or 51-62) that does not encode the month. Rules must not read them. The eight name-code digits are
seeded filler too (the real derivation is not public).
"""
from __future__ import annotations

import random
from datetime import date

from .mrz import mrz_name


def ontario_dl_number(surname: str, dob: date, rng: random.Random) -> str:
    initial = mrz_name(surname)[0]
    code = "".join(str(rng.randrange(10)) for _ in range(8))
    month_filler = rng.choice([m for m in range(1, 13)] + [m + 50 for m in range(1, 13)])
    digits = code + dob.strftime("%y") + f"{month_filler:02d}" + dob.strftime("%d")  # 8 + 2 + 2 + 2 = 14
    return f"{initial}{digits[0:4]}-{digits[4:9]}-{digits[9:14]}"


def decode_ontario_dl(number: str) -> dict[str, str]:
    s = number.replace("-", "")
    return {"initial": s[0], "yy": s[9:11], "dd": s[13:15]}
