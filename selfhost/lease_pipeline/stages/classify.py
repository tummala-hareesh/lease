"""Stage 1 Classify (ADR-002): rules first over the text layer; the user can override and always wins.

Rules are ported from the browser's js/extract.js classifyDoc (bilingual EN/FR keyword cues, MRZ line) and retargeted
to the contract document types. They are data (RULES), mirrored in js/pipeline/classify-rules.js and compared by
tests/test_stage_classify.py, so the browser (js/pipeline/classify.js) and this module score the same text the same
way: same type, same typeConfidence, same cues (ADR-001 guardrails, B5 parity).

Scoring: the text is lowercased and its spaces normalised; each rule that matches adds its weight once to each of its
types and records its cue. The best type wins (ties: RULES["typeOrder"]); below RULES["threshold"] the document stays
"unknown" with confidence 0 and no cues. Out-of-scope records (insolvency, police, court searches) score towards
"unknown" so their landlord/tenant wording does not make them a lease.

typeConfidence (integer arithmetic, identical in JS): (40 + 3*min(best, 10) + floor(30*(best-second)/best)) / 100
-> grows with the amount of evidence and with the margin over the runner-up; 1.0 only for a user override.
"""
from __future__ import annotations

import io
import re

from ..contract import Document

STAGE_VERSION = "1.0.0"
ID_TYPES = ["passport", "drivers_licence", "pr_card"]


def _r(cue: str, types: list[str], weight: int, pattern: str, on: str = "text", compact: bool = False) -> dict:
    rule = {"cue": cue, "types": types, "weight": weight, "on": on, "pattern": pattern}
    if compact:
        rule["compact"] = True
    return rule


