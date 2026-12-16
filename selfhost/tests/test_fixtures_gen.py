"""B4 fixture generator: building blocks (MRZ, Ontario DL number, payroll arithmetic, persona model).

All people, employers, banks and numbers are synthetic (ADR-007 7f).
"""
import json
import random
import re
from datetime import date

import pytest

from lease_pipeline.fixtures_gen import dl, mrz, payroll
from lease_pipeline.fixtures_gen.persona import Persona, seed_personas
from lease_pipeline.rules.mrz import mrz_check_ok, parse_td3

# ---------- MRZ (ICAO 9303) ----------


def test_check_digit_matches_icao_specimen():
    # ICAO Doc 9303 part 4 specimen: L898902C3<6, DOB 740812<2, expiry 120415<9.
    assert mrz.check_digit("L898902C3") == "6"
    assert mrz.check_digit("740812") == "2"
    assert mrz.check_digit("120415") == "9"
    assert mrz.check_digit("<<<<<<<<<<<<<<") == "0"


def test_td3_reproduces_icao_specimen_line_two():
    l1, l2 = mrz.td3(issuing="UTO", surname="Eriksson", given_names="Anna Maria", number="L898902C3",
                     nationality="UTO", dob=date(1974, 8, 12), sex="F", expiry=date(2012, 4, 15),
                     personal_number="ZE184226B")
    assert l1 == "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<"
    assert l2 == "L898902C36UTO7408122F1204159ZE184226B<<<<<10"


@pytest.mark.parametrize("raw,expected", [("Bélanger", "BELANGER"), ("Okafor-Mensah", "OKAFOR<MENSAH"),
                                          ("O'Neil", "ONEIL"), ("Émilie Josée", "EMILIE<JOSEE")])
def test_mrz_name_transliteration(raw, expected):
    assert mrz.mrz_name(raw) == expected


def test_td3_sex_x_is_filler_and_all_check_digits_valid():
    l1, l2 = mrz.td3(issuing="CAN", surname="Zhang", given_names="Wei", number="AB123456", nationality="CAN",
                     dob=date(1990, 2, 28), sex="X", expiry=date(2031, 6, 30))
    assert len(l1) == len(l2) == 44 and l2[20] == "<"
    parsed = parse_td3([l1, l2])
    assert parsed and parsed["mrz_valid"] and parsed["composite_valid"]
    assert mrz.verify_td3(l1, l2) == {"documentNumber": True, "dateOfBirth": True, "expiryDate": True,
                                      "personalNumber": True, "composite": True}


def test_break_check_digit_breaks_exactly_that_digit():
    l1, l2 = mrz.td3(issuing="CAN", surname="Zhang", given_names="Wei", number="AB123456", nationality="CAN",
                     dob=date(1990, 2, 28), sex="X", expiry=date(2031, 6, 30))
    bad = mrz.break_check_digit(l2, "dateOfBirth")
    v = mrz.verify_td3(l1, bad)
    assert v["dateOfBirth"] is False and v["documentNumber"] and v["expiryDate"]
    assert not mrz_check_ok(bad[13:19], bad[19])


# ---------- Ontario DL number (ADR-004 D-DL-01: surname initial + YY/DD; month NOT used) ----------


def test_ontario_dl_number_encodes_initial_yy_dd():
    n = dl.ontario_dl_number("Bélanger", date(1988, 7, 9), random.Random(1))
    assert re.fullmatch(r"[A-Z]\d{4}-\d{5}-\d{5}", n)
    d = dl.decode_ontario_dl(n)
    assert d == {"initial": "B", "yy": "88", "dd": "09"}


def test_ontario_dl_month_digits_are_seeded_filler_not_the_month():
    a = dl.ontario_dl_number("Okafor-Mensah", date(1979, 12, 31), random.Random(7))
    b = dl.ontario_dl_number("Okafor-Mensah", date(1979, 12, 31), random.Random(7))
    assert a == b  # deterministic for a seed
    months = {dl.ontario_dl_number("Okafor-Mensah", date(1979, 12, 31), random.Random(s)).replace("-", "")[11:13]
              for s in range(40)}
    assert len(months) > 3  # filler varies with the seed; it does not encode the month


# ---------- Payroll (2026 rates as in js/extract.js PAYROLL) ----------


def test_rates_match_js_payroll_table():
    js = (payroll.REPO / "js" / "extract.js").read_text()
    m = re.search(r"2026:\{cpp:([\d.]+),ympe:(\d+),ex:(\d+),ei:([\d.]+),mie:(\d+)\}", js)
    assert m, "PAYROLL 2026 row not found in js/extract.js"
    r = payroll.RATES[2026]
    assert (r.cpp, r.ympe, r.exemption, r.ei, r.mie) == (float(m[1]), int(m[2]), int(m[3]), float(m[4]), int(m[5]))


