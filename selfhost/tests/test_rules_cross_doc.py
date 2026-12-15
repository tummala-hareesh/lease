"""Stage 6 cross-document rules (ADR-004), unit level: synthetic Documents + Fields, stage 4 Comparisons from the real
resolver (B7), one Signal per rule out.

Every rule: fires on the broken case, passes on the clean one and on the legitimate-but-tricky ones (two jobs, split
deposit, payroll provider, bonus, nickname), abstains with 0 points and a reason when the inputs are unreadable or
insufficient, and returns None when the applicant sent none of the document types it compares. The fixture-level
done-when (fires on its tamper variant only) is test_cross_doc_signals_fixtures.py; JS = Python is
test_cross_doc_signals_parity.py.
"""
from __future__ import annotations

import re

import pytest

from lease_pipeline.contract import Comparison, Document, Field, Signal
from lease_pipeline.rules.cross_common import days, iso, shift_business_days, weekday
from lease_pipeline.stages import cross_doc_signals as stage
from lease_pipeline.stages import resolve

META = {"creator": "Issuer portal", "producer": "Issuer engine 1.0", "creationDate": "2026-03-13T06:00:00-04:00",
        "modDate": "2026-03-13T06:00:00-04:00", "revisions": 1, "signed": False}


def doc(type_: str, id_: str, source: str = "pdf_text", meta: dict | None = None) -> Document:
    return Document(id=id_, type=type_, type_confidence=1.0, source=source, sha256="0" * 64, pages=1,
                    pdf_meta=None if source == "image" else dict(META, **(meta or {})))


def fs(id_: str, **values) -> list[Field]:
    return [Field(doc_id=id_, name=k.replace("__", "."), value=v, page=1, bbox=(10, 10, 50, 20),
                  extractor="pdf_text@test", confidence=1.0) for k, v in values.items() if v is not None]


NAME = "Émilie Josée Bélanger"
EMP = "Bellwood Analytics Inc."


def passport(id_="pp", **kw):
    v = dict(surname="Bélanger", givenNames="Émilie Josée", dateOfBirth="1991-06-23")
    v.update(kw)
    return doc("passport", id_), fs(id_, **v)


def licence(id_="dl", **kw):
    v = dict(name=NAME, dateOfBirth="1991-06-23", address="57 Juniper Hollow Crescent, Ottawa, ON K1V 0Z9")
    v.update(kw)
    return doc("drivers_licence", id_), fs(id_, **v)


SLIP_A = dict(employer=EMP, employee=NAME, payDate="2026-03-13", payPeriodStart="2026-02-22",
              payPeriodEnd="2026-03-07", frequency="biweekly", regular=2400.0, gross=2400.0, ytdGross=14400.0,
              cpp=134.79, ytdCpp=808.74, ei=39.12, ytdEi=234.72, tax=366.96, totalDeductions=540.87, net=1859.13)
SLIP_B = dict(SLIP_A, payDate="2026-03-27", payPeriodStart="2026-03-08", payPeriodEnd="2026-03-21",
              ytdGross=16800.0, ytdCpp=943.53, ytdEi=273.84)


def payslip(id_, base=SLIP_A, meta=None, **kw):
    v = dict(base)
    v.update(kw)
    return doc("payslip", id_, meta=meta), fs(id_, **v)


def statement(id_, start, end, rows, opening=1000.0, meta=None, holder=NAME, **kw):
    v = dict(institution="Testland Savings Bank", accountHolder=holder, accountLast4="4821", periodStart=start,
             periodEnd=end, openingBalance=opening)
    bal = round(opening * 100)
    for i, row in enumerate(rows):
        date, desc, amount = row[:3]
        bal += round(amount * 100)
        v[f"transactions[{i}]__date"] = date
        v[f"transactions[{i}]__description"] = desc
        v[f"transactions[{i}]__amount"] = amount
        v[f"transactions[{i}]__balance"] = row[3] if len(row) > 3 else bal / 100
    v["closingBalance"] = bal / 100
    v.update(kw)
    return doc("bank_statement", id_, meta=meta), fs(id_, **v)


MARCH = [("2026-03-01", "E-TRANSFER SENT RENT", -1650.0), ("2026-03-04", "POS PURCHASE BLUE HERON CAFE", -15.41),
         ("2026-03-13", "PAYROLL DEP BELLWOOD ANALYTICS INC", 1859.13),
         ("2026-03-27", "PAYROLL DEP BELLWOOD ANALYTICS INC", 1859.13), ("2026-03-31", "MONTHLY ACCOUNT FEE", -4.95)]


