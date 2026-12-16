"""Stage 3 Normalize: typed records. SIN removed here (ADR-005 5g).

Typing (B6; mirrored by js/pipeline/normalize.js): extractors emit printed strings; this stage turns them into
  dates      -> ISO "YYYY-MM-DD" (printed 2026-03-13, 2026/03/13, 13 Mar 2026, March 13, 2026; MRZ YYMMDD)
  money      -> JSON number with at most 2 decimals, parsed from the decimal string (so it round-trips exactly;
                signal code compares in integer cents via round(v * 100))
  names      -> printed case kept; ALL-CAPS ID names title-cased; "SURNAME, GIVEN" (licence) -> "Given Surname"
  enums      -> pay frequency (weekly|biweekly|semimonthly|monthly), nationality code (CAN, ...), sex
A value that does not parse is kept as printed with its confidence capped at 0.5 (the user confirms it).
A user-corrected field keeps its originalValue (contract rule); typing never touches originalValue.

About 10% of random 9-digit numbers pass the SIN Luhn check, so value shape alone would eat bank account numbers.
A field is dropped when:
  1. its name says SIN / NAS / social insurance (any document type), or
  2. its value carries a SIN / NAS / social-insurance label next to a SIN-shaped number (any document type), or
  3. its value is a SIN-shaped, Luhn-valid number on a document type that prints SINs (T4, NOA, payslip).
Bank-statement account fields are never dropped by value shape (rule 3 does not apply to bank statements).
"""
from __future__ import annotations

import re

from ..contract import Document, Field

STAGE_VERSION = "0.4.0"  # 0.4.0 (B14): T4, NOA and credit report fields

_SIN_NAME = re.compile(r"(^|[^a-z])(sin|nas)([^a-z]|$)|social_?insurance|assurance_?sociale", re.I)
_SIN_VALUE = re.compile(r"^\s*(\d{3})([ -]?)(\d{3})\2(\d{3})\s*$")
_SIN_IN_TEXT = re.compile(r"(?<!\d)(\d{3})([ -]?)(\d{3})\2(\d{3})(?!\d)")
_SIN_LABEL = re.compile(r"\b(?:s\.?\s?i\.?\s?n\.?|n\.?\s?a\.?\s?s\.?|social\s+insurance|assurance\s+sociale)\b", re.I)
SIN_DOC_TYPES = frozenset({"t4", "notice_of_assessment", "payslip"})


def _snake(name: str) -> str:
    return re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", name)


def _luhn(digits: str) -> bool:
    total = 0
    for i, d in enumerate(int(c) for c in reversed(digits)):
        total += d if i % 2 == 0 else (d * 2 - 9 if d > 4 else d * 2)
    return total % 10 == 0


def _sin_shaped(value: object) -> bool:
    m = _SIN_VALUE.match(value) if isinstance(value, str) else None
    return bool(m and _luhn("".join(m.group(1, 3, 4))))


def _labelled_sin(value: object) -> bool:
    return isinstance(value, str) and bool(_SIN_LABEL.search(value) and _SIN_IN_TEXT.search(value))


def is_sin_like(f: Field, doc_type: str | None = None) -> bool:
    if _SIN_NAME.search(_snake(f.name)) or _labelled_sin(f.value):
        return True
    return doc_type in SIN_DOC_TYPES and _sin_shaped(f.value)


def run(fields: list[Field], documents: list[Document] | None = None) -> list[Field]:
    types = {d.id: d.type for d in documents or []}
    kept = [f for f in fields if not is_sin_like(f, types.get(f.doc_id))]
    return [typed(f, kept) for f in kept]


# ---------------------------------------------------------------- typing

DATE_FIELDS = frozenset({"payDate", "payPeriodStart", "payPeriodEnd", "periodStart", "periodEnd", "dateOfBirth",
                         "issueDate", "expiryDate", "letterDate", "startDate", "assessmentDate", "reportDate"})