@pytest.mark.parametrize("schedule,count", [("weekly", 52), ("biweekly", 26), ("semimonthly", 24), ("monthly", 12)])
def test_pay_calendar_2026(schedule, count):
    periods = payroll.pay_calendar(schedule, 2026)
    assert len(periods) in (count, count + 1)
    # Semi-monthly/monthly pay dates roll back to the previous business day, so salaried pay can land a day or two
    # before the period ends (as it does in real payroll); it is never before the period starts.
    assert all(p.pay_date.year == 2026 and p.start <= p.end and p.start <= p.pay_date for p in periods)
    assert all((p.pay_date - p.end).days >= -3 for p in periods)
    assert all(a.end < b.start for a, b in zip(periods, periods[1:]))


def test_biweekly_stub_cpp_ei_match_formula():
    job = payroll.Job(employer="Quillfeather Analytics Inc.", schedule="biweekly", annual_salary=62400.0)
    stubs = payroll.simulate(job, 2026, through=date(2026, 3, 31))
    s = stubs[0]
    assert s.gross == 240000  # cents
    assert s.cpp == round((2400 - 3500 / 26) * 0.0595 * 100)
    assert s.ei == round(2400 * 0.0163 * 100)


def test_stub_arithmetic_and_ytd_progression_all_year():
    for job in [payroll.Job("Brambleton Logistics Ltd.", "weekly", hourly_rate=24.5, hours=(32, 44)),
                payroll.Job("Orchard Lane Dental Studio", "semimonthly", annual_salary=98000.0),
                payroll.Job("Copperkettle Bakery Co-op", "monthly", annual_salary=150000.0)]:
        stubs = payroll.simulate(job, 2026, through=date(2026, 12, 31), rng=random.Random(3))
        ytd = dict(gross=0, cpp=0, ei=0, tax=0, net=0)
        for s in stubs:
            assert s.net == s.gross - s.cpp - s.ei - s.tax
            for k in ytd:
                ytd[k] += getattr(s, k)
                assert getattr(s, "ytd_" + k) == ytd[k]
        r = payroll.RATES[2026]
        assert ytd["cpp"] <= round((r.ympe - r.exemption) * r.cpp * 100)
        assert ytd["ei"] <= round(r.mie * r.ei * 100)


def test_plausibility_like_js_on_every_stub():
    """Stubs pass the browser's payrollPlausibility tolerance, except the periods where CPP or EI reaches the annual
    maximum part-way (a known false positive for B8 D-PAY-02: the JS check only zeroes CPP/EI once prior YTD gross
    >= YMPE/MIE). The renderer never picks such a period for a clean persona."""
    job = payroll.Job("Orchard Lane Dental Studio", "biweekly", annual_salary=91000.0)
    stubs = payroll.simulate(job, 2026, through=date(2026, 12, 31))
    bad = [s for s in stubs if not payroll.js_plausible(s, "biweekly")]
    assert len(bad) <= 2 and all(s.cpp_partial or s.ei_partial for s in bad)
    assert any(s.cpp == 0 for s in stubs)  # maximum reached before December


def test_mid_year_start_ytd_starts_at_hire():
    job = payroll.Job("Halloway Home Care Services", "monthly", annual_salary=72000.0, start=date(2026, 8, 4))
    stubs = payroll.simulate(job, 2026, through=date(2026, 11, 30))
    assert [s.pay_date.month for s in stubs] == [8, 9, 10, 11]
    assert stubs[-1].ytd_gross == 4 * stubs[0].gross


# ---------- Persona model ----------


def test_six_seed_personas_cover_income_types_and_names():
    ps = seed_personas()
    assert [p.id for p in ps] == ["p01", "p02", "p03", "p04", "p05", "p06"]
    assert {p.income_type for p in ps} == {"salaried", "hourly", "odsp", "self_employed", "two_employers",
                                           "newcomer_thin_file"}
    assert {p.identity.sex for p in ps} >= {"F", "M", "X"}
    assert any(re.search(r"[À-ÿ]", p.identity.given_names + p.identity.family_name) for p in ps)  # accented
    assert any("-" in p.identity.family_name for p in ps)                                            # hyphenated
    assert any(p.identity.native_name and not p.identity.native_name.isascii() for p in ps)          # non-Latin
    assert any(p.identity.preferred_name for p in ps)                                                # nickname
    assert any(re.search(r"\b[A-Z]\.", p.identity.name_on_financial_docs or "") for p in ps)          # initials
    assert {j.schedule for p in ps for j in p.employers} == {"weekly", "biweekly", "semimonthly", "monthly"}


def test_persona_json_roundtrip_and_camel_case():
    p = seed_personas()[0]
    data = json.loads(p.model_dump_json(by_alias=True))
    assert "incomeType" in data and "dateOfBirth" in data["identity"]
    assert Persona.model_validate(data) == p
    assert mrz.verify_td3(*p.passport.mrz) == {k: True for k in mrz.verify_td3(*p.passport.mrz)}