def letter(id_="lt", meta=None, **kw):
    v = dict(letterDate="2026-04-10", employee=NAME, employer=EMP, annualSalary=62400.0, hoursPerWeek=37.5)
    v.update(kw)
    return doc("employment_letter", id_, meta=meta), fs(id_, **v)


def case(*parts):
    docs = [d for d, _ in parts]
    fields = [f for _, fl in parts for f in fl]
    return docs, fields, resolve.run(docs, fields)


def rule(rid: str):
    return next(r for r in stage.DEFAULT_RULES if r.rule_id == rid)


def ev(rid: str, *parts) -> Signal | None:
    return rule(rid).evaluate(*case(*parts))


def assert_abstained(s: Signal):
    assert s is not None and s.status == "abstained" and s.points == 0 and s.assessability == "unassessable"
    assert s.evidence and s.evidence[0].text, "an abstention carries its reason"


def assert_fired(s: Signal, points: int):
    assert s is not None and s.status == "fired" and s.points == points and s.evidence, s
    assert s.question.endswith("?") and s.title and s.rule_version


def assert_passed(s: Signal):
    assert s is not None and s.status == "passed" and s.points == 0, s
    assert s.evidence and s.evidence[0].text


CLEAN = [passport(), licence(), payslip("ps1"), payslip("ps2", SLIP_B),
         statement("bs", "2026-03-01", "2026-03-31", MARCH), letter()]


# ---------------------------------------------------------------- calendar helpers (identical in JS)

def test_days_iso_weekday_business_days():
    assert days("1970-01-01") == 0 and iso(days("2026-03-13")) == "2026-03-13"
    assert days("2026-02-30") is None and days("13/03/2026") is None and days(None) is None
    assert weekday(days("2026-03-13")) == 4  # Friday
    assert iso(shift_business_days(days("2026-03-13"), 3)) == "2026-03-18"   # over the weekend
    assert iso(shift_business_days(days("2026-03-13"), -3)) == "2026-03-10"
    assert iso(shift_business_days(days("2026-03-16"), -3)) == "2026-03-11"


# ---------------------------------------------------------------- X-ID-02

def test_xid02_passes_on_same_date_and_fires_on_a_different_one():
    assert_passed(ev("X-ID-02", passport(), licence()))
    s = ev("X-ID-02", passport(), licence(dateOfBirth="1991-06-24"))
    assert_fired(s, 5)
    assert [e.text for e in s.evidence] == ["Date of birth on the passport: 1991-06-23",
                                           "Date of birth on the driver's licence: 1991-06-24"]
    assert s.evidence[0].bbox is not None


def test_xid01_xid02_count_only_the_ids_that_were_read():
    unread = (doc("drivers_licence", "dl-photo", source="image"), [])
    assert ev("X-ID-02", passport(), licence(), unread).evidence[0].text == "The date of birth agrees on 2 ID documents."
    assert ev("X-ID-01", passport(), licence(), unread).evidence[0].text == "The name agrees on 2 ID documents."


def test_xid02_day_month_swap_is_one_point_and_different_people_are_xid01():
    s = ev("X-ID-02", passport(dateOfBirth="1991-03-04"), licence(dateOfBirth="1991-04-03"))
    assert_fired(s, 1)
    assert "swapped" in s.evidence[-1].text
    # names in conflict: two people's IDs; the date difference is not counted here
    other = ev("X-ID-02", passport(), licence(name="Chantal Marie Tremblay", dateOfBirth="1980-01-01"))
    assert_abstained(other)


def test_xid02_abstains_and_does_not_apply():
    assert_abstained(ev("X-ID-02", passport()))
    assert_abstained(ev("X-ID-02", passport(), licence(dateOfBirth="23/06/1991")))
    assert ev("X-ID-02", payslip("ps1")) is None


# ---------------------------------------------------------------- X-ID-01

def test_xid01():
    assert_passed(ev("X-ID-01", passport(), licence()))
    assert_passed(ev("X-ID-01", passport(), licence(name="Emilie Belanger")))       # middle name on one side
    assert_passed(ev("X-ID-01", passport(), licence(name="Émilie Josée Tremblay")))  # partial: possible name change
    s = ev("X-ID-01", passport(), licence(name="Chantal Marie Tremblay"))
    assert_fired(s, 4)
    assert s.evidence[1].text == "Name on the driver's licence: Chantal Marie Tremblay"
    assert_abstained(ev("X-ID-01", passport()))
    assert_abstained(ev("X-ID-01", passport(), (doc("drivers_licence", "dl", source="image"), [])))
    assert ev("X-ID-01", payslip("ps1")) is None


