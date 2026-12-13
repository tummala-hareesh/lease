"""Pay calendars and payslip arithmetic for synthetic personas. Money is integer cents throughout.

CPP and EI use the same rates as the browser (`PAYROLL` in js/extract.js; a test keeps them in sync). CPP2 (the
second additional contribution above YMPE) is not modelled, matching the browser check. Income tax is a simple
annualised federal + Ontario bracket approximation (not CRA T4127): it only has to be plausible.
"""
from __future__ import annotations

import calendar
import random
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]

PERIODS = {"weekly": 52, "biweekly": 26, "semimonthly": 24, "monthly": 12}


@dataclass(frozen=True)
class Rates:
    cpp: float
    ympe: int
    exemption: int
    ei: float
    mie: int


RATES = {2024: Rates(.0595, 68500, 3500, .0166, 63200), 2025: Rates(.0595, 71300, 3500, .0164, 65700),
         2026: Rates(.0595, 74600, 3500, .0163, 68900)}

# Approximate 2026 brackets (upper bound, rate) and basic personal amounts.
FEDERAL = [(58523, .14), (117045, .205), (181440, .26), (258482, .29), (None, .33)]
ONTARIO = [(53891, .0505), (107785, .0915), (150000, .1116), (220000, .1216), (None, .1316)]
BPA_FED, BPA_ON = 16452, 12747


@dataclass(frozen=True)
class Period:
    start: date
    end: date
    pay_date: date


def _business_day_on_or_before(d: date) -> date:
    while d.weekday() >= 5:
        d -= timedelta(days=1)
    return d


def _eom(y: int, m: int) -> date:
    return date(y, m, calendar.monthrange(y, m)[1])


def pay_calendar(schedule: str, year: int) -> list[Period]:
    """Every period whose pay date falls in `year` (CRA attributes pay to the year it is paid)."""
    out: list[Period] = []
    if schedule in ("weekly", "biweekly"):
        step = 7 if schedule == "weekly" else 14
        start = date(2025, 12, 14)  # a Sunday; periods run Sunday-Saturday, paid the Friday after
        while start + timedelta(days=step - 1 + 6) >= date(year, 1, 1):
            start -= timedelta(days=step)
        while True:
            end = start + timedelta(days=step - 1)
            pay = end + timedelta(days=6)
            if pay.year > year:
                break
            if pay.year == year:
                out.append(Period(start, end, pay))
            start += timedelta(days=step)
    elif schedule == "semimonthly":
        for m in range(1, 13):
            out.append(Period(date(year, m, 1), date(year, m, 15), _business_day_on_or_before(date(year, m, 15))))
            out.append(Period(date(year, m, 16), _eom(year, m), _business_day_on_or_before(_eom(year, m))))
    elif schedule == "monthly":
        for m in range(1, 13):
            out.append(Period(date(year, m, 1), _eom(year, m), _business_day_on_or_before(_eom(year, m))))
    else:
        raise ValueError(schedule)
    return out


@dataclass(frozen=True)
class Job:
    employer: str
    schedule: str
    annual_salary: float | None = None
    hourly_rate: float | None = None
    hours: tuple[float, float] | float | None = None  # hours per pay period: fixed, or a seeded (lo, hi) range
    start: date | None = None
    bonuses: dict[date, float] = field(default_factory=dict)  # pay date -> bonus amount


@dataclass(frozen=True)
class Stub:
    period: Period
    gross: int
    cpp: int
    ei: int
    tax: int
    net: int
    ytd_gross: int
    ytd_cpp: int
    ytd_ei: int
    ytd_tax: int
    ytd_net: int
    regular: int
    bonus: int = 0
    hours: float | None = None
    rate: int | None = None  # cents per hour
    cpp_partial: bool = False
    ei_partial: bool = False

    @property
    def pay_date(self) -> date:
        return self.period.pay_date


def _bracket_tax(income: float, brackets) -> float:
    tax, lower = 0.0, 0.0
    for upper, rate in brackets:
        top = income if upper is None else min(income, upper)
        if top > lower:
            tax += (top - lower) * rate
        if upper is None or income <= upper:
            break
        lower = upper
    return tax


def annual_tax(income: float) -> float:
    fed = max(0.0, _bracket_tax(income, FEDERAL) - BPA_FED * FEDERAL[0][1])
    on = max(0.0, _bracket_tax(income, ONTARIO) - BPA_ON * ONTARIO[0][1])
    return fed + on


def simulate(job: Job, year: int, through: date, rng: random.Random | None = None) -> list[Stub]:
    rng = rng or random.Random(0)
    r, n = RATES[year], PERIODS[job.schedule]
    max_cpp, max_ei = round((r.ympe - r.exemption) * r.cpp * 100), round(r.mie * r.ei * 100)
    ytd = dict(gross=0, cpp=0, ei=0, tax=0, net=0)
    stubs: list[Stub] = []
    for p in pay_calendar(job.schedule, year):
        if p.pay_date > through or (job.start and p.end < job.start):
            continue
        hours = rate = None
        if job.annual_salary is not None:
            regular = round(job.annual_salary * 100 / n)
        else:
            rate = round(job.hourly_rate * 100)
            hours = (rng.randrange(int(job.hours[0] * 2), int(job.hours[1] * 2) + 1) / 2
                     if isinstance(job.hours, tuple) else float(job.hours))
            regular = round(rate * hours)
        bonus = round(job.bonuses.get(p.pay_date, 0) * 100)
        gross = regular + bonus
        cpp_formula = round(max(0.0, gross - r.exemption * 100 / n) * r.cpp)
        cpp = min(cpp_formula, max_cpp - ytd["cpp"])
        ei_formula = round(gross * r.ei)
        ei = min(ei_formula, max_ei - ytd["ei"])
        tax = round(annual_tax(gross / 100 * n) / n * 100)
        net = gross - cpp - ei - tax
        for k, v in dict(gross=gross, cpp=cpp, ei=ei, tax=tax, net=net).items():
            ytd[k] += v
        stubs.append(Stub(p, gross, cpp, ei, tax, net, ytd["gross"], ytd["cpp"], ytd["ei"], ytd["tax"], ytd["net"],
                          regular, bonus, hours, rate, cpp_partial=0 < cpp < cpp_formula,
                          ei_partial=0 < ei < ei_formula))
    return stubs


def js_plausible(s: Stub, schedule: str) -> bool:
    """Port of payrollPlausibility() in js/extract.js (CPP and EI only)."""
    r, n = RATES[s.pay_date.year], PERIODS[schedule]
    gross, prior = s.gross / 100, (s.ytd_gross - s.gross) / 100
    exp_cpp = 0 if prior >= r.ympe else max(0.0, gross - r.exemption / n) * r.cpp
    exp_ei = 0 if prior >= r.mie else gross * r.ei

    def ok(act: float, exp: float) -> bool:
        return abs(act - exp) <= max(0.12 * exp, 2.5)
    return ok(s.cpp / 100, exp_cpp) and ok(s.ei / 100, exp_ei)
