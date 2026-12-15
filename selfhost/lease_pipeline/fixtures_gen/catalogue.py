"""ADR-004 signals catalogue v1, as the fixture generator needs it: ids, nominal points, titles, questions.

Expected signals for a persona list one result per applicable rule: `passed` on clean personas, `abstained` where
the rule cannot assess (e.g. X-PAY-02 when a payroll provider pays, D-DL-02 without the licence back). Variants flip
their expected rules to `fired` with the rule's nominal points. (New rules start in observe mode with 0 points at
runtime, ADR-004; fixtures record the nominal points the rule will carry once it leaves observe mode.)
"""
from __future__ import annotations

from dataclasses import dataclass

from ..contract import Evidence, Signal

RULE_VERSION = "1"


@dataclass(frozen=True)
class Rule:
    id: str
    points: int
    precision: str
    title: str
    question: str


CATALOGUE: tuple[Rule, ...] = (
    Rule("D-MRZ-01", 5, "H", "Passport: machine-readable zone check digits",
         "Can you show us the original passport, or a clearer photo of the photo page?"),
    Rule("D-MRZ-02", 4, "H", "Passport: machine-readable zone matches the printed page",
         "Can you show us the original passport so we can compare the printed details?"),
    Rule("D-DL-01", 4, "H", "Ontario licence number matches surname initial and birth date (year, day)",
         "Can you show us the original driver's licence?"),
    Rule("D-DL-02", 5, "H", "Ontario licence barcode matches the front",
         "Can you show us the back of the driver's licence?"),
    Rule("D-PAY-01", 3, "H", "Payslip arithmetic (gross, deductions, net, year to date)",
         "Can you ask your employer or payroll office for an original copy of this payslip?"),
    Rule("D-PAY-02", 1, "M", "Payslip CPP and EI match the rates for the pay year",
         "Can you ask your payroll office how CPP and EI were calculated on this payslip?"),
    Rule("D-BANK-01", 4, "H", "Bank statement running balance adds up",
         "Can you download the statement again directly from your bank's website?"),
    Rule("D-BANK-02", 2, "M", "Bank institution and transit numbers are valid",
         "Can you confirm the bank and branch this account is held at?"),
    Rule("D-PDF-01", 5, "M", "PDF was edited after it was created",
         "Can you send the file exactly as you downloaded it from the issuer?"),
    Rule("D-PDF-02", 3, "H", "Document content is dated after the PDF was created",
         "Can you send the file exactly as you downloaded it from the issuer?"),
    Rule("X-ID-01", 4, "M", "Names differ between ID documents",
         "Can you explain the difference in the name on your ID documents?"),
    Rule("X-ID-02", 5, "H", "Date of birth differs between ID documents",
         "Can you show us the original ID documents?"),
    Rule("X-ID-04", 3, "M", "Name on ID differs from the name on financial documents",
         "Can you explain the difference between the name on your ID and on these documents?"),
    Rule("X-PAY-01", 3, "M", "Payslip net pay not found in bank deposits",
         "Can you show us the bank account your pay is deposited to?"),
    Rule("X-PAY-02", 2, "M", "Deposit payer differs from the employer",
         "Who pays your salary into this account?"),
    Rule("X-YTD-01", 4, "H", "Year-to-date gross does not progress between payslips",
         "Can you ask your payroll office for the payslips in between?"),
    Rule("X-YTD-04", 2, "H", "Year-to-date CPP or EI over the annual maximum or not progressing",
         "Can you ask your payroll office about the CPP and EI amounts?"),
    Rule("X-INC-01", 2, "M", "Salary in the employment letter differs from the payslips by more than 20%",
         "Can you explain the difference between your letter and your payslips?"),
    Rule("X-EMP-01", 3, "M", "Employer name differs between documents",
         "Can you explain the different employer names on your documents?"),
    Rule("X-META-01", 3, "M", "Documents from different issuers made with the same editing tool within 24 hours",
         "Can you send the files exactly as you downloaded them from each issuer?"),
    Rule("X-META-02", 3, "H", "Documents from different issuers share identical font subsets",
         "Can you send the files exactly as you downloaded them from each issuer?"),
    Rule("X-DATE-03", 5, "H", "Overlapping bank statements show different balances",
         "Can you download both statements again directly from your bank's website?"),
)
RULES = {r.id: r for r in CATALOGUE}
RULE_IDS: tuple[str, ...] = tuple(r.id for r in CATALOGUE)


def applicable(doc_types: list[str], *, issuers: int, statements: int, payslip_employers: list[int],
               id_count: int, dl_back: bool = False) -> dict[str, str]:
    """Rule id -> "passed" | "abstained" for a clean document set."""
    has = set(doc_types)
    out: dict[str, str] = {}
    if "passport" in has:
        out["D-MRZ-01"] = out["D-MRZ-02"] = "passed"
    if "drivers_licence" in has:
        out["D-DL-01"] = "passed"
        out["D-DL-02"] = "passed" if dl_back else "abstained"  # B6d: the back's barcode vs the front
    if "payslip" in has:
        out["D-PAY-01"] = out["D-PAY-02"] = "passed"
    if "bank_statement" in has:
        out["D-BANK-01"] = out["D-BANK-02"] = "passed"
    out["D-PDF-01"] = out["D-PDF-02"] = "passed"
    if id_count >= 2:
        out["X-ID-01"] = out["X-ID-02"] = "passed"
    else:
        out["X-ID-01"] = out["X-ID-02"] = "abstained"
    if has & {"passport", "drivers_licence"} and has & {"payslip", "bank_statement", "employment_letter"}:
        out["X-ID-04"] = "passed"
    if {"payslip", "bank_statement"} <= has:
        out["X-PAY-01"] = out["X-PAY-02"] = "passed"
    if any(n >= 2 for n in payslip_employers):
        out["X-YTD-01"] = out["X-YTD-04"] = "passed"
    if {"payslip", "employment_letter"} <= has:
        out["X-INC-01"] = "passed"
    if len(has & {"payslip", "employment_letter", "bank_statement"}) >= 2 and payslip_employers:
        out["X-EMP-01"] = "passed"
    if issuers >= 2:
        out["X-META-01"] = out["X-META-02"] = "passed"
    out["X-DATE-03"] = "passed" if statements >= 2 else "abstained"
    return out


def signal(rule_id: str, status: str, evidence: list[Evidence] | None = None) -> Signal:
    r = RULES[rule_id]
    return Signal(rule_id=r.id, rule_version=RULE_VERSION, status=status,
                  points=r.points if status == "fired" else 0, title=r.title, evidence=evidence or [],
                  question=r.question, assessability="unassessable" if status == "abstained" else "assessable")


def signals(statuses: dict[str, str], evidence: dict[str, list[Evidence]] | None = None) -> list[Signal]:
    evidence = evidence or {}
    return [signal(rid, statuses[rid], evidence.get(rid)) for rid in RULE_IDS if rid in statuses]
