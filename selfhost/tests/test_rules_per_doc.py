"""Stage 5 per-document rules (ADR-004), unit level: synthetic Documents + Fields in, one Signal out.

Every rule: fires on the broken case, passes on the clean one, abstains with 0 points and a reason when the fields
it needs are unreadable, and returns None for document types it does not apply to. The fixture-level done-when
(fires on its tamper variant only) is test_per_doc_signals_fixtures.py; JS = Python is test_per_doc_signals_parity.py.
"""
from __future__ import annotations

import re

import pytest

from lease_pipeline.contract import Document, Field, Signal
from lease_pipeline.rules.bank import InstitutionTransitRule, RunningBalanceRule, name_matches
from lease_pipeline.rules.common import money
from lease_pipeline.rules.licence import OntarioLicenceNumberRule
from lease_pipeline.rules.mrz import MrzCheckDigitRule, MrzPrintedPageRule, mrz_form, td3_failed_digits
from lease_pipeline.rules.payslip import RATES, PayslipArithmeticRule, PayslipRatesRule
from lease_pipeline.rules.pdf import ContentAfterCreationRule, EditedAfterCreationRule, epoch
from lease_pipeline.stages import per_doc_signals

META = {"creator": "Issuer portal", "producer": "Issuer engine 1.0", "creationDate": "2026-03-13T06:00:00-04:00",
        "modDate": "2026-03-13T06:00:00-04:00", "revisions": 1, "signed": False}


def doc(type_: str, id_: str = "d1", source: str = "pdf_text", meta: dict | None = META) -> Document:
    return Document(id=id_, type=type_, type_confidence=1.0, source=source, sha256="0" * 64, pages=1,
                    pdf_meta=meta if source != "image" else None)


def fs(id_: str = "d1", **values) -> list[Field]:
    return [Field(doc_id=id_, name=k.replace("__", "."), value=v, page=1, bbox=(10, 10, 50, 20),
                  extractor="pdf_text@test", confidence=1.0) for k, v in values.items()]


OCR_ABSTAIN = [Field(doc_id="d1", name="text", value=None, extractor="abstain/needs_ocr@0.1.0", confidence=0.0)]


def assert_abstained(s: Signal):
    assert s.status == "abstained" and s.points == 0 and s.assessability == "unassessable"
    assert s.evidence and s.evidence[0].text, "an abstention carries its reason"


def assert_signal_shape(s: Signal):
    assert s.question.endswith("?") and s.title and s.rule_version


# ---------------------------------------------------------------- D-MRZ-01 / D-MRZ-02

ICAO = ["P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<", "L898902C36UTO7408122F1204159ZE184226B<<<<<10"]
MRZ_PRINTED = dict(documentNumber="L898902C3", surname="Eriksson", givenNames="Anna María", dateOfBirth="1974-08-12",
                   expiryDate="2012-04-15", sex="F", nationality="UTO")
MRZ_FIELDS = dict(mrz="\n".join(ICAO), mrzDocumentNumber="L898902C3", mrzSurname="ERIKSSON",
                  mrzGivenNames="ANNA MARIA", mrzDateOfBirth="1974-08-12", mrzExpiryDate="2012-04-15", mrzSex="F",
                  mrzNationality="UTO")


def test_mrz01_personal_number_digit_is_checked():
    bad = ICAO[1][:42] + "7" + ICAO[1][43]
    assert td3_failed_digits(ICAO) == []
    assert td3_failed_digits([ICAO[0], bad]) == ["personal number", "composite"]


def test_mrz01_evidence_names_the_digits_and_abstains_on_photo():
    bad = [ICAO[0], ICAO[1][:19] + "3" + ICAO[1][20:]]
    s = MrzCheckDigitRule().evaluate(doc("passport"), fs(mrz="\n".join(bad)))
    assert s.status == "fired" and "date of birth" in s.evidence[0].text
    photo = [Field(doc_id="d1", name="mrz", value=None, extractor="abstain/needs_ocr@0.1.0", confidence=0.0)]
    a = MrzCheckDigitRule().evaluate(doc("passport", source="image"), photo)
    assert_abstained(a)
    assert "OCR" in a.evidence[0].text


def test_mrz02_passes_with_accents_and_mrz_forms():
    s = MrzPrintedPageRule().evaluate(doc("passport"), fs(**MRZ_PRINTED, **MRZ_FIELDS))
    assert s.status == "passed" and s.points == 0
    assert_signal_shape(s)


