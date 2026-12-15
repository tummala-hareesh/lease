"""B14: digital-PDF renderers for a T4 slip, a Notice of Assessment and a consumer credit report (one fictional
layout each, labelled synthetic on every page).

The text shapes follow what the legacy browser reader (js/extract.js xT4 / xNoa / xCredit) and the v2 extractors
(lease_pipeline/extractors/taxcredit.py) read: "Label: value" lines, and box / line numbers with the amount last.
The SIN box is printed masked, as an applicant would supply it; no extractor reads it.
"""
from __future__ import annotations

from datetime import datetime, time

from .financial import footer, long_date
from .pdfkit import Meta, Pdf, money
from .persona import Persona

BOLD = "Helvetica-Bold"


def _label_value(pdf: Pdf, y: float, label: str, value: str, name: str | None = None, v=None) -> None:
    w = pdf.text(54, y, label + " ", font=BOLD, size=10)
    pdf.text(54 + w, y, value, size=10, name=name, value=v)


def _row(pdf: Pdf, y: float, left: str, label: str, value: str, name: str | None = None, v=None) -> None:
    pdf.text(54, y, left, font=BOLD, size=10)
    pdf.text(130, y, label, size=10)
    pdf.text(558, y, value, size=10, align="right", name=name, value=v)


def _address(p: Persona) -> str:
    return f"{p.address.line1}, {p.address.city}, {p.address.province} {p.address.postal_code}"


def _masked_sin(p: Persona) -> str:
    return "XXX XXX " + str(sum(map(ord, p.id + p.identity.family_name)) % 900 + 100)


# ---------------------------------------------------------------- T4

def t4_meta(p: Persona) -> Meta:
    e = next(x for x in p.employers if x.legal_name == p.t4.employer)
    return Meta(creator=f"{e.trade_name} HR Portal", producer=f"{e.trade_name} HR Portal (PayDocs Engine 4.2)",
                created=datetime(p.t4.year + 1, 2, 20, 9, 0), issuer=e.legal_name, title=f"T4 {p.t4.year}")


def render_t4(p: Persona, doc_id: str, meta: Meta | None = None) -> Pdf:
    t = p.t4
    pdf = Pdf(doc_id, meta or t4_meta(p))
    pdf.box(0, 0, 612, 70, fill=(0.95, 0.93, 0.90))
    pdf.text(54, 24, "T4 Statement of Remuneration Paid", font=BOLD, size=16)
    pdf.text(54, 48, "Synthetic test slip, fictional layout", size=9)
    w = pdf.text(450, 26, "Year ", font=BOLD, size=12)
    pdf.text(450 + w, 26, str(t.year), font=BOLD, size=12, name="taxYear", value=t.year)
    y = 100
    _label_value(pdf, y, "Employer's name:", t.employer, "employer")
    _label_value(pdf, y + 18, "Employee's name:", p.identity.financial_name, "employee")
    _label_value(pdf, y + 36, "Social insurance number:", _masked_sin(p))
    y += 72
    pdf.rule(54, y - 8, 558)
    _row(pdf, y, "Box 14", "Employment income", money(t.employment_income), "employmentIncome", t.employment_income)
    _row(pdf, y + 20, "Box 16", "Employee's CPP contributions", money(t.cpp))
    _row(pdf, y + 40, "Box 18", "Employee's EI premiums", money(t.ei))
    _row(pdf, y + 60, "Box 22", "Income tax deducted", money(t.income_tax), "incomeTaxDeducted", t.income_tax)
    footer(pdf, "T4 slip")
    return pdf


# ---------------------------------------------------------------- Notice of Assessment

def noa_meta(p: Persona) -> Meta:
    return Meta(creator="Tax account portal (synthetic)", producer="Synthetic tax authority PDF service 2.1",
                created=datetime.combine(p.notice_of_assessment.assessment_date, time(4, 15)),
                issuer="Canada Revenue Agency (synthetic)", title=f"Notice of Assessment {p.notice_of_assessment.year}")