RULES: dict = {
    "version": "1.0.0",
    "threshold": 3,
    "typeOrder": ["passport", "drivers_licence", "pr_card", "payslip", "bank_statement", "employment_letter",
                  "credit_report", "notice_of_assessment", "t4", "previous_lease", "reference_letter", "unknown"],
    "rules": [
        # identity documents
        _r("passport:mrz_td3", ["passport"], 5, r"^p[a-z<][a-z<]{3}[a-z<]{39}$", on="line", compact=True),
        _r("passport:passport", ["passport"], 3, r"passport|passeport"),
        _r("drivers_licence:licence", ["drivers_licence"], 3, r"driver'?s?\s*licen[cs]e|permis de conduire"),
        _r("pr_card:permanent_resident", ["pr_card"], 3, r"permanent resident|résident permanent"),
        _r("id:date_of_birth", ID_TYPES, 1, r"\b(dob|date of birth|date de naissance|ddn)\b"),
        _r("id:class_sex_height_expiry", ID_TYPES, 1, r"\b(class|sex|height)\b.*\b(exp|expiry)\b"),
        # payslip
        _r("payslip:pay_stub", ["payslip"], 1, r"pay ?stub|talon de paie"),
        _r("payslip:earnings_statement", ["payslip"], 1, r"earnings statement|bulletin de paie"),
        _r("payslip:pay_statement", ["payslip"], 1, r"pay statement|relevé de paie"),
        _r("payslip:statement_of_earnings", ["payslip"], 1, r"statement of earnings"),
        _r("payslip:net_pay", ["payslip"], 1, r"net pay|salaire net|net à payer"),
        _r("payslip:gross_pay", ["payslip"], 1, r"gross pay|salaire brut"),
        _r("payslip:ytd", ["payslip"], 1, r"\bytd\b|cumul annuel"),
        _r("payslip:year_to_date", ["payslip"], 1, r"year[- ]to[- ]date|depuis le début de l'année"),
        _r("payslip:pay_period", ["payslip"], 1, r"pay period|période de paie"),
        _r("payslip:pay_date", ["payslip"], 1, r"pay date|date de paie"),
        _r("payslip:deductions", ["payslip"], 1, r"deductions|retenues"),
        # notice of assessment
        _r("notice_of_assessment:notice_of_assessment", ["notice_of_assessment"], 3,
           r"notice of assessment|avis de cotisation"),
        _r("notice_of_assessment:line_15000", ["notice_of_assessment"], 1, r"l(ine|igne) 15000"),
        _r("notice_of_assessment:total_income", ["notice_of_assessment"], 1, r"total income|revenu total"),
        _r("notice_of_assessment:cra", ["notice_of_assessment"], 1, r"canada revenue agency|agence du revenu"),
        # T4
        _r("t4:t4", ["t4"], 3, r"\bt4\b"),
        _r("t4:statement_of_remuneration", ["t4"], 3, r"statement of remuneration|état de la rémunération"),
        _r("t4:box_14", ["t4"], 1, r"box 14|case 14"),
        _r("t4:employment_income", ["t4"], 1, r"employment income|revenus? d'emploi"),
        # employment letter
        _r("employment_letter:to_whom", ["employment_letter"], 1, r"to whom it may concern|à qui de droit"),
        _r("employment_letter:employment_verification", ["employment_letter"], 1,
           r"employment (verification|letter|confirmation)|(attestation|confirmation) d'emploi"),
        _r("employment_letter:is_employed", ["employment_letter"], 1, r"is employed|à notre emploi|à l'emploi de"),
        _r("employment_letter:has_been_employed", ["employment_letter"], 1, r"has been employed"),
        _r("employment_letter:is_currently_employed", ["employment_letter"], 1, r"is currently employed"),
        _r("employment_letter:verify_employment", ["employment_letter"], 1, r"verify (his|her|their) employment"),
        _r("employment_letter:job_title", ["employment_letter"], 1, r"job title|titre du poste"),
        _r("employment_letter:full_or_part_time", ["employment_letter"], 1,
           r"full[- ]time|part[- ]time|temps plein|temps partiel"),
        _r("employment_letter:sincerely", ["employment_letter"], 1, r"sincerely|veuillez agréer|cordialement"),
        # credit report
        _r("credit_report:equifax", ["credit_report"], 2, r"equifax"),
        _r("credit_report:transunion", ["credit_report"], 2, r"transunion"),
        _r("credit_report:credit_report", ["credit_report"], 2, r"credit report|rapport de crédit|dossier de crédit"),
        _r("credit_report:beacon", ["credit_report"], 1, r"beacon"),
        _r("credit_report:credit_score", ["credit_report"], 1, r"credit score|cote de crédit|pointage de crédit"),
        _r("credit_report:trade_lines", ["credit_report"], 1, r"trade ?lines?"),
        _r("credit_report:inquiries", ["credit_report"], 1, r"inquiries|demandes de renseignements"),
        # bank statement
        _r("bank_statement:account_statement", ["bank_statement"], 1, r"account statement|relevé de compte"),
        _r("bank_statement:statement_period", ["bank_statement"], 1, r"statement period|période du relevé"),
        _r("bank_statement:opening_balance", ["bank_statement"], 1,
           r"opening balance|solde d'ouverture|solde précédent"),
        _r("bank_statement:closing_balance", ["bank_statement"], 1, r"closing balance|solde de clôture|nouveau solde"),
        _r("bank_statement:withdrawals", ["bank_statement"], 1, r"withdrawals|retraits"),
        _r("bank_statement:deposits", ["bank_statement"], 1, r"deposits|dépôts"),
        _r("bank_statement:transaction", ["bank_statement"], 1, r"transaction"),
        _r("bank_statement:e_transfer", ["bank_statement"], 1, r"e-?transfer|virement interac"),
        _r("bank_statement:payroll_deposit", ["bank_statement"], 1, r"payroll deposit"),
        _r("bank_statement:pre_authorized", ["bank_statement"], 1, r"pre-?authori[sz]ed|préautorisé"),
        _r("bank_statement:balance", ["bank_statement"], 1, r"\bbalance\b|\bsolde\b"),
        _r("bank_statement:nsf", ["bank_statement"], 1, r"\bnsf\b"),
        # previous lease
        _r("previous_lease:residential_tenancy_agreement", ["previous_lease"], 3, r"residential tenancy agreement"),
        _r("previous_lease:standard_form_of_lease", ["previous_lease"], 3, r"standard form of lease|bail type"),
        _r("previous_lease:lease", ["previous_lease"], 1, r"\blease\b|\bbail\b"),
        _r("previous_lease:landlord", ["previous_lease"], 1, r"landlord|locateur"),
        _r("previous_lease:tenant", ["previous_lease"], 1, r"tenant|locataire"),
        _r("previous_lease:rental_unit", ["previous_lease"], 1, r"rental unit|logement locatif"),
        _r("previous_lease:term_of_tenancy", ["previous_lease"], 1, r"term of (the )?tenancy"),
        # out of scope for v2 typing: public-record searches (no contract type) stay unknown
        _r("unknown:insolvency_search", ["unknown"], 3,
           r"office of the superintendent of bankruptcy|bankruptcy and insolvency records search|insolvency search"
           r"|estate number|osb search"),
        _r("unknown:police_check", ["unknown"], 3,
           r"police (record|information|clearance) check|criminal record check|vulnerable sector"
           r"|royal canadian mounted|\brcmp\b"),
        _r("unknown:court_search", ["unknown"], 3,
           r"ontario courts public portal|superior court of justice|small claims court|civil case search"
           r"|court file (no|number)|case search"),
    ],
}

