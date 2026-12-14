"""Digital-PDF renderers for payslips, bank statements and employment letters (two fictional templates each).

Text shapes follow what the browser extractors in js/extract.js read ("Gross Pay  current  ytd", "Net Pay",
"CPP", "EI", "Income tax", "Total Deductions", "Pay Period: a to b", "Pay Date:", one transaction per line with the
running balance last). Every page carries a footer saying it is a synthetic test document from a fictional issuer.
"""
from __future__ import annotations

import random
from datetime import date, datetime, time, timedelta

from .pdfkit import Meta, Pdf, money
from .persona import Employer, PayStub, Persona, Statement

FREQ = {"weekly": "Weekly", "biweekly": "Bi-weekly", "semimonthly": "Semi-monthly", "monthly": "Monthly"}
FOOTER = "Synthetic test document – fictional issuer. Not a real {kind}. Generated for LEASE test fixtures."


def footer(pdf: Pdf, kind: str) -> None:
    pdf.rule(54, 742, 558)
    pdf.text(54, 748, FOOTER.format(kind=kind), size=7)


def long_date(d: date) -> str:
    return f"{d.strftime('%B')} {d.day}, {d.year}"


# ---------------------------------------------------------------- payslips

def payslip_meta(e: Employer, s: PayStub, override: Meta | None = None) -> Meta:
    if override:
        return override
    created = datetime.combine(s.pay_date, time(6, 0))
    if e.payslip_template == "payslip-b":
        return Meta(creator="Maple Payroll Co. PayView", producer="Maple Payroll Co. Statement Service 9.3",
                    created=created, issuer=e.payroll_provider or "Maple Payroll Co.", title="Statement of earnings")
    return Meta(creator=f"{e.trade_name} HR Portal", producer=f"{e.trade_name} HR Portal (PayDocs Engine 4.2)",
                created=created, issuer=e.legal_name, title="Earnings statement")