# ---------------------------------------------------------------- X-ID-04

def test_xid04():
    assert_passed(ev("X-ID-04", passport(), licence(), payslip("ps1"), statement("bs", "2026-03-01", "2026-03-31",
                                                                                MARCH)))
    nick = ev("X-ID-04", passport(givenNames="Robert James", surname="MacPherson"),
              statement("bs", "2026-03-01", "2026-03-31", MARCH, holder="Bob MacPherson"))
    assert_passed(nick)
    s = ev("X-ID-04", passport(), statement("bs", "2026-03-01", "2026-03-31", MARCH, holder="Gerald Thornbury"))
    assert_fired(s, 3)
    assert "matches none of the ID documents" in s.evidence[0].text
    assert s.evidence[-1].text == "Name on the passport: Émilie Josée Bélanger"
    partial = ev("X-ID-04", passport(), statement("bs", "2026-03-01", "2026-03-31", MARCH, holder="Émilie Tremblay"))
    assert_fired(partial, 1)
    # the licence is in another name (X-ID-01's finding) but the passport matches: not counted here
    assert_passed(ev("X-ID-04", passport(), licence(name="Chantal Marie Tremblay"), payslip("ps1")))
    # joint account: the applicant is one of the holders
    assert_passed(ev("X-ID-04", passport(), statement("bs", "2026-03-01", "2026-03-31", MARCH,
                                                      holder="Émilie Bélanger and Daniel Okoro")))
    assert ev("X-ID-04", passport()) is None and ev("X-ID-04", payslip("ps1")) is None


# ---------------------------------------------------------------- X-YTD-01

def test_xytd01_progression():
    assert_passed(ev("X-YTD-01", payslip("ps1"), payslip("ps2", SLIP_B)))
    s = ev("X-YTD-01", payslip("ps1"), payslip("ps2", SLIP_B, ytdGross=19200.0))
    assert_fired(s, 4)
    assert s.evidence[0].doc_id == "ps2"
    assert s.evidence[0].text == ("Year-to-date gross on the payslip of 2026-03-27: $19,200.00. The payslip of "
                                  "2026-03-13 shows $14,400.00; plus this period's gross $2,400.00 that makes "
                                  "$16,800.00.")
    # documents in any order: pay dates order them
    assert_passed(ev("X-YTD-01", payslip("ps2", SLIP_B), payslip("ps1")))


def test_xytd01_gap_two_jobs_and_years():
    # a payslip in between was not sent: YTD must grow by at least this gross
    later = dict(SLIP_B, payDate="2026-04-10", payPeriodStart="2026-03-22", payPeriodEnd="2026-04-04",
                 ytdGross=19200.0)
    assert_passed(ev("X-YTD-01", payslip("ps1"), payslip("ps3", later)))
    s = ev("X-YTD-01", payslip("ps1"), payslip("ps3", later, ytdGross=15000.0))
    assert_fired(s, 4)
    assert "at least" in s.evidence[0].text
    # two jobs: never compared with each other
    other = dict(SLIP_B, employer="Copperkettle Bakery Co-operative Inc.", ytdGross=5000.0)
    assert_abstained(ev("X-YTD-01", payslip("ps1"), payslip("ps9", other)))
    # a new calendar year resets YTD
    jan = dict(SLIP_A, payDate="2027-01-08", payPeriodStart="2026-12-20", payPeriodEnd="2027-01-02",
               ytdGross=2400.0)
    assert_abstained(ev("X-YTD-01", payslip("ps0", dict(SLIP_A, payDate="2026-12-25")), payslip("ps1", jan)))
    # without period dates, pay dates one period apart count as consecutive
    a = dict(SLIP_A, payPeriodStart=None, payPeriodEnd=None)
    b = dict(SLIP_B, payPeriodStart=None, payPeriodEnd=None, ytdGross=16900.0)
    assert_fired(ev("X-YTD-01", payslip("ps1", a), payslip("ps2", b)), 4)


def test_xytd01_abstains_and_none():
    assert_abstained(ev("X-YTD-01", payslip("ps1")))
    assert_abstained(ev("X-YTD-01", payslip("ps1", ytdGross="1,4OO.00"), payslip("ps2", SLIP_B)))
    assert ev("X-YTD-01", passport()) is None


