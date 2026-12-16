"""Stage 7 Assess (ADR-002, ADR-004): a review-attention band and what is missing. No outcome field (ADR-005 5a).

Browser twin: js/pipeline/assess.js (same TABLES, compared by tests/test_stage_assess.py; shared corpus
tests/parity/assess-cases.json). Pure: signals, documents, fields, the unit policy and an as-of date in, an Assessment
out. The band says how much attention the documents need from the landlord, never what to decide.

Scoring (ADR-004):
  * Only fired signals count, with their points; passed and abstained signals count 0 and are kept in
    Assessment.signals all the same (proof the same rules ran for everyone).
  * Observe mode: a rule in `observe` counts 0 points (stage 5/6 already store such signals with 0 points; assess
    applies it again so a stage that forgets cannot raise the band). A 0-point signal is "information only".
  * Family cap: points are summed per family and each family counts at most 10.
  * Bands on the capped total: <3 low, 3-7 medium, >=8 high.
  * High also needs strong evidence: at least one counting high-precision signal, or counting medium-precision
    signals from two different families. Otherwise a total of 8 or more stays medium. A rule with no precision entry
    never counts toward strong evidence.

Families come from the rule id `<D|X>-<FAMILY>-<nn>`: the middle part, mapped through TABLES["families"]. ID, MRZ,
DL, PAY, BANK, YTD, INC, EMP and DATE are their own families; X-PAY joins D-PAY (payslip and pay-deposit evidence);
D-PDF and X-META are one family, "PDF" (how a file was produced: one edited file must not count twice). A middle part
not in the table is its own family (a new rule family gets its own cap); an id outside the pattern is its own family.

Precision is ADR-004's H/M per rule (TABLES["precision"]); X-META-01 ("M-H" in ADR-004) counts as medium until the
bench shows it deserves high.

Completeness (ADR-005 5d): one evidence item per document type the unit policy requires (the browser's
js/policy.js requiredDocs: id, credit, paystub, letter, bank, lease, noa, t4), complete once a document of a matching
contract type was admitted; missing ones read "Document: <label>" as in the browser. Expired ID (ADR-004): when an ID
document's expiry date is before the as-of date and no ID document shows a current expiry, the ID item is incomplete
and reads "Identity verification: ask for a current ID (the one supplied has expired)", with a question to ask; it
never adds points. An expiry that could not be read is neither current nor expired.
"""
from __future__ import annotations

import re
from collections.abc import Iterable

from ..contract import Assessment, Document, Field, Signal
from ..rules import RULESET_VERSION

STAGE_VERSION = "1.0.0"  # 1.0.0 (B9): family cap, strong-evidence rule, observe mode, policy completeness, expired ID

# Mirrored as strict JSON in js/pipeline/assess.js (`const TABLES = {...};`).
TABLES: dict = {
    "version": "1.0.0",
    "bands": {"medium": 3, "high": 8},
    "familyCap": 10,
    "families": {"MRZ": "MRZ", "DL": "DL", "ID": "ID", "PAY": "PAY", "BANK": "BANK", "PDF": "PDF", "META": "PDF",
                 "YTD": "YTD", "INC": "INC", "EMP": "EMP", "DATE": "DATE"},
    "precision": {
        "D-MRZ-01": "high", "D-MRZ-02": "high", "D-DL-01": "high", "D-DL-02": "high", "D-PAY-01": "high",
        "D-PAY-02": "medium", "D-BANK-01": "high", "D-BANK-02": "medium", "D-PDF-01": "medium", "D-PDF-02": "high",
        "X-ID-01": "medium", "X-ID-02": "high", "X-ID-04": "medium", "X-PAY-01": "medium", "X-PAY-02": "medium",
        "X-YTD-01": "high", "X-YTD-04": "high", "X-INC-01": "medium", "X-EMP-01": "medium", "X-META-01": "medium",
        "X-META-02": "high", "X-DATE-03": "high",
    },
    "policyDocs": {
        "id": {"label": "Photo ID", "types": ["passport", "drivers_licence", "pr_card"]},
        "credit": {"label": "Credit report", "types": ["credit_report"]},
        "paystub": {"label": "Paystub", "types": ["payslip"]},
        "letter": {"label": "Employment letter", "types": ["employment_letter"]},
        "bank": {"label": "Bank statement", "types": ["bank_statement"]},
        "lease": {"label": "Previous lease", "types": ["previous_lease", "reference_letter"]},
        "noa": {"label": "CRA Notice of Assessment", "types": ["notice_of_assessment"]},
        "t4": {"label": "T4 slip", "types": ["t4"]},
    },
    "idTypes": {"passport": "the passport", "drivers_licence": "the driver's licence",
                "pr_card": "the permanent resident card"},
    "expiryFields": ["expiryDate", "mrzExpiryDate"],
    "expiredId": {
        "missing": "Identity verification: ask for a current ID (the one supplied has expired)",
        "title": "Ask for a current ID: {doc} has expired",
        "evidence": "Expiry date read: {date}.",
        "question": "Please show a current, unexpired government photo ID.",
    },
}

