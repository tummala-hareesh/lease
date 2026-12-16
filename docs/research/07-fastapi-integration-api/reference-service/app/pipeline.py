"""Pipeline interfaces: Extractor (document bytes -> fields) and SignalRule (fields -> signals).

Mirrors the browser code: js/extract.js (parseMrz, mrzOk) and js/risk.js (fixed points, bands
<3 low, 3-7 medium, >=8 high). Real extractors (PaddleOCR/docTR, pdfplumber, PassportEye, a cloud
OCR in a Canadian region) plug in behind the same Protocol.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date
from typing import Any, Protocol

from .schemas import ID_DOCUMENTS, DocumentType, Signal, SignalSource

RULESET_VERSION = "2026-12"

# Fields that reveal income. Withheld unless policy + consent permit income review.
INCOME_FIELDS = frozenset({
    "gross_pay", "net_pay", "ytd_gross", "hourly_rate", "annual_salary", "monthly_income",
    "payroll_deposit_amounts", "total_income", "employment_income",
})


# ---------------------------------------------------------------- interfaces
class Extractor(Protocol):
    name: str
    version: str

    def supports(self, doc_type: DocumentType) -> bool: ...
    def extract(self, doc_type: DocumentType, content: bytes) -> dict[str, Any]: ...


@dataclass
class ExtractedDoc:
    document_id: str
    document_type: DocumentType
    fields: dict[str, Any]


@dataclass
class RuleContext:
    docs: list[ExtractedDoc]
    applicant_name: str
    today: date
    income_review_permitted: bool

    def of(self, *types: DocumentType) -> list[ExtractedDoc]:
        return [d for d in self.docs if d.document_type in types]


class SignalRule(Protocol):
    id: str
    version: str
    uses_income: bool  # rules that read INCOME_FIELDS only run when income review is permitted

    def evaluate(self, ctx: RuleContext) -> list[Signal]: ...


# ---------------------------------------------------------------- MRZ (ICAO Doc 9303)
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
    """Passport (TD3, two 44-char lines). Canadian passports start 'P<CAN'."""
    rows = [re.sub(r"\s", "", ln).replace("«", "<").upper() for ln in lines]
    rows = [r for r in rows if len(r) >= 26]
    for a, b in zip(rows, rows[1:]):
        if re.match(r"^P[<A-Z]", a) and 40 <= len(a) <= 46 and 40 <= len(b) <= 46:
            dob, exp = _fix_num(b[13:19]), _fix_num(b[21:27])
            valid = mrz_check_ok(b[0:9], b[9]) and mrz_check_ok(dob, b[19]) and mrz_check_ok(exp, b[27])
            sur, _, given = a[5:].partition("<<")
            expiry = f"20{exp[0:2]}-{exp[2:4]}-{exp[4:6]}" if exp.isdigit() else None
            return {"name": (given.replace("<", " ").strip() + " " + sur.replace("<", " ").strip()).title(),
                    "country": a[2:5].replace("<", ""), "expiry": expiry, "mrz_valid": valid}
    return None


# ---------------------------------------------------------------- demo extractor
class PlainTextExtractor:
    """Demo only: reads UTF-8 text. MRZ for ID documents, 'key: value' lines for everything else."""

    name, version = "plain-text-demo", "0.1"

    def supports(self, doc_type: DocumentType) -> bool:
        return True

    def extract(self, doc_type: DocumentType, content: bytes) -> dict[str, Any]:
        lines = content.decode("utf-8", "replace").splitlines()
        if doc_type in ID_DOCUMENTS and (mrz := parse_td3(lines)):
            return mrz
        out: dict[str, Any] = {}
        for ln in lines:
            key, sep, val = ln.partition(":")
            if sep:
                k, v = key.strip().lower().replace(" ", "_"), val.strip()
                try:
                    out[k] = float(v.replace(",", "").replace("$", ""))
                except ValueError:
                    out[k] = v
        return out


# ---------------------------------------------------------------- rules
class MrzCheckDigitRule:
    id, version, uses_income = "mrz_failed", "1", False

    def evaluate(self, ctx: RuleContext) -> list[Signal]:
        return [Signal(
            rule_id=self.id, rule_version=self.version, points=5,
            title="ID: machine-readable zone fails its check digits",
            evidence="Check digits on the bottom lines do not compute. Usually a misread photo or an "
                     "altered document: ask to see the original.",
            source=SignalSource(label="ICAO Doc 9303 check digits",
                                url="https://www.icao.int/publications/pages/publication.aspx?docnum=9303"),
            document_ids=[d.document_id],
        ) for d in ctx.of(*ID_DOCUMENTS) if d.fields.get("mrz_valid") is False]


class IdExpiredRule:
    id, version, uses_income = "id_expired", "1", False

    def evaluate(self, ctx: RuleContext) -> list[Signal]:
        out = []
        for d in ctx.of(*ID_DOCUMENTS):
            exp = d.fields.get("expiry")
            if isinstance(exp, str) and exp < ctx.today.isoformat():
                out.append(Signal(rule_id=self.id, rule_version=self.version, points=2,
                                  title="ID: expired", evidence=f"Expiry date read: {exp}.",
                                  document_ids=[d.document_id]))
        return out


DEFAULT_RULES: list[SignalRule] = [MrzCheckDigitRule(), IdExpiredRule()]
DEFAULT_EXTRACTORS: list[Extractor] = [PlainTextExtractor()]


def band_for(points: int) -> str:
    return "high" if points >= 8 else "medium" if points >= 3 else "low"


def run_rules(ctx: RuleContext, rules: list[SignalRule] = DEFAULT_RULES) -> list[Signal]:
    signals = [s for r in rules if ctx.income_review_permitted or not r.uses_income for s in r.evaluate(ctx)]
    return sorted(signals, key=lambda s: -s.points)