@pytest.mark.parametrize("printed,mrz", [("Müller", "MUELLER"), ("Müller", "MULLER"), ("O'Brien", "OBRIEN"),
                                         ("Smith-Jones", "SMITH JONES"), ("Bélanger", "BELANGER")])
def test_mrz02_name_forms(printed, mrz):
    p = dict(MRZ_PRINTED, surname=printed)
    m = dict(MRZ_FIELDS, mrzSurname=mrz)
    assert MrzPrintedPageRule().evaluate(doc("passport"), fs(**p, **m)).status == "passed"


def test_mrz02_non_latin_printed_name_is_not_compared():
    assert mrz_form("张伟") is None
    p = dict(MRZ_PRINTED, surname="张")
    assert MrzPrintedPageRule().evaluate(doc("passport"), fs(**p, **MRZ_FIELDS)).status == "passed"


@pytest.mark.parametrize("name,value", [("documentNumber", "L898902C4"), ("dateOfBirth", "1974-08-13"),
                                        ("expiryDate", "2013-04-15"), ("sex", "M"), ("surname", "Eriksen")])
def test_mrz02_fires_on_each_printed_difference(name, value):
    s = MrzPrintedPageRule().evaluate(doc("passport"), fs(**dict(MRZ_PRINTED, **{name: value}), **MRZ_FIELDS))
    assert s.status == "fired" and s.points == 4 and len(s.evidence) == 2
    assert value in s.evidence[0].text and s.evidence[0].bbox is not None


def test_mrz02_century_is_not_compared_and_x_sex():
    p = dict(MRZ_PRINTED, sex="X")
    m = dict(MRZ_FIELDS, mrzSex="X", mrzDateOfBirth="2074-08-12")
    assert MrzPrintedPageRule().evaluate(doc("passport"), fs(**p, **m)).status == "passed"


def test_mrz02_abstains_without_mrz_or_printed_page():
    assert_abstained(MrzPrintedPageRule().evaluate(doc("passport"), fs(**MRZ_PRINTED)))
    assert_abstained(MrzPrintedPageRule().evaluate(doc("passport"), fs(**MRZ_FIELDS)))
    assert MrzPrintedPageRule().evaluate(doc("payslip"), []) is None


# ---------------------------------------------------------------- D-DL-01

DL = dict(licenceNumber="B7571-17839-10523", surname="Bélanger", dateOfBirth="1991-06-23")


def test_dl01_passes_on_initial_yy_dd_ignoring_month():
    s = OntarioLicenceNumberRule().evaluate(doc("drivers_licence"), fs(**DL))
    assert s.status == "passed"
    # month digits (positions 12-13) are never read: any filler passes
    s = OntarioLicenceNumberRule().evaluate(doc("drivers_licence"), fs(**dict(DL, licenceNumber="B7571-17839-15523")))
    assert s.status == "passed"


@pytest.mark.parametrize("number,what", [("C7571-17839-10523", "surname initial"),
                                         ("B7571-17838-10523", "birth year"),
                                         ("B7571-17839-10524", "day of birth")])
def test_dl01_fires_on_each_part(number, what):
    s = OntarioLicenceNumberRule().evaluate(doc("drivers_licence"), fs(**dict(DL, licenceNumber=number)))
    assert s.status == "fired" and s.points == 4 and any(what in e.text for e in s.evidence)


def test_dl01_abstains():
    assert_abstained(OntarioLicenceNumberRule().evaluate(doc("drivers_licence", source="image"), OCR_ABSTAIN))
    assert_abstained(OntarioLicenceNumberRule().evaluate(doc("drivers_licence"), fs(licenceNumber="X12")))
    assert_abstained(OntarioLicenceNumberRule().evaluate(doc("drivers_licence"),
                                                         fs(licenceNumber=DL["licenceNumber"])))
    assert OntarioLicenceNumberRule().evaluate(doc("passport"), []) is None


# ---------------------------------------------------------------- D-PAY-01

PAY = dict(employer="Bellwood Analytics Inc.", payDate="2026-03-13", frequency="biweekly", regular=2400.0,
           gross=2400.0, ytdGross=14400.0, cpp=134.79, ytdCpp=808.74, ei=39.12, ytdEi=234.72, tax=366.96,
           ytdTax=2201.76, totalDeductions=540.87, net=1859.13, ytdNet=11154.78)


def test_pay01_passes_on_clean_stub_and_bonus():
    assert PayslipArithmeticRule().evaluate(doc("payslip"), fs(**PAY)).status == "passed"
    bonus = dict(PAY, bonus=1500.0, gross=3900.0, net=3359.13, ytdGross=15900.0, ytdNet=12654.78)
    assert PayslipArithmeticRule().evaluate(doc("payslip"), fs(**bonus)).status == "passed"