MRZ_DATE_FIELDS = frozenset({"mrzDateOfBirth", "mrzExpiryDate"})
MONEY_FIELDS = frozenset({"regular", "bonus", "gross", "cpp", "ei", "tax", "totalDeductions", "net", "ytdRegular",
                          "ytdBonus", "ytdGross", "ytdCpp", "ytdEi", "ytdTax", "ytdTotalDeductions", "ytdNet", "rate",
                          "openingBalance", "closingBalance", "deposit", "annualSalary", "hourlyRate",
                          "employmentIncome", "incomeTaxDeducted", "totalIncome", "netIncome"})
NUMBER_FIELDS = frozenset({"hours", "hoursPerWeek"})
INT_FIELDS = frozenset({"taxYear", "score", "collections", "latePayments", "inquiries", "publicRecords",  # B14
                        "bankruptcies"})
CAPS_NAME_FIELDS = frozenset({"surname", "givenNames", "employee", "accountHolder", "signerName", "contactName",
                              "taxpayerName", "fullName"})
FREQUENCY = {"weekly": "weekly", "biweekly": "biweekly", "bi-weekly": "biweekly", "every two weeks": "biweekly",
             "semimonthly": "semimonthly", "semi-monthly": "semimonthly", "twice a month": "semimonthly",
             "monthly": "monthly"}
NATIONALITY = {"CANADIAN": "CAN", "CANADIENNE": "CAN", "UTOPIAN": "UTO", "AMERICAN": "USA", "BRITISH": "GBR",
               "INDIAN": "IND", "CHINESE": "CHN", "FILIPINO": "PHL", "FRENCH": "FRA", "MEXICAN": "MEX"}
PROVINCES = frozenset({"AB", "BC", "MB", "NB", "NL", "NS", "NT", "NU", "ON", "PE", "QC", "SK", "YT"})
MONTHS = {"jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6, "jul": 7, "aug": 8, "sep": 9, "oct": 10,
          "nov": 11, "dec": 12}
_YMD = re.compile(r"^(\d{4})[-/](\d{2})[-/](\d{2})$")
_DMY = re.compile(r"^(\d{1,2}) ([A-Za-z]{3})[a-z]*\.? (\d{4})$")
_MDY = re.compile(r"^([A-Za-z]{3})[a-z]*\.? (\d{1,2}), (\d{4})$")
_MONEY = re.compile(r"^(-?)\$?(\d{1,3}(?:,\d{3})*|\d+)(\.\d{1,2})?$")
_NUMBER = re.compile(r"^-?\d+(?:\.\d+)?$")


def _days_in_month(y: int, m: int) -> int:
    if m == 2:
        return 29 if (y % 4 == 0 and y % 100 != 0) or y % 400 == 0 else 28
    return 30 if m in (4, 6, 9, 11) else 31


def _iso(y: int, m: int, d: int) -> str | None:
    if not (1 <= m <= 12 and 1 <= d <= _days_in_month(y, m)):
        return None
    return f"{y:04d}-{m:02d}-{d:02d}"