def render_noa(p: Persona, doc_id: str, meta: Meta | None = None) -> Pdf:
    n = p.notice_of_assessment
    pdf = Pdf(doc_id, meta or noa_meta(p))
    pdf.text(54, 30, "Notice of Assessment", font=BOLD, size=18)
    pdf.text(54, 54, "Synthetic tax authority, test document", size=9)
    y = 90
    _label_value(pdf, y, "Tax year:", str(n.year), "taxYear", n.year)
    _label_value(pdf, y + 18, "Date issued:", long_date(n.assessment_date), "assessmentDate",
                 n.assessment_date.isoformat())
    _label_value(pdf, y + 36, "Taxpayer:", p.identity.legal_name, "taxpayerName")
    _label_value(pdf, y + 54, "Address:", _address(p), "address")
    _label_value(pdf, y + 72, "Social insurance number:", _masked_sin(p))
    y += 110
    pdf.text(54, y, "Summary", font=BOLD, size=12)
    pdf.rule(54, y + 16, 558)
    y += 26
    _row(pdf, y, "Line 15000", "Total income", money(n.total_income), "totalIncome", n.total_income)
    _row(pdf, y + 20, "Line 23600", "Net income", money(n.net_income), "netIncome", n.net_income)
    _row(pdf, y + 40, "Line 26000", "Taxable income", money(n.taxable_income))
    _row(pdf, y + 60, "", "Balance from this assessment", money(n.balance))
    footer(pdf, "notice of assessment")
    return pdf


# ---------------------------------------------------------------- credit report

def credit_meta(p: Persona) -> Meta:
    c = p.credit_report
    return Meta(creator=f"{c.bureau} consumer portal (synthetic)", producer=f"{c.bureau} report service 5.0 (synthetic)",
                created=datetime.combine(c.report_date, time(19, 5)), issuer=f"{c.bureau} (synthetic)",
                title="Consumer credit report")


def render_credit(p: Persona, doc_id: str, meta: Meta | None = None) -> Pdf:
    c = p.credit_report
    pdf = Pdf(doc_id, meta or credit_meta(p))
    pdf.box(0, 0, 612, 70, fill=(0.90, 0.93, 0.97))
    pdf.text(54, 24, "Consumer Credit Report", font=BOLD, size=18)
    pdf.text(54, 48, "Synthetic test report, fictional layout", size=9)
    w = pdf.text(430, 28, "Bureau: ", font=BOLD, size=11)
    pdf.text(430 + w, 28, c.bureau, size=11, name="bureau")
    y = 100
    _label_value(pdf, y, "Consumer:", p.identity.legal_name, "fullName")
    _label_value(pdf, y + 18, "Date of birth:", p.identity.date_of_birth.isoformat(), "dateOfBirth",
                 p.identity.date_of_birth.isoformat())
    _label_value(pdf, y + 36, "Address:", _address(p), "address")
    _label_value(pdf, y + 54, "Report date:", c.report_date.isoformat(), "reportDate", c.report_date.isoformat())
    _label_value(pdf, y + 72, "Credit score:", str(c.score), "score", c.score)
    y += 110
    pdf.text(54, y, "Accounts summary", font=BOLD, size=12)
    pdf.rule(54, y + 16, 558)
    y += 26
    for label, value, name in (("Trade lines", c.trade_lines, None), ("Collections", c.collections, "collections"),
                               ("Late payments", c.late_payments, "latePayments"),
                               ("Inquiries (last 12 months)", c.inquiries, "inquiries"),
                               ("Public records", c.public_records, "publicRecords"),
                               ("Bankruptcies and consumer proposals", c.bankruptcies, "bankruptcies")):
        pdf.text(54, y, label, size=10)
        pdf.text(558, y, str(value), size=10, align="right", name=name, value=value)
        y += 20
    footer(pdf, "credit report")
    return pdf