def test_pay01_unread_extra_lines_do_not_fire():
    # overtime not read: gross larger than regular; pension not read: total deductions larger than CPP+EI+tax
    s = PayslipArithmeticRule().evaluate(doc("payslip"), fs(**dict(PAY, gross=2600.0, totalDeductions=740.87,
                                                                   ytdGross=14600.0)))
    assert s.status == "passed"


def test_pay01_net_change_is_one_line_three_points():
    s = PayslipArithmeticRule().evaluate(doc("payslip"), fs(**dict(PAY, net=2009.13)))
    assert s.status == "fired" and s.points == 3
    assert "$1,859.13" in s.evidence[0].text and "$2,009.13" in s.evidence[0].text


def test_pay01_two_lines_cap_at_six():
    s = PayslipArithmeticRule().evaluate(doc("payslip"), fs(**dict(PAY, net=2009.13, ytdGross=100.0, regular=2600.0)))
    assert s.status == "fired" and s.points == 6


def test_pay01_hourly_rate_times_hours():
    hourly = dict(PAY, regular=413.6, gross=413.6, rate=17.6, hours=23.5, totalDeductions=40.0, net=373.6,
                  cpp=None, ei=None, tax=None, ytdCpp=None, ytdEi=None, ytdTax=None, ytdNet=None)
    assert PayslipArithmeticRule().evaluate(doc("payslip"), fs(**hourly)).status == "passed"
    s = PayslipArithmeticRule().evaluate(doc("payslip"), fs(**dict(hourly, hours=30.0)))
    assert s.status == "fired" and "x 30 hours" in s.evidence[0].text


def test_pay01_abstains_without_gross_or_net():
    assert_abstained(PayslipArithmeticRule().evaluate(doc("payslip", source="image"), OCR_ABSTAIN))
    assert_abstained(PayslipArithmeticRule().evaluate(doc("payslip"), fs(**dict(PAY, net="1,8S9.13"))))


# ---------------------------------------------------------------- D-PAY-02

def test_rates_table_has_2027_and_matches_the_generator():
    from lease_pipeline.fixtures_gen.payroll import RATES as GEN
    assert set(RATES) >= {2024, 2025, 2026, 2027}
    for y, r in GEN.items():
        assert (RATES[y].cpp, RATES[y].ympe, RATES[y].exemption, RATES[y].ei, RATES[y].mie) == \
               (r.cpp, r.ympe, r.exemption, r.ei, r.mie)
    r = RATES[2027]
    assert (r.cpp, r.ympe, r.exemption, r.ei, r.mie) == (.0575, 76700, 3500, .0164, 70800)
    assert round((r.ympe - r.exemption) * r.cpp, 2) == 4209.00 and round(r.mie * r.ei, 2) == 1161.12


def test_pay02_passes_2026_and_2027():
    assert PayslipRatesRule().evaluate(doc("payslip"), fs(**PAY)).status == "passed"
    # 2027: CPP 5.75% of (2400 - 3500/26) = 130.26; EI 1.64% = 39.36
    p27 = dict(PAY, payDate="2027-01-08", cpp=130.26, ei=39.36, ytdGross=2400.0, ytdCpp=130.26, ytdEi=39.36)
    assert PayslipRatesRule().evaluate(doc("payslip"), fs(**p27)).status == "passed"


def test_pay02_fires_one_point_per_part():
    s = PayslipRatesRule().evaluate(doc("payslip"), fs(**dict(PAY, cpp=94.35, ytdCpp=768.30)))
    assert s.status == "fired" and s.points == 1 and "CPP $94.35" in s.evidence[0].text
    s = PayslipRatesRule().evaluate(doc("payslip"), fs(**dict(PAY, cpp=94.35, ytdCpp=768.30, ei=20.0, ytdEi=215.6)))
    assert s.points == 2


def test_pay02_partial_at_annual_maximum_passes():
    # last CPP deduction of the year at this employer: only what is left under the 2026 maximum (4,230.45)
    last = dict(PAY, payDate="2026-11-20", gross=6000.0, ytdGross=73000.0, cpp=30.45, ytdCpp=4230.45,
                ei=97.8, ytdEi=1123.07)
    assert PayslipRatesRule().evaluate(doc("payslip"), fs(**last)).status == "passed"


