"""Stage 3 Normalize: typed records. SIN removed here, by field name and by value shape (ADR-005 5g)."""
from __future__ import annotations

import re

from ..contract import Field

STAGE_VERSION = "0.1.0"

_SIN_NAME = re.compile(r"(^|[^a-z])sin([^a-z]|$)|social_?insurance", re.I)
_SIN_VALUE = re.compile(r"^\s*(\d{3})([ -]?)(\d{3})\2(\d{3})\s*$")


def _snake(name: str) -> str:
    return re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", name)


def _luhn(digits: str) -> bool:
    total = 0
    for i, d in enumerate(int(c) for c in reversed(digits)):
        total += d if i % 2 == 0 else (d * 2 - 9 if d > 4 else d * 2)
    return total % 10 == 0


def is_sin_like(f: Field) -> bool:
    """SIN-named field, or a 9-digit value (optionally 3-3-3 with spaces/dashes) that passes the SIN Luhn check."""
    if _SIN_NAME.search(_snake(f.name)):
        return True
    m = _SIN_VALUE.match(f.value) if isinstance(f.value, str) else None
    return bool(m and _luhn("".join(m.group(1, 3, 4))))


def run(fields: list[Field]) -> list[Field]:
    return [f for f in fields if not is_sin_like(f)]