def render_payslip(p: Persona, e: Employer, s: PayStub, doc_id: str, meta: Meta | None = None) -> Pdf:
    pdf = Pdf(doc_id, payslip_meta(e, s, meta))
    v = lambda k: s.printed.get(k, getattr(s, k))  # noqa: E731
    name = p.identity.financial_name
    emp_id = f"E-{random.Random(f'{p.id}:{e.legal_name}:empid').randrange(10000, 99999)}"
    b = e.payslip_template == "payslip-b"
    if b:
        pdf.box(54, 36, 504, 46, fill=(0.90, 0.95, 0.91))
        pdf.text(66, 44, "Maple Payroll Co.", font="Helvetica-Bold", size=15)
        pdf.text(66, 64, "Statement of Earnings and Deductions", size=10)
        pdf.text(546, 48, f"Prepared for {e.trade_name}", size=8, align="right")
        y = 100
        info = [("Company: ", e.legal_name, "employer"), ("Employee: ", name, "employee"),
                ("Employee number: ", emp_id, None),
                ("Period: ", f"{s.period_start.isoformat()} - {s.period_end.isoformat()}", None),
                ("Pay Date: ", s.pay_date.isoformat(), "payDate"), ("Frequency: ", FREQ[e.schedule], None)]
    else:
        pdf.text(54, 40, e.trade_name, font="Helvetica-Bold", size=17)
        pdf.text(54, 62, f"{e.legal_name} · {e.address.one_line()}", size=8)
        pdf.text(558, 44, "Earnings Statement", font="Helvetica-Bold", size=12, align="right")
        pdf.rule(54, 78, 558, 1.2, 0.2)
        y = 92
        info = [("Employer: ", e.legal_name, "employer"), ("Employee Name: ", name, "employee"),
                ("Employee ID: ", emp_id, None),
                ("Pay Period: ", f"{s.period_start.isoformat()} to {s.period_end.isoformat()}", None),
                ("Pay Date: ", s.pay_date.isoformat(), "payDate"), ("Pay frequency: ", FREQ[e.schedule], None)]
    for label, value, fname in info:
        w = pdf.text(54, y, label, font="Helvetica-Bold", size=9.5)
        pdf.text(54 + w, y, value, size=9.5, name=fname)
        y += 15
    pdf.field("payPeriodStart", s.period_start.isoformat())
    pdf.field("payPeriodEnd", s.period_end.isoformat())
    pdf.field("frequency", e.schedule)
    if s.rate is not None:
        pdf.text(54, y, f"Hourly rate: ${s.rate:.2f}", size=9.5, name="rate", value=s.rate)
        y += 15
    y += 10
    cols = (300, 360, 450, 548) if not b else (290, 350, 440, 548)
    font = "Helvetica" if not b else "Courier"

    def header(y: float, first: str, with_hours: bool) -> float:
        pdf.box(54, y - 3, 504, 16)
        pdf.text(60, y, first, font="Helvetica-Bold", size=9)
        if with_hours:
            pdf.text(cols[0], y, "Hours", font="Helvetica-Bold", size=9, align="right")
            pdf.text(cols[1], y, "Rate", font="Helvetica-Bold", size=9, align="right")
        pdf.text(cols[2], y, "Current", font="Helvetica-Bold", size=9, align="right")
        pdf.text(cols[3], y, "Year to date", font="Helvetica-Bold", size=9, align="right")
        return y + 20

    def row(y: float, label: str, cur: float, ytd: float | None, cur_name: str | None, ytd_name: str | None,
            bold: bool = False, hours: float | None = None, rate: float | None = None) -> float:
        f = (font + "-Bold") if bold and font == "Helvetica" else font
        if b and bold:
            f = "Courier-Bold"
        pdf.text(60, y, label, font="Helvetica-Bold" if bold else "Helvetica", size=9.5)
        if hours is not None:
            pdf.text(cols[0], y, f"{hours:.2f}", font=f, size=9.5, align="right", name="hours", value=hours)
        if rate is not None:
            pdf.text(cols[1], y, f"{rate:.2f}", font=f, size=9.5, align="right")
        pdf.text(cols[2], y, money(cur), font=f, size=9.5, align="right", name=cur_name, value=cur)
        if ytd is not None:
            pdf.text(cols[3], y, money(ytd), font=f, size=9.5, align="right", name=ytd_name, value=ytd)
        return y + 15

    y = header(y, "Earnings", True)
    reg_label = "Regular hours" if s.hours is not None else "Regular salary"
    y = row(y, reg_label, s.regular, None, "regular", None, hours=s.hours, rate=s.rate)
    if s.bonus:
        y = row(y, "Bonus", s.bonus, None, "bonus", None)
    y = row(y, "Gross Pay", v("gross"), v("ytd_gross"), "gross", "ytdGross", bold=True)
    y += 10
    y = header(y, "Deductions", False)
    y = row(y, "CPP contributions", v("cpp"), v("ytd_cpp"), "cpp", "ytdCpp")
    y = row(y, "EI premiums", v("ei"), v("ytd_ei"), "ei", "ytdEi")
    y = row(y, "Income tax", v("tax"), v("ytd_tax"), "tax", "ytdTax")
    ded = round(v("cpp") + v("ei") + v("tax"), 2)
    ytd_ded = round(v("ytd_cpp") + v("ytd_ei") + v("ytd_tax"), 2)
    y = row(y, "Total Deductions", ded, ytd_ded, "totalDeductions", None, bold=True)
    y += 10
    pdf.rule(54, y - 4, 558, 1, 0.3)
    y = row(y + 2, "Net Pay", v("net"), v("ytd_net"), "net", "ytdNet", bold=True)
    y += 12
    split = p.bank.split_amount if (p.bank.split_amount and e is p.employers[0]) else None
    dep = f"Direct deposit: {p.bank.institution_name}, account {p.bank.account_masked}"
    pdf.text(54, y, dep + (f" (split: {money(split)} to a second deposit)" if split else ""), size=8.5)
    footer(pdf, "payslip")
    return pdf


# ---------------------------------------------------------------- bank statements

def statement_meta(p: Persona, st: Statement, override: Meta | None = None) -> Meta:
    if override:
        return override
    created = datetime.combine(st.period_end + timedelta(days=2), time(3, 0))
    if p.bank.template == "bank-b":
        return Meta(creator="Fernhollow Online Banking", producer="Fernhollow Online Banking 3.4 (synthetic)",
                    created=created, issuer=p.bank.institution_name, title="Account statement")
    return Meta(creator="Testland eStatements", producer="Testland eStatements 7.1 (synthetic)", created=created,
                issuer=p.bank.institution_name, title="Chequing account statement")