def test_pay02_abstains():
    assert_abstained(PayslipRatesRule().evaluate(doc("payslip"), fs(**dict(PAY, payDate="2031-01-09"))))
    assert_abstained(PayslipRatesRule().evaluate(doc("payslip"), fs(**dict(PAY, cpp=None, ei=None))))
    assert_abstained(PayslipRatesRule().evaluate(doc("payslip", source="image"), OCR_ABSTAIN))
    above = dict(PAY, ytdGross=80000.0, cpp=96.0, ei=0.0, ytdEi=1123.07)  # above YMPE: CPP2 possible
    s = PayslipRatesRule().evaluate(doc("payslip"), fs(**above))
    assert s.status == "passed"  # EI assessed (0 past MIE), CPP not


# ---------------------------------------------------------------- D-BANK-01 / D-BANK-02

def statement(rows, opening=1000.0, closing=None):
    vals = {"institution": "Testland Savings Bank", "institutionNumber": "951", "transit": "10482",
            "openingBalance": opening}
    bal = opening
    for i, (amount, printed) in enumerate(rows):
        bal = round(bal + amount, 2)
        vals[f"transactions[{i}]__date"] = f"2026-01-{i + 2:02d}"
        vals[f"transactions[{i}]__amount"] = amount
        vals[f"transactions[{i}]__balance"] = bal if printed is None else printed
    vals["closingBalance"] = bal if closing is None else closing
    return fs(**vals)


def test_bank01_passes_and_fires_with_the_row():
    assert RunningBalanceRule().evaluate(doc("bank_statement"), statement([(-50.0, None), (200.0, None)])).status \
        == "passed"
    s = RunningBalanceRule().evaluate(doc("bank_statement"), statement([(-50.0, 960.0), (200.0, 1160.0)], closing=1160.0))
    assert s.status == "fired" and s.points == 4 and len(s.evidence) == 1
    assert "2026-01-02" in s.evidence[0].text and "$950.00" in s.evidence[0].text


def test_bank01_closing_balance_mismatch():
    s = RunningBalanceRule().evaluate(doc("bank_statement"), statement([(-50.0, None)], closing=1950.0))
    assert s.status == "fired" and "Closing balance" in s.evidence[0].text


def test_bank01_abstains():
    assert_abstained(RunningBalanceRule().evaluate(doc("bank_statement", source="image"), OCR_ABSTAIN))
    assert_abstained(RunningBalanceRule().evaluate(doc("bank_statement"), fs(openingBalance=10.0)))


def test_bank02():
    r = InstitutionTransitRule()
    assert r.evaluate(doc("bank_statement"), statement([])).status == "passed"
    assert r.evaluate(doc("bank_statement"), fs(institution="TD Canada Trust", institutionNumber="004",
                                                transit="12345")).status == "passed"
    s = r.evaluate(doc("bank_statement"), fs(institution="Testland Savings Bank", institutionNumber="003",
                                             transit="10482"))
    assert s.status == "fired" and s.points == 2 and "Royal Bank of Canada" in s.evidence[0].text
    assert r.evaluate(doc("bank_statement"), fs(institution="x", institutionNumber="0031", transit="10482")).status \
        == "fired"
    assert r.evaluate(doc("bank_statement"), fs(institution="x", institutionNumber="003", transit="1048")).status \
        == "fired"
    for f in (fs(institution="Some Credit Union", institutionNumber="828", transit="10482"),
              fs(institution="Unknown Bank", institutionNumber="123", transit="10482"), OCR_ABSTAIN):
        assert_abstained(r.evaluate(doc("bank_statement"), f))


def test_bank02_name_match_is_by_whole_words():
    assert name_matches("TD Canada Trust", ("TD",)) and not name_matches("Acme Holdings Ltd", ("TD",))


# ---------------------------------------------------------------- D-PDF-01 / D-PDF-02

def test_pdf01():
    r = EditedAfterCreationRule()
    assert r.evaluate(doc("employment_letter"), []).status == "passed"
    s = r.evaluate(doc("employment_letter", meta=dict(META, revisions=2, modDate="2026-04-11T22:14:00-04:00")), [])
    assert s.status == "fired" and s.points == 5
    s = r.evaluate(doc("employment_letter", meta=dict(META, modDate="2026-03-15T06:00:01-04:00")), [])
    assert s.status == "fired" and s.points == 2
    assert r.evaluate(doc("employment_letter", meta=dict(META, modDate="2026-03-14T05:00:00-04:00")), []).status \
        == "passed"
    signed = dict(META, revisions=2, signed=True, modDate="2026-04-11T10:45:00-04:00")
    assert r.evaluate(doc("employment_letter", meta=signed), []).status == "passed"
    assert_abstained(r.evaluate(doc("passport", source="image"), []))