# ---------------------------------------------------------------- X-YTD-04

def test_xytd04():
    assert_passed(ev("X-YTD-04", payslip("ps1"), payslip("ps2", SLIP_B)))
    stall = ev("X-YTD-04", payslip("ps1"), payslip("ps2", SLIP_B, ytdCpp=808.74))
    assert_fired(stall, 2)
    assert stall.evidence[0].text.startswith("Year-to-date CPP on the payslip of 2026-03-27: $808.74.")
    over = ev("X-YTD-04", payslip("ps1", ytdEi=1200.0))
    assert_fired(over, 2)
    assert "more than the 2026 annual maximum of $1,123.07" in over.evidence[0].text
    # CPP over the maximum while YTD gross is above the YMPE: may include CPP2, not assessed
    assert_passed(ev("X-YTD-04", payslip("ps1", ytdGross=80000.0, ytdCpp=4500.0)))
    # two employers each deduct up to their own maximum: combined over, each under
    a = dict(SLIP_A, payDate="2026-11-13", ytdGross=60000.0, ytdCpp=3300.0, ytdEi=978.0)
    b = dict(SLIP_A, employer="Copperkettle Bakery Co-operative Inc.", payDate="2026-11-13", ytdGross=20000.0,
             ytdCpp=1000.0, ytdEi=326.0)
    assert_passed(ev("X-YTD-04", payslip("ps1", a), payslip("ps9", b)))
    assert_abstained(ev("X-YTD-04", payslip("ps1", payDate="2031-01-09")))
    assert ev("X-YTD-04", passport()) is None


# ---------------------------------------------------------------- X-DATE-03

FEB = [("2026-02-01", "E-TRANSFER SENT RENT", -1650.0), ("2026-02-13", "PAYROLL DEP BELLWOOD ANALYTICS INC", 1859.13),
       ("2026-02-20", "POS PURCHASE LANTERN BOOKS", -42.0), ("2026-02-27", "PAYROLL DEP BELLWOOD ANALYTICS INC",
                                                              1859.13)]


def test_xdate03():
    feb = statement("feb", "2026-02-01", "2026-02-28", FEB, opening=3000.0)
    mar = statement("mar", "2026-03-01", "2026-03-31", MARCH, opening=5026.26)
    assert_passed(ev("X-DATE-03", feb, mar))
    assert "No two bank statements cover the same days" in ev("X-DATE-03", feb, mar).evidence[0].text
    mid = FEB[1:] + MARCH[:3]
    same = statement("mid", "2026-02-10", "2026-03-14", mid, opening=1350.0)
    assert_passed(ev("X-DATE-03", feb, same))
    pumped = statement("mid", "2026-02-10", "2026-03-14", mid, opening=2850.0)
    s = ev("X-DATE-03", feb, pumped, mar)
    assert_fired(s, 5)
    assert [e.doc_id for e in s.evidence] == ["feb", "mid", "mid", "mar"]
    assert s.evidence[0].text == ("2026-02-13: the bank statement of 2026-02-01 to 2026-02-28 shows a balance of "
                                  "$3,209.13 at the end of the day")
    assert s.evidence[1].text == ("2026-02-13: the bank statement of 2026-02-10 to 2026-03-14 shows $4,709.13 after "
                                  "the same transactions")


def test_xdate03_pending_rows_other_accounts_and_abstain():
    feb = statement("feb", "2026-02-01", "2026-02-28", FEB, opening=3000.0)
    # the other version lists a transaction this one does not: balances are no longer comparable
    pending = statement("x", "2026-02-10", "2026-02-28", [("2026-02-11", "POS PURCHASE PENDING", -10.0)] + FEB[1:],
                        opening=1360.0)
    assert_abstained(ev("X-DATE-03", feb, pending))
    savings = statement("sav", "2026-02-01", "2026-02-28", [("2026-02-13", "TRANSFER IN", 100.0)], opening=9000.0,
                        accountLast4="9999")
    assert_passed(ev("X-DATE-03", feb, savings))  # another account: not compared
    assert_abstained(ev("X-DATE-03", feb))
    assert_abstained(ev("X-DATE-03", feb, (doc("bank_statement", "photo", source="image"), [])))
    assert ev("X-DATE-03", passport()) is None


# ---------------------------------------------------------------- X-PAY-01

