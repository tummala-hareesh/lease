"""Payslip rules. Mirrored in js/pipeline/per-doc-signals.js. Money compares in integer cents.

D-PAY-01 arithmetic, 3 points per line that does not add up, capped at 6 (ADR-004). Lines:
  earnings    regular + bonus is not more than gross (other earnings lines the extractor does not read, such as
              overtime or vacation pay, can only make gross larger); hourly: rate x hours = regular
  deductions  CPP + EI + income tax is not more than total deductions (pension, union dues, benefits add to it)
  net         gross - total deductions = net
  ytd         each year-to-date amount is at least this period's amount
  ytd net     YTD net is not more than YTD gross - YTD (CPP + EI + tax); = YTD gross - YTD total deductions if printed
Tolerance $1.00 per line (rounding), except "ytd" which allows $0.01.

D-PAY-02 CPP and EI against CRA rates for the pay-date year, 1 point each (ADR-004). Expected CPP =
rate x (gross - basic exemption / periods), expected EI = rate x gross, each capped by the annual maximum minus what
this employer already deducted this year (from the stub's own YTD), and 0 once YTD earnings passed YMPE / MIE.
Tolerance: 12% of the expected amount or $2.50, whichever is larger (same as payrollPlausibility in js/extract.js).
Not assessed (that part abstains): no CPP or EI line; CPP above YMPE (could be CPP2, not modelled); a year with no
rate row. Known false positives: CPP-exempt employees (70+, or 65+ with an election), Quebec (QPP/QPIP), first pay
after a mid-year start with a prior employer's deductions.
"""
from __future__ import annotations

from dataclasses import dataclass

from ..contract import Document, Evidence, Field, Signal
from .common import Rule, cents, ev, field, money, num, rnd, text, unread

CRA_CPP = ("https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/payroll/"
           "payroll-deductions-contributions/canada-pension-plan-cpp/cpp-contribution-rates-maximums-exemptions.html")
CRA_EI = ("https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/payroll/"
          "payroll-deductions-contributions/employment-insurance-ei/ei-premium-rates-maximums.html")

LABEL = {"gross": "gross", "cpp": "CPP", "ei": "EI", "tax": "income tax", "net": "net"}
PERIODS = {"weekly": 52, "biweekly": 26, "semimonthly": 24, "monthly": 12}


@dataclass(frozen=True)
class Rates:
    cpp: float  # employee rate
    ympe: int
    exemption: int
    ei: float  # employee rate outside Quebec
    mie: int


# CRA tables (CPP and EI pages above), read 2026-12-14. 2027 = CPP 5.75%, YMPE 76,700 (max 4,209.00);
# EI 1.64%, MIE 70,800 (max 1,161.12): checked against both CRA pages, same values as research 01 finding 10.
RATES: dict[int, Rates] = {
    2024: Rates(.0595, 68500, 3500, .0166, 63200),
    2025: Rates(.0595, 71300, 3500, .0164, 65700),
    2026: Rates(.0595, 74600, 3500, .0163, 68900),
    2027: Rates(.0575, 76700, 3500, .0164, 70800),
}


def _c(fields: list[Field], doc_id: str, name: str) -> tuple[int | None, Field | None]:
    f = field(fields, doc_id, name)
    v = num(f)
    return (None if v is None else cents(v)), f