def to_iso_date(s: str) -> str | None:
    s = s.strip()
    if m := _YMD.match(s):
        return _iso(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    if m := _DMY.match(s):
        mo = MONTHS.get(m.group(2).lower())
        return _iso(int(m.group(3)), mo, int(m.group(1))) if mo else None
    if m := _MDY.match(s):
        mo = MONTHS.get(m.group(1).lower())
        return _iso(int(m.group(3)), mo, int(m.group(2))) if mo else None
    return None


def to_money(s: str) -> float | None:
    m = _MONEY.match(s.strip())
    if not m:
        return None
    return round(float(m.group(1) + m.group(2).replace(",", "") + (m.group(3) or "")), 2)


def mrz_date(yymmdd: str, *, expiry_year: int | None = None, future: bool = False) -> str | None:
    """ICAO YYMMDD. Expiry: 20YY. Birth: 20YY unless that is after the document's expiry year, else 19YY."""
    if not re.fullmatch(r"\d{6}", yymmdd):
        return None
    yy, mm, dd = int(yymmdd[0:2]), int(yymmdd[2:4]), int(yymmdd[4:6])
    y = 2000 + yy
    if not future and (expiry_year is None or y > expiry_year):
        y = 1900 + yy
    return _iso(y, mm, dd)


def _is_letter(ch: str) -> bool:
    return ch.isalpha()


def title_case(s: str) -> str:
    out, prev_letter = [], False
    for ch in s.lower():
        out.append(ch.upper() if _is_letter(ch) and not prev_letter else ch)
        prev_letter = _is_letter(ch)
    return "".join(out)


def _all_caps(s: str) -> bool:
    return s.upper() == s and s.lower() != s


def name_case(s: str) -> str:
    s = " ".join(s.split())
    return title_case(s) if _all_caps(s) else s


def licence_name(s: str) -> str:
    sur, comma, given = s.partition(",")
    s = f"{given.strip()} {sur.strip()}" if comma else s
    return name_case(s)


def address_case(s: str) -> str:
    s = " ".join(s.split())
    if not _all_caps(s):
        return s
    out = []
    for tok in s.split(" "):
        core = tok.rstrip(",")
        if any(c.isdigit() for c in core) or core in PROVINCES:
            out.append(tok)
        else:
            out.append(title_case(tok))
    return " ".join(out)


def nationality(s: str) -> str | None:
    s = s.strip().upper()
    if re.fullmatch(r"[A-Z]{3}", s):
        return s
    m = re.match(r"^([A-Z]+)", s)
    return NATIONALITY.get(m.group(1)) if m else None


def _sibling(fields: list[Field], f: Field, name: str):
    return next((g.value for g in fields if g.doc_id == f.doc_id and g.name == name), None)


def _convert(f: Field, fields: list[Field]):
    """(typed value, ok). Values that are not strings are already typed."""
    v, name = f.value, f.name
    if not isinstance(v, str):
        return v, True
    kind = name.rsplit(".", 1)[-1] if name.startswith("transactions[") else name
    if kind in DATE_FIELDS or kind == "date":
        d = to_iso_date(v)
        return (d, True) if d else (v, False)
    if kind in MRZ_DATE_FIELDS:
        exp = _sibling(fields, f, "mrzExpiryDate")
        ey = int(exp[0:2]) + 2000 if isinstance(exp, str) and re.fullmatch(r"\d{6}", exp) else None
        d = mrz_date(v, expiry_year=ey, future=kind == "mrzExpiryDate")
        return (d, True) if d else (v, False)
    if kind in MONEY_FIELDS or kind in ("amount", "balance"):
        x = to_money(v)
        return (x, True) if x is not None else (v, False)
    if kind in INT_FIELDS:
        return (int(v.strip()), True) if re.fullmatch(r"\d{1,4}", v.strip()) else (v, False)
    if kind in NUMBER_FIELDS:
        return (round(float(v), 2), True) if _NUMBER.match(v.strip()) else (v, False)
    if kind == "frequency":
        x = FREQUENCY.get(" ".join(v.lower().split()))
        return (x, True) if x else (v, False)
    if kind == "nationality":
        x = nationality(v)
        return (x, True) if x else (v, False)
    if kind == "name":
        return licence_name(v), True
    if kind in CAPS_NAME_FIELDS:
        return name_case(v), True
    if kind == "address":
        return address_case(v), True
    if kind == "sex":
        return v.strip().upper(), True
    if kind == "mrz":  # two lines joined by a newline, kept verbatim
        return v, True
    return " ".join(v.split()), True


def typed(f: Field, fields: list[Field]) -> Field:
    value, ok = _convert(f, fields)
    update = {"value": value}
    if not ok:
        update["confidence"] = min(f.confidence, 0.5)
    return f.model_copy(update=update)