_RULE_ID = re.compile(r"^[A-Z]+-([A-Z0-9]+)-[0-9]+$")
_ISO_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def family(rule_id: str) -> str:
    m = _RULE_ID.match(rule_id)
    return TABLES["families"].get(m.group(1), m.group(1)) if m else rule_id


def precision(rule_id: str) -> str | None:
    return TABLES["precision"].get(rule_id)


def band_for(points: int) -> str:
    b = TABLES["bands"]
    return "high" if points >= b["high"] else "medium" if points >= b["medium"] else "low"


def observed(signals: Iterable[Signal], observe: Iterable[str] = ()) -> list[Signal]:
    """The signals as they count: a fired rule in observe mode carries 0 points. Inputs are not mutated."""
    obs = set(observe)
    return [s.model_copy(update={"points": 0}) if s.rule_id in obs and s.points else s for s in signals]


def basis(signals: Iterable[Signal], observe: Iterable[str] = ()) -> dict:
    """{points, families: {family: {points, counted}}, strongEvidence, observed} over signals already observed;
    `observed` lists the rules that fired in observe mode (counted 0)."""
    signals, obs = list(signals), set(observe)
    counting = [s for s in signals if s.status == "fired" and s.points > 0]
    raw: dict[str, int] = {}
    for s in counting:
        raw[family(s.rule_id)] = raw.get(family(s.rule_id), 0) + s.points
    cap = TABLES["familyCap"]
    families = {f: {"points": raw[f], "counted": min(raw[f], cap)} for f in sorted(raw)}
    high = any(precision(s.rule_id) == "high" for s in counting)
    medium_families = {family(s.rule_id) for s in counting if precision(s.rule_id) == "medium"}
    return {"points": sum(f["counted"] for f in families.values()), "families": families,
            "strongEvidence": high or len(medium_families) >= 2,
            "observed": list(dict.fromkeys(s.rule_id for s in signals if s.status == "fired" and s.rule_id in obs))}


def _expiry(fields: list[Field], doc_id: str) -> str | None:
    for name in TABLES["expiryFields"]:
        for f in fields:
            if f.doc_id == doc_id and f.name == name and isinstance(f.value, str) and _ISO_DATE.match(f.value):
                return f.value
    return None


def completeness(docs: Iterable[Document] = (), fields: Iterable[Field] = (), policy: dict | None = None,
                 as_of: str | None = None) -> dict:
    """{complete, total, missing, toCollect} from the unit policy's required documents and the ID expiry dates."""
    docs, fields = list(docs), list(fields)
    ids = [d for d in docs if d.type in TABLES["idTypes"]]
    expired, current = [], False
    if as_of:
        for d in ids:
            exp = _expiry(fields, d.id)
            if exp is not None and exp < as_of:
                expired.append((d, exp))
            elif exp is not None:
                current = True
    needs_current_id = bool(expired) and not current
    x = TABLES["expiredId"]
    to_collect = [{"docId": d.id, "title": x["title"].replace("{doc}", TABLES["idTypes"][d.type]),
                   "evidence": x["evidence"].replace("{date}", exp), "question": x["question"]}
                  for d, exp in expired] if needs_current_id else []
    have = {d.type for d in docs}
    missing: list[str] = []
    complete = total = 0
    required = list((policy or {}).get("requiredDocs") or [])
    for key in required:
        spec = TABLES["policyDocs"].get(key)
        if spec is None:
            raise ValueError(f"unknown document type in the unit policy: {key!r}")
        total += 1
        if key == "id" and needs_current_id:
            missing.append(x["missing"])
        elif have & set(spec["types"]):
            complete += 1
        else:
            missing.append("Document: " + spec["label"])
    if needs_current_id and "id" not in required:
        missing.append(x["missing"])
    return {"complete": complete, "total": total, "missing": missing, "toCollect": to_collect}


def evaluate(signals: Iterable[Signal], missing: Iterable[str] = (), *, docs: Iterable[Document] = (),
             fields: Iterable[Field] = (), policy: dict | None = None, as_of: str | None = None,
             observe: Iterable[str] = ()) -> dict:
    """{assessment: Assessment, completeness: {...}, basis: {...}}: the Assessment plus what the report explains."""
    observe = frozenset(observe)
    sigs = observed(signals, observe)
    b = basis(sigs, observe)
    band = band_for(b["points"])
    if band == "high" and not b["strongEvidence"]:
        band = "medium"
    comp = completeness(docs, fields, policy, as_of)
    comp["missing"] = [*missing, *comp["missing"]]
    a = Assessment(ruleset_version=RULESET_VERSION, band=band, missing=comp["missing"], signals=sigs)
    return {"assessment": a, "completeness": comp, "basis": b}


def run(signals: list[Signal], missing: list[str] | None = None, **kw) -> Assessment:
    return evaluate(signals, missing or (), **kw)["assessment"]