class PayslipArithmeticRule(Rule):
    rule_id, rule_version, points = "D-PAY-01", "1", 3
    cap = 6
    title = "Payslip arithmetic (gross, deductions, net, year to date)"
    question = "Can you ask your employer or payroll office for an original copy of this payslip?"
    doc_types = ("payslip",)

    def evaluate(self, doc: Document, fields: list[Field]) -> Signal | None:
        if not self.applies(doc):
            return None
        c = {n: _c(fields, doc.id, n) for n in ("regular", "bonus", "gross", "cpp", "ei", "tax", "totalDeductions",
                                                "net", "ytdGross", "ytdCpp", "ytdEi", "ytdTax", "ytdNet",
                                                "ytdTotalDeductions", "rate", "hours")}
        v = {n: x[0] for n, x in c.items()}
        f = {n: x[1] for n, x in c.items()}
        if v["gross"] is None or v["net"] is None:
            return self.abstain(doc, unread(fields, doc, "Gross or net pay"))
        lines: list[tuple[str, list[Evidence]]] = []
        checked = 0

        # earnings
        if v["regular"] is not None:
            checked += 1
            parts = v["regular"] + (v["bonus"] or 0)
            if parts > v["gross"] + 100:
                lines.append(("earnings", [ev(doc.id, f["gross"], f"Earnings lines add up to {money(parts)}, more "
                                                                  f"than gross pay {money(v['gross'])}")]))
            elif v["rate"] is not None and num(f["hours"]) is not None:
                expect = rnd(v["rate"] * num(f["hours"]))
                if abs(expect - v["regular"]) > 100:
                    lines.append(("earnings", [ev(doc.id, f["regular"],
                                                  f"Rate {money(v['rate'])} x {num(f['hours']):g} hours = "
                                                  f"{money(expect)}, regular pay shows {money(v['regular'])}")]))
        # deductions
        known = [v[n] for n in ("cpp", "ei", "tax") if v[n] is not None]
        if v["totalDeductions"] is not None and known:
            checked += 1
            if sum(known) > v["totalDeductions"] + 100:
                lines.append(("deductions", [ev(doc.id, f["totalDeductions"],
                                                f"CPP, EI and income tax add up to {money(sum(known))}, more than "
                                                f"total deductions {money(v['totalDeductions'])}")]))
        # net
        if v["totalDeductions"] is not None:
            checked += 1
            expect = v["gross"] - v["totalDeductions"]
            if abs(expect - v["net"]) > 100:
                lines.append(("net", [ev(doc.id, f["net"], f"Gross {money(v['gross'])} - deductions "
                                                           f"{money(v['totalDeductions'])} = {money(expect)}, net "
                                                           f"pay shows {money(v['net'])}")]))
        # ytd >= current
        pairs = [(n, "ytd" + n[0].upper() + n[1:]) for n in ("gross", "cpp", "ei", "tax", "net")]
        pairs = [(a, b) for a, b in pairs if v[a] is not None and v[b] is not None]
        if pairs:
            checked += 1
            low = [(a, b) for a, b in pairs if v[b] < v[a] - 1]
            if low:
                lines.append(("ytd", [ev(doc.id, f[b], f"Year-to-date {LABEL[a]} {money(v[b])} is less than "
                                                       f"this period's {money(v[a])}") for a, b in low]))
        # ytd net
        if v["ytdGross"] is not None and v["ytdNet"] is not None:
            if v["ytdTotalDeductions"] is not None:
                checked += 1
                expect = v["ytdGross"] - v["ytdTotalDeductions"]
                if abs(expect - v["ytdNet"]) > 100:
                    lines.append(("ytd net", [ev(doc.id, f["ytdNet"], f"Year-to-date gross {money(v['ytdGross'])}"
                                                 f" - deductions {money(v['ytdTotalDeductions'])} = {money(expect)},"
                                                 f" year-to-date net shows {money(v['ytdNet'])}")]))
            elif all(v[n] is not None for n in ("ytdCpp", "ytdEi", "ytdTax")):
                checked += 1
                expect = v["ytdGross"] - v["ytdCpp"] - v["ytdEi"] - v["ytdTax"]
                if v["ytdNet"] > expect + 100:
                    lines.append(("ytd net", [ev(doc.id, f["ytdNet"], f"Year-to-date net {money(v['ytdNet'])} is "
                                                 f"more than year-to-date gross less CPP, EI and tax "
                                                 f"({money(expect)})")]))
        if not lines:
            return self.passed([Evidence(doc_id=doc.id, text=f"{checked} arithmetic lines add up.")])
        evidence = [e for _, es in lines for e in es]
        return self.fired(evidence, min(self.points * len(lines), self.cap))


class PayslipRatesRule(Rule):
    rule_id, rule_version, points = "D-PAY-02", "1", 1
    title = "Payslip CPP and EI match the rates for the pay year"
    question = "Can you ask your payroll office how CPP and EI were calculated on this payslip?"
    source_link = CRA_CPP
    doc_types = ("payslip",)

    def evaluate(self, doc: Document, fields: list[Field]) -> Signal | None:
        if not self.applies(doc):
            return None
        gross, gf = _c(fields, doc.id, "gross")
        pay_date, freq = text(field(fields, doc.id, "payDate")), text(field(fields, doc.id, "frequency"))
        if gross is None or pay_date is None or freq not in PERIODS:
            return self.abstain(doc, unread(fields, doc, "Gross pay, pay date or pay frequency"))
        year = int(pay_date[0:4]) if pay_date[0:4].isdigit() else 0
        r = RATES.get(year)
        if r is None:
            return self.abstain(doc, f"LEASE has no CPP and EI rates for {year} yet.")
        n = PERIODS[freq]
        ytd_gross, _ = _c(fields, doc.id, "ytdGross")
        prior = ytd_gross - gross if ytd_gross is not None and ytd_gross >= gross else None
        out: list[Evidence] = []
        assessed = off = 0
        for part, rate, ceiling, max_c, formula in (
                ("CPP", r.cpp, r.ympe, rnd((r.ympe - r.exemption) * r.cpp * 100),
                 rnd(max(0.0, gross - r.exemption * 100 / n) * r.cpp)),
                ("EI", r.ei, r.mie, rnd(r.mie * r.ei * 100), rnd(gross * r.ei))):
            act, af = _c(fields, doc.id, part.lower())
            if act is None:
                continue
            over = prior is not None and prior >= ceiling * 100
            if over and part == "CPP" and act > 0:
                continue  # above YMPE: may be CPP2, which is not modelled
            expect = 0 if over else formula
            ytd, _ = _c(fields, doc.id, "ytd" + part[0] + part[1:].lower())
            if ytd is not None and ytd >= act:
                expect = max(0, min(expect, max_c - (ytd - act)))
            assessed += 1
            if abs(act - expect) > max(rnd(expect * 0.12), 250):
                off += 1
                out.append(ev(doc.id, af, f"{part} {money(act)}; {year} rate {rate * 100:.2f}% gives about "
                                          f"{money(expect)}"))
        if assessed == 0:
            return self.abstain(doc, "No CPP or EI amount could be assessed on this payslip.")
        if off == 0:
            return self.passed([Evidence(doc_id=doc.id, text=f"CPP and EI follow the {year} rates.")])
        return self.fired(out, self.points * off)