def render_statement(p: Persona, st: Statement, meta: Meta | None = None) -> Pdf:
    pdf = Pdf(st.id, statement_meta(p, st, meta))
    bk = p.bank
    b = bk.template == "bank-b"
    fmt = (lambda d: d.strftime("%d %b %Y")) if b else (lambda d: d.isoformat())  # noqa: E731
    if b:
        pdf.color(0.15, 0.35, 0.25)
        pdf.text(54, 38, bk.institution_name, font="Helvetica-Bold", size=17, name="institution")
        pdf.black()
        pdf.text(54, 60, "Account statement", size=10)
    else:
        pdf.box(0, 0, 612, 70, fill=(0.88, 0.91, 0.97))
        pdf.text(54, 26, bk.institution_name, font="Helvetica-Bold", size=18, name="institution")
        pdf.text(558, 30, f"{bk.account_type} Account Statement", size=10, align="right")
    y = 88
    w = pdf.text(54, y, "Account holder: ", font="Helvetica-Bold", size=9.5)
    pdf.text(54 + w, y, p.identity.financial_name, size=9.5, name="accountHolder")
    pdf.text(54, y + 14, p.address.line1, size=9.5)
    pdf.text(54, y + 28, f"{p.address.city}, {p.address.province} {p.address.postal_code}", size=9.5)
    pdf.text(558, y, f"Institution: {bk.institution_number}", size=9.5, align="right")
    pdf.field("institutionNumber", bk.institution_number)
    pdf.text(558, y + 14, f"Transit: {bk.transit}", size=9.5, align="right")
    pdf.field("transit", bk.transit)
    pdf.text(558, y + 28, f"Account: {bk.account_masked}", size=9.5, align="right")
    pdf.field("accountMasked", bk.account_masked)
    y += 52
    pdf.text(54, y, f"Statement period: {fmt(st.period_start)} to {fmt(st.period_end)}", font="Helvetica-Bold",
             size=10)
    pdf.field("periodStart", st.period_start.isoformat())
    pdf.field("periodEnd", st.period_end.isoformat())
    y += 18
    pdf.text(54, y, "Opening balance", size=9.5)
    pdf.text(548, y, money(st.opening_balance), size=9.5, align="right", name="openingBalance",
             value=st.opening_balance)
    y += 20
    cols = ([("Date", 60, "left"), ("Description", 140, "left"), ("Amount", 440, "right"), ("Balance", 548, "right")]
            if not b else
            [("Date", 60, "left"), ("Transaction", 140, "left"), ("Withdrawals", 380, "right"),
             ("Deposits", 460, "right"), ("Balance", 548, "right")])
    pdf.box(54, y - 3, 504, 16)
    for label, x, al in cols:
        pdf.text(x, y, label, font="Helvetica-Bold", size=9, align=al)
    y += 20
    for t in st.transactions:
        if y > 715:
            footer(pdf, "bank statement")
            pdf.new_page()
            y = 60
        pdf.text(60, y, fmt(t.date), size=9)
        pdf.text(140, y, t.description, size=9)
        if b:
            pdf.text(460 if t.amount > 0 else 380, y, money(abs(t.amount)), size=9, align="right")
        else:
            pdf.text(440, y, money(t.amount), size=9, align="right")
        pdf.text(548, y, money(t.balance), size=9, align="right")
        if t.kind in ("payroll", "odsp"):
            pdf.field("deposit", t.amount, (300, y, 548, y + 9))
        y += 14
    y += 6
    pdf.rule(54, y - 4, 558, 1, 0.3)
    pdf.text(54, y, "Closing balance", font="Helvetica-Bold", size=9.5)
    pdf.text(548, y, money(st.closing_balance), font="Helvetica-Bold", size=9.5, align="right",
             name="closingBalance", value=st.closing_balance)
    footer(pdf, "bank statement")
    return pdf


# ---------------------------------------------------------------- employment letters

def letter_date(p: Persona) -> date:
    return p.as_of - timedelta(days=5)