def bs_march(rows=MARCH, **kw):
    return statement("bs", "2026-03-01", "2026-03-31", rows, **kw)


def test_xpay01_found_missing_split_and_window():
    assert_passed(ev("X-PAY-01", payslip("ps1"), payslip("ps2", SLIP_B), bs_march()))
    s = ev("X-PAY-01", payslip("ps1"), payslip("ps2", SLIP_B, net=2009.13), bs_march())
    assert_fired(s, 3)
    assert s.evidence[0].text == ("Net pay $2,009.13 on the payslip of 2026-03-27: no credit of that amount (within "
                                  "$1.00, or two same-day credits adding up to it) on the bank statements from "
                                  "2026-03-24 to 2026-04-01.")
    assert s.evidence[1].doc_id == "bs"
    removed = [r for r in MARCH if r[0] != "2026-03-27"]
    assert_fired(ev("X-PAY-01", payslip("ps1"), payslip("ps2", SLIP_B), bs_march(removed)), 3)
    split = MARCH[:3] + [("2026-03-27", "PAYROLL DEP BELLWOOD ANALYTICS INC", 1459.13),
                         ("2026-03-27", "PAYROLL DEP BELLWOOD ANALYTICS INC", 400.0)] + MARCH[4:]
    assert_passed(ev("X-PAY-01", payslip("ps1"), payslip("ps2", SLIP_B), bs_march(split)))
    # posted 3 business days later (over a weekend) is found; 4 is not
    late = [r for r in MARCH if r[0] != "2026-03-13"] + [("2026-03-18", "PAYROLL DEP BELLWOOD", 1859.13)]
    assert_passed(ev("X-PAY-01", payslip("ps1"), bs_march(sorted(late))))
    later = [r for r in MARCH if r[0] != "2026-03-13"] + [("2026-03-19", "PAYROLL DEP BELLWOOD", 1859.13)]
    assert_fired(ev("X-PAY-01", payslip("ps1"), bs_march(sorted(later))), 3)
    # $1.00 tolerance
    assert_passed(ev("X-PAY-01", payslip("ps1", net=1860.0), bs_march()))
    # one credit pays one payslip only
    same_day = dict(SLIP_B, payDate="2026-03-13")
    assert_fired(ev("X-PAY-01", payslip("ps1"), payslip("ps2", same_day), bs_march()), 3)


def test_xpay01_abstains_and_none():
    feb_only = statement("bs", "2026-02-01", "2026-02-28", FEB)
    assert_abstained(ev("X-PAY-01", payslip("ps1"), feb_only))  # pay date outside the statement period
    assert_abstained(ev("X-PAY-01", payslip("ps1", net=None), bs_march()))
    assert_abstained(ev("X-PAY-01", payslip("ps1"), (doc("bank_statement", "bs", source="image"), [])))
    unread = bs_march(**{"transactions[1]__amount": None})  # one row not read: the statement is not used
    assert_abstained(ev("X-PAY-01", payslip("ps1"), unread))
    assert ev("X-PAY-01", payslip("ps1")) is None and ev("X-PAY-01", bs_march()) is None


# ---------------------------------------------------------------- X-PAY-02

def test_xpay02():
    assert_passed(ev("X-PAY-02", payslip("ps1"), bs_march()))
    other = [(d, desc.replace("BELLWOOD ANALYTICS INC", "QUILLFEATHER HOLDINGS LTD"), a) for d, desc, a in MARCH]
    s = ev("X-PAY-02", payslip("ps1"), bs_march(other))
    assert_fired(s, 2)
    assert s.evidence[0].text == "Employer on the payslip of 2026-03-13: Bellwood Analytics Inc."
    assert "PAYROLL DEP QUILLFEATHER HOLDINGS LTD" in s.evidence[1].text
    provider = [(d, desc.replace("BELLWOOD ANALYTICS INC", "MAPLE PAYROLL CO"), a) for d, desc, a in MARCH]
    assert_abstained(ev("X-PAY-02", payslip("ps1"), bs_march(provider)))
    # an earlier job's deposits on an older statement: the employer is named on the current one
    old = statement("old", "2026-02-01", "2026-02-28", [("2026-02-13", "PAYROLL DEP OLDCO STAFFING", 900.0)])
    assert_passed(ev("X-PAY-02", payslip("ps1"), old, bs_march()))
    assert ev("X-PAY-02", payslip("ps1")) is None


# ---------------------------------------------------------------- X-INC-01