def test_pdf_epoch_offsets():
    assert epoch("2026-03-13T06:00:00-04:00") == epoch("2026-03-13T10:00:00Z".replace("Z", "+00:00"))
    assert epoch("2026-03-13T10:00:00") == epoch("2026-03-13T10:00:00+00:00")
    assert epoch("not a date") is None


def test_pdf02():
    r = ContentAfterCreationRule()
    created_mid = dict(META, creationDate="2026-03-20T03:00:00-04:00", modDate="2026-03-20T03:00:00-04:00")
    s = r.evaluate(doc("bank_statement", meta=created_mid), fs(periodEnd="2026-03-31"))
    assert s.status == "fired" and s.points == 3 and "2026-03-31" in s.evidence[0].text
    ok = dict(META, creationDate="2026-04-02T03:00:00-04:00")
    assert r.evaluate(doc("bank_statement", meta=ok), fs(periodEnd="2026-03-31")).status == "passed"
    # payslips: pay advices are published ahead of payday (7 days of slack)
    assert r.evaluate(doc("payslip", meta=dict(META, creationDate="2026-03-10T06:00:00-04:00")),
                      fs(payDate="2026-03-13")).status == "passed"
    assert r.evaluate(doc("payslip", meta=dict(META, creationDate="2026-03-01T06:00:00-04:00")),
                      fs(payDate="2026-03-13")).status == "fired"
    assert_abstained(r.evaluate(doc("bank_statement"), fs(periodEnd="31/03")))
    assert_abstained(r.evaluate(doc("bank_statement", source="image"), []))
    assert r.evaluate(doc("credit_report"), []) is None


# ---------------------------------------------------------------- stage

def test_stage_runs_catalogue_in_precision_order_and_observes():
    ids = [r.rule_id for r in per_doc_signals.DEFAULT_RULES]
    assert ids == ["D-MRZ-01", "D-MRZ-02", "D-DL-01", "D-PAY-01", "D-BANK-01", "D-PDF-02", "D-PAY-02", "D-BANK-02",
                   "D-PDF-01", "D-DL-02"]
    assert len({(r.rule_id, r.rule_version) for r in per_doc_signals.DEFAULT_RULES}) == len(ids)
    assert per_doc_signals.SCORING == {"D-PAY-01", "D-BANK-01", "D-PDF-02"}  # B13, 2026-12-15
    assert per_doc_signals.OBSERVE == set(ids) - per_doc_signals.SCORING, "ADR-004: start observed; B13 decides"
    assert per_doc_signals.STAGE_VERSION == "0.3.0"  # B6d: D-DL-02 joined; B13: SCORING
    out = per_doc_signals.run([doc("payslip")], fs(**dict(PAY, net=2009.13)), observe=frozenset({"D-PAY-01"}))
    pay = next(s for s in out if s.rule_id == "D-PAY-01")
    assert pay.status == "fired" and pay.points == 0  # observe mode: stored, counts nothing
    live = per_doc_signals.run([doc("payslip")], fs(**dict(PAY, net=2009.13)))
    assert next(s for s in live if s.rule_id == "D-PAY-01").points == 3
    # passed and abstained are stored too
    assert {s.status for s in out} >= {"fired", "passed"}


BANNED = re.compile(r"fraud|fake|forg|suspic|reject|declin|approv|\bfail|threshold|rent-to-income|eligib", re.I)


def test_user_facing_text_is_neutral():
    """ADR-005: titles, questions, evidence and reasons never use fraud / reject / fail wording."""
    texts = []
    for r in per_doc_signals.DEFAULT_RULES:
        texts += [r.title, r.question]
    cases = [(doc("payslip"), fs(**dict(PAY, net=2009.13, cpp=1.0))), (doc("payslip", source="image"), OCR_ABSTAIN),
             (doc("bank_statement"), statement([(-50.0, 960.0)])),
             (doc("passport"), fs(**dict(MRZ_PRINTED, sex="M"), **MRZ_FIELDS)),
             (doc("drivers_licence"), fs(**dict(DL, licenceNumber="C7571-17839-10524")))]
    for d, f in cases:
        for s in per_doc_signals.run([d], f):
            texts += [s.title, s.question] + [e.text for e in s.evidence]
    assert texts and not [t for t in texts if BANNED.search(t)]


def test_money_format():
    assert (money(185913), money(-1200), money(5), money(123456789)) == ("$1,859.13", "-$12.00", "$0.05",
                                                                        "$1,234,567.89")