def letter_meta(p: Persona, e: Employer, override: Meta | None = None) -> Meta:
    if override:
        return override
    created = datetime.combine(letter_date(p), time(10, 30))
    issuer = e.letter_employer or e.legal_name
    if e.letter_template == "letter-word":
        return Meta(creator="Microsoft Word", producer="Microsoft: Print To PDF", created=created,
                    issuer=issuer, title="Employment letter")
    if e.letter_template == "letter-b":
        return Meta(creator="QuillDesk HR 6 (synthetic)", producer="QuillDesk HR 6 PDF (synthetic)",
                    created=created, issuer=issuer, title="Employment confirmation")
    return Meta(creator="Docuflow Letters 2.1 (synthetic)", producer="Docuflow Letters 2.1 (synthetic)",
                created=created, issuer=issuer, title="Employment letter")


def pay_sentence(e: Employer) -> tuple[str, str, float]:
    if e.annual_salary is not None:
        salary = e.letter_salary or e.annual_salary
        return (f"The annual salary for this position is ${salary:,.2f} per year, for "
                f"{e.hours_per_week:g} hours per week.", "annualSalary", salary)
    return (f"The hourly rate for this position is ${e.hourly_rate:,.2f} per hour, for about "
            f"{e.hours_per_week:g} hours per week.", "hourlyRate", e.hourly_rate)


def render_letter(p: Persona, e: Employer, doc_id: str, meta: Meta | None = None) -> Pdf:
    pdf = Pdf(doc_id, letter_meta(p, e, meta))
    t = e.letter_template
    legal = e.letter_employer or e.legal_name
    serif = t == "letter-word"
    body = "Times-Roman" if serif else "Helvetica"
    bold = "Times-Bold" if serif else "Helvetica-Bold"
    size = 11.5 if serif else 10.5
    if t == "letter-a":
        pdf.box(0, 0, 612, 84, fill=(0.93, 0.95, 0.92))
        pdf.text(54, 26, e.trade_name, font="Helvetica-Bold", size=20)
        pdf.text(54, 54, f"{e.address.one_line()} · {e.phone}", size=8.5)
        y = 120
    elif t == "letter-b":
        pdf.text(558, 40, legal, font="Helvetica-Bold", size=11, align="right")
        pdf.text(558, 56, e.address.one_line(), size=8.5, align="right")
        pdf.text(558, 68, e.phone, size=8.5, align="right")
        pdf.rule(54, 86, 558, 1.4, 0.3)
        y = 116
    else:  # a letter typed in a word processor and printed to PDF: no letterhead
        pdf.text(72, 72, legal, font=bold, size=12)
        pdf.text(72, 88, e.address.one_line(), font=body, size=size)
        pdf.text(72, 104, e.phone, font=body, size=size)
        y = 140
    x = 72 if serif else 54
    d = letter_date(p)
    pdf.text(x, y, long_date(d), font=body, size=size, name="letterDate", value=d.isoformat())
    y += 34
    pdf.text(x, y, "To whom it may concern:", font=body, size=size)
    y += 26
    name = p.identity.financial_name
    lines = [f"This letter confirms that {name} is employed by", f"{legal} as a {e.job_title}",
             f"on a {e.employment_type} basis since {long_date(e.start_date)}."]
    pay, pay_name, pay_value = pay_sentence(e)
    for s in lines:
        pdf.text(x, y, s, font=body, size=size)
        y += size * 1.5
    pdf.field("employee", name)
    pdf.field("employer", legal)
    pdf.field("jobTitle", e.job_title)
    pdf.field("employmentType", e.employment_type)
    pdf.field("startDate", e.start_date.isoformat())
    y += 6
    pdf.text(x, y, pay, font=body, size=size, name=pay_name, value=pay_value)
    y += size * 1.5 + 6
    contact = e.hr_contact.split(",")[0]
    pdf.text(x, y, f"Please contact {contact} at {e.phone} if you need to verify this information.", font=body,
             size=size)
    y += 40
    pdf.text(x, y, "Sincerely,", font=body, size=size)
    y += 40
    hr_name, _, hr_title = e.hr_contact.partition(", ")
    pdf.text(x, y, hr_name, font=bold, size=size)
    pdf.text(x, y + size * 1.4, hr_title, font=body, size=size)
    if t == "letter-a":
        pdf.text(x, y + size * 2.8, legal, font=body, size=size)
    footer(pdf, "employment letter")
    return pdf