def test_xinc01():
    assert_passed(ev("X-INC-01", letter(), payslip("ps1"), payslip("ps2", SLIP_B)))
    s = ev("X-INC-01", letter(annualSalary=81120.0), payslip("ps1"), payslip("ps2", SLIP_B))
    assert_fired(s, 2)
    assert s.evidence[0].text == "Employment letter: $81,120.00 a year"
    assert s.evidence[1].text == "Payslip of 2026-03-13: bi-weekly regular pay $2,400.00, about $62,400.00 a year"
    # a bonus on the latest payslip: regular pay is annualised, not gross
    assert_passed(ev("X-INC-01", letter(), payslip("ps2", SLIP_B, bonus=1500.0, gross=3900.0)))
    # one payslip with overtime close enough is enough to pass
    assert_passed(ev("X-INC-01", letter(annualSalary=72000.0), payslip("ps1"),
                     payslip("ps2", SLIP_B, regular=2800.0, gross=2800.0)))
    # 20% of the payslip figure: 74,880 is exactly 20% above 62,400 (passes), one dollar more fires
    assert_passed(ev("X-INC-01", letter(annualSalary=74880.0), payslip("ps1")))
    assert_fired(ev("X-INC-01", letter(annualSalary=74881.0), payslip("ps1")), 2)


def test_xinc01_hourly_other_employer_abstain():
    hourly = letter(annualSalary=None, hourlyRate=24.5, employer="Brambleton Logistics Ltd.")
    stub = dict(SLIP_A, employer="Brambleton Logistics Ltd.", frequency="weekly", rate=24.5, hours=32.0,
                regular=784.0, gross=784.0)
    assert_passed(ev("X-INC-01", hourly, payslip("ps1", stub)))   # 32 h this week, same rate: no finding
    assert_fired(ev("X-INC-01", hourly, payslip("ps1", stub, rate=19.5)), 2)
    assert_abstained(ev("X-INC-01", letter(employer="Ashgrove Distribution Ltd."), payslip("ps1")))
    assert_abstained(ev("X-INC-01", letter(annualSalary=None), payslip("ps1")))
    assert ev("X-INC-01", letter()) is None


# ---------------------------------------------------------------- X-EMP-01

def test_xemp01():
    assert_passed(ev("X-EMP-01", letter(), payslip("ps1"), payslip("ps2", SLIP_B)))
    s = ev("X-EMP-01", letter(employer="Ashgrove Distribution Ltd."), payslip("ps1"), payslip("ps2", SLIP_B))
    assert_fired(s, 3)
    assert [e.doc_id for e in s.evidence] == ["lt", "ps1", "ps2"]
    assert s.evidence[0].text == "Employer on the employment letter: Ashgrove Distribution Ltd."
    # two jobs, the letter from one of them: no conflict
    two = dict(SLIP_B, employer="Copperkettle Bakery Co-operative Inc.")
    assert_passed(ev("X-EMP-01", letter(), payslip("ps1"), payslip("ps9", two)))
    assert_passed(ev("X-EMP-01", letter(employer="Bellwood Analytics"), payslip("ps1")))  # operating name
    assert_abstained(ev("X-EMP-01", payslip("ps1")))
    assert_abstained(ev("X-EMP-01", payslip("ps1", employer=None), letter(employer=None)))
    assert ev("X-EMP-01", passport()) is None


# ---------------------------------------------------------------- X-META-01

EDITOR = {"creator": "PageSmith Editor 3.1", "producer": "PageSmith Editor 3.1 (synthetic)",
          "creationDate": "2026-04-14T21:00:00-04:00", "modDate": "2026-04-14T21:00:00-04:00"}