_RULES_COMPILED = [(r, re.compile(r["pattern"], re.ASCII)) for r in RULES["rules"]]
_SPACES = re.compile("[ \t\f\v   -   　]+")
_QUOTES = re.compile("[‘’ʼ]")


def normalize(text: str) -> str:
    """Same steps as normalize() in js/pipeline/classify.js."""
    t = (text or "").replace("\r\n", "\n").replace("\r", "\n").lower()
    return _SPACES.sub(" ", _QUOTES.sub("'", t))


def score(text: str) -> tuple[dict[str, int], dict[str, list[str]]]:
    t = normalize(text)
    lines = [ln.strip(" ") for ln in t.split("\n")]
    lines = [ln for ln in lines if ln]
    scores: dict[str, int] = {}
    cues: dict[str, list[str]] = {}
    for rule, rx in _RULES_COMPILED:
        if rule["on"] == "line":
            hit = any(rx.search(ln.replace(" ", "") if rule.get("compact") else ln) for ln in lines)
        else:
            hit = rx.search(t) is not None
        if hit:
            for ty in rule["types"]:
                scores[ty] = scores.get(ty, 0) + rule["weight"]
                cues.setdefault(ty, []).append(rule["cue"])
    return scores, cues


def decide(text: str) -> tuple[str, float, list[str]]:
    """(type, typeConfidence, cues) for a text, before any user override."""
    scores, cues = score(text)
    order = RULES["typeOrder"]
    ranked = sorted(scores, key=lambda ty: (-scores[ty], order.index(ty)))
    best = scores[ranked[0]] if ranked else 0
    if best < RULES["threshold"]:
        return "unknown", 0.0, []
    winner = ranked[0]
    second = scores[ranked[1]] if len(ranked) > 1 else 0
    hundredths = 40 + 3 * min(best, 10) + (30 * (best - second)) // best
    return winner, hundredths / 100, cues[winner]


def run(doc: Document, text: str = "", *, override: str | None = None) -> Document:
    if override is not None:
        if override not in RULES["typeOrder"]:
            raise ValueError(f"unknown document type for override: {override!r}")
        return doc.model_copy(update={"type": override, "type_confidence": 1.0, "type_cues": ["user_override"],
                                      "type_overridden_by_user": True})
    if doc.type_overridden_by_user:
        return doc
    ty, conf, cues = decide(text)
    return doc.model_copy(update={"type": ty, "type_confidence": conf, "type_cues": list(cues)})


def pdf_text(content: bytes) -> str:
    """The text layer the classifier reads: pypdf extract_text() per page, joined by newlines (same as the
    fixtures' textlayer dumps the JS tests read)."""
    from pypdf import PdfReader
    return "\n".join(p.extract_text() or "" for p in PdfReader(io.BytesIO(content)).pages)