def test_xmeta01():
    assert_passed(ev("X-META-01", payslip("ps1"), bs_march()))
    s = ev("X-META-01", payslip("ps1", meta=EDITOR),
           bs_march(meta=dict(EDITOR, creationDate="2026-04-14T21:42:00-04:00",
                              modDate="2026-04-14T21:42:00-04:00")))
    assert_fired(s, 3)
    assert s.evidence[0].text == ("The payslip of 2026-03-13 was made with PageSmith Editor 3.1 (synthetic), created "
                                  "2026-04-14T21:00:00-04:00")
    # more than 24 hours apart
    apart = dict(EDITOR, creationDate="2026-04-16T21:00:01-04:00", modDate="2026-04-16T21:00:01-04:00")
    assert_passed(ev("X-META-01", payslip("ps1", meta=EDITOR), bs_march(meta=apart)))
    # the same issuer (payslip and letter from one employer): not across issuers
    assert_abstained(ev("X-META-01", payslip("ps1", meta=EDITOR), letter(meta=EDITOR)))
    # browser print to PDF is not an editing tool
    chrome = {"creator": "Mozilla/5.0 Chrome/131.0", "producer": "Skia/PDF m131",
              "creationDate": "2026-04-14T21:00:00-04:00", "modDate": "2026-04-14T21:00:00-04:00"}
    assert_passed(ev("X-META-01", payslip("ps1", meta=chrome), bs_march(meta=chrome)))
    # a word processor shared with a letter does not count; with a bank statement it does
    word = {"creator": "Microsoft Word", "producer": "Microsoft: Print To PDF",
            "creationDate": "2026-04-14T21:00:00-04:00", "modDate": "2026-04-14T21:00:00-04:00"}
    other_emp = letter(meta=word, employer="Ashgrove Distribution Ltd.")
    assert_passed(ev("X-META-01", payslip("ps1", meta=word), other_emp))
    assert_fired(ev("X-META-01", payslip("ps1", meta=word), bs_march(meta=word)), 3)
    assert_abstained(ev("X-META-01", payslip("ps1"), (doc("bank_statement", "bs", source="image"), [])))
    assert ev("X-META-01", passport()) is None


# ---------------------------------------------------------------- X-META-02

def test_xmeta02():
    vera = "AAAAAA+BitstreamVeraSans-Roman AAAAAB+BitstreamVeraSans-Bold"
    s = ev("X-META-02", payslip("ps1", meta={"fontSubsets": vera}), bs_march(meta={"producer": "Bank engine 7",
                                                                                   "fontSubsets": vera}))
    assert_fired(s, 3)
    assert s.evidence[0].text == ("The payslip of 2026-03-13 and the bank statement of 2026-03-01 to 2026-03-31 embed "
                                  "the same font subsets (AAAAAA+BitstreamVeraSans-Roman, "
                                  "AAAAAB+BitstreamVeraSans-Bold), while their files name different software "
                                  "(Issuer engine 1.0; Bank engine 7)")
    assert [e.doc_id for e in s.evidence] == ["ps1", "bs"]
    other = bs_march(meta={"producer": "Bank engine 7", "fontSubsets": "QWERTY+ArialMT"})
    assert_passed(ev("X-META-02", payslip("ps1", meta={"fontSubsets": vera}), other))
    # the same software numbers its subsets the same way: left to X-META-01
    assert_abstained(ev("X-META-02", payslip("ps1", meta={"fontSubsets": vera}), bs_march(meta={"fontSubsets": vera})))
    assert_abstained(ev("X-META-02", payslip("ps1"), bs_march()))  # no embedded subsets (standard fonts)
    assert ev("X-META-02", passport()) is None


# ---------------------------------------------------------------- info only: X-META-03, X-EMP-02

def test_xmeta03_info():
    chrome = {"creator": "Mozilla/5.0 Chrome/131.0", "producer": "Skia/PDF m131"}
    s = ev("X-META-03", payslip("ps1", meta=chrome), (doc("bank_statement", "bs", source="image"), []))
    assert s.status == "fired" and s.points == 0 and "1 photo, 1 printout" in s.evidence[0].text
    assert_passed(ev("X-META-03", payslip("ps1", meta=chrome), bs_march()))
    assert ev("X-META-03", passport()) is None


def test_xemp02_info():
    s = ev("X-EMP-02", letter(contactEmail="hr.bellwood@gmail.com", contactDomain="gmail.com"))
    assert s.status == "fired" and s.points == 0 and "hr.bellwood@gmail.com" in s.evidence[0].text
    assert_passed(ev("X-EMP-02", letter(contactEmail="hr@bellwood.example", contactDomain="bellwood.example")))
    assert_passed(ev("X-EMP-02", letter()))
    assert_abstained(ev("X-EMP-02", (doc("employment_letter", "lt", source="image"), [])))
    assert ev("X-EMP-02", payslip("ps1")) is None


# ---------------------------------------------------------------- stage

def test_stage_runs_catalogue_in_precision_order_and_observes():
    ids = [r.rule_id for r in stage.DEFAULT_RULES]
    assert ids == ["X-ID-02", "X-YTD-01", "X-DATE-03", "X-YTD-04", "X-META-02", "X-ID-01", "X-ID-04", "X-PAY-01",
                   "X-PAY-02", "X-INC-01", "X-EMP-01", "X-META-01", "X-META-03", "X-EMP-02"]
    assert stage.SCORING == {"X-YTD-01", "X-YTD-04", "X-META-02", "X-DATE-03"}  # B13, 2026-12-15
    assert stage.OBSERVE == set(ids) - stage.SCORING, "ADR-004: rules start in observe mode; B13 decides who leaves"
    assert stage.INFO == {"X-META-03", "X-EMP-02"}
    assert {r.rule_id for r in stage.DEFAULT_RULES if r.precision == "H"} == {
        "X-ID-02", "X-YTD-01", "X-DATE-03", "X-YTD-04", "X-META-02"}
    assert stage.STAGE_VERSION == "0.2.0"
    docs, fields, comps = case(passport(), licence(dateOfBirth="1991-06-24"))
    out = stage.run(docs, fields, comps)
    s = next(s for s in out if s.rule_id == "X-ID-02")
    assert s.status == "fired" and s.points == 0  # observe mode: stored, counts nothing
    live = stage.run(docs, fields, comps, observe=frozenset())
    assert next(s for s in live if s.rule_id == "X-ID-02").points == 5
    docs, fields, comps = case(letter(contactEmail="a@gmail.com", contactDomain="gmail.com"), payslip("ps1"))
    assert next(s for s in stage.run(docs, fields, comps, observe=frozenset()) if s.rule_id == "X-EMP-02").points == 0


def test_stage_on_a_clean_application_stores_every_applicable_rule_and_fires_nothing():
    out = stage.run(*case(*CLEAN))
    assert {s.rule_id for s in out} == {r.rule_id for r in stage.DEFAULT_RULES}
    assert [s.rule_id for s in out if s.status == "fired"] == []
    for s in out:
        Signal.model_validate(s.model_dump(mode="json", by_alias=True))
        if s.status == "abstained":
            assert s.evidence and s.evidence[0].text


def test_stage_is_pure_and_uses_stage4_comparisons():
    docs, fields, comps = case(*CLEAN)
    before = [f.model_dump() for f in fields]
    assert stage.run(docs, fields, comps) == stage.run(docs, fields, comps)
    assert [f.model_dump() for f in fields] == before
    # the agreement levels come from stage 4: a Comparison says conflict, the rule follows it
    forced = [c if c.field != "name" or {c.doc_a, c.doc_b} != {"pp", "dl"} else
              Comparison(field="name", doc_a="pp", doc_b="dl", level="conflict") for c in comps]
    assert next(s for s in stage.run(docs, fields, forced) if s.rule_id == "X-ID-01").status == "fired"


BANNED = re.compile(r"fraud|fake|forg|suspic|reject|declin|approv|\bfail|threshold|rent-to-income|eligib", re.I)


def test_user_facing_text_is_neutral():
    """ADR-005: titles, questions, evidence and reasons never use fraud / reject / fail wording."""
    texts = []
    for r in stage.DEFAULT_RULES:
        texts += [r.title, r.question]
    broken = [passport(), licence(name="Chantal Tremblay", dateOfBirth="1991-06-24"),
              payslip("ps1", meta=EDITOR), payslip("ps2", SLIP_B, ytdGross=1.0, ytdCpp=1.0, net=1.0),
              bs_march(meta=dict(EDITOR, fontSubsets="AAAAAA+X"), holder="Gerald Thornbury"),
              letter(annualSalary=99999.0, employer="Ashgrove Ltd", contactDomain="gmail.com")]
    for parts in (broken, CLEAN, [passport()], [payslip("ps1", net=None), bs_march()]):
        for s in stage.run(*case(*parts)):
            texts += [s.title, s.question] + [e.text for e in s.evidence]
    assert texts and not [t for t in texts if BANNED.search(t)]


def test_never_income_thresholds_or_income_source():
    """ADR-004 "Never": no rent-to-income, no income threshold, no penalty for ODSP / OW / EI / self-employment."""
    odsp = [("2026-03-31", "GOVT DEP ONT ODSP", 1408.0), ("2026-03-01", "E-TRANSFER SENT RENT", -985.0)]
    out = stage.run(*case(passport(), licence(), statement("bs", "2026-03-01", "2026-03-31", sorted(odsp))))
    assert not [s for s in out if s.status == "fired"]
    assert not [s for s in out if re.search(r"\bincome\b|\brent\b", s.title, re.I)]
