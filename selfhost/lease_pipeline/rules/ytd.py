"""Year-to-date amounts across payslips of one employer. Mirrored in js/pipeline/cross-doc-signals.js.

Payslips are grouped by employer with stage 4's employer Comparisons (exact / equivalent / compatible = same
employer; two jobs are two streams, never compared with each other). Within a stream, payslips are ordered by pay
date and each one is compared with the one before it in the same calendar year. Two payslips are *consecutive* when
the second pay period starts the day after the first ends (or, without period dates, when the pay dates are one pay
period apart: weekly 6-8 days, bi-weekly 12-16, semi-monthly 13-18, monthly 28-33). Payslips with the same pay date
are not compared (a duplicate or a correction). Money compares in integer cents; tolerance $1.00.

X-YTD-01 YTD gross progression (4 points, H; research 04 §3.5): consecutive payslips: YTD gross = previous YTD gross
+ this gross (within $1.00); not consecutive (a payslip in between was not sent): YTD gross is at least previous YTD
gross + this gross. FP: retro pay or corrections processed off-cycle, a payroll provider change mid-year.

X-YTD-04 YTD CPP / EI over the annual maximum or not progressing (2 points, H): (a) one payslip's YTD EI above the
year's maximum premium, or YTD CPP above the maximum contribution while YTD gross is still under the YMPE (above it
the line may include CPP2, which is not modelled); (b) YTD CPP and YTD EI progress like YTD gross does, by this
period's deduction. Each employer deducts up to the maximum on its own, so two jobs together may legitimately pass it
(only streams are checked). Rates: rules/payslip.py (CRA tables).
"""
from __future__ import annotations

from ..contract import Comparison, Document, Evidence, Field, Signal
from .common import money, rnd
from .cross_common import (SAME, CrossRule, by_doc, cents_of, days, level, note, plural, txt)
from .payslip import CRA_CPP, RATES

SPACING = {"weekly": (6, 8), "biweekly": (12, 16), "semimonthly": (13, 18), "monthly": (28, 33)}
NEEDS_TWO = "Needs two payslips from the same employer in the same year to follow the year-to-date amounts."


def streams(docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> list[list[Document]]:
    """Payslips grouped by employer (stage 4 Comparisons), each group ordered by pay date; unreadable dates left out."""
    fs = by_doc(fields)
    groups: list[list[Document]] = []
    for d in (d for d in docs if d.type == "payslip"):
        if days(txt(fs.get(d.id, {}).get("payDate"))) is None:
            continue
        home = next((g for g in groups if any(level(comparisons, "employer", d.id, o.id) in SAME for o in g)), None)
        if home is None:
            groups.append([d])
        else:
            home.append(d)
    order = {d.id: i for i, d in enumerate(docs)}
    return [sorted(g, key=lambda d: (days(txt(fs[d.id]["payDate"])), order[d.id])) for g in groups]


def consecutive(a: dict[str, Field], b: dict[str, Field]) -> bool:
    end, start = days(txt(a.get("payPeriodEnd"))), days(txt(b.get("payPeriodStart")))
    if end is not None and start is not None:
        return start == end + 1
    fa, fb = txt(a.get("frequency")), txt(b.get("frequency"))
    if fa is not None and fa == fb and fa in SPACING:
        lo, hi = SPACING[fa]
        return lo <= days(txt(b["payDate"])) - days(txt(a["payDate"])) <= hi
    return False


def pairs(docs: list[Document], fields: list[Field], comparisons: list[Comparison]):
    """(previous, payslip, consecutive) for each payslip after the first of its employer in a calendar year."""
    fs = by_doc(fields)
    out = []
    for g in streams(docs, fields, comparisons):
        for a, b in zip(g, g[1:]):
            da, db = txt(fs[a.id]["payDate"]), txt(fs[b.id]["payDate"])
            if da[:4] == db[:4] and da != db:
                out.append((a, b, consecutive(fs[a.id], fs[b.id])))
    return out


def _progress(fs, a: Document, b: Document, cur: str, ytd: str, what: str, joined: bool) -> tuple[bool, Evidence] | None:
    """None if not readable; else (off, evidence for when it is off)."""
    c, ya, yb = (cents_of(fs[b.id].get(cur)), cents_of(fs[a.id].get(ytd)), cents_of(fs[b.id].get(ytd)))
    if c is None or ya is None or yb is None:
        return None
    want = ya + c
    off = abs(yb - want) > 100 if joined else yb < want - 100
    pa, pb = txt(fs[a.id]["payDate"]), txt(fs[b.id]["payDate"])
    gap = "" if joined else " at least (the payslips are not consecutive)"
    f = fs[b.id].get(ytd)
    return off, Evidence(doc_id=b.id, page=f.page, bbox=f.bbox,
                         text=f"Year-to-date {what} on the payslip of {pb}: {money(yb)}. The payslip of {pa} shows "
                              f"{money(ya)}; plus this period's {what} {money(c)} that makes {money(want)}{gap}.")


class YtdGrossRule(CrossRule):
    rule_id, rule_version, points, precision = "X-YTD-01", "1", 4, "H"
    title = "Year-to-date gross does not progress between payslips"
    question = "Can you ask your payroll office for the payslips in between?"

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        slips = [d for d in docs if d.type == "payslip"]
        if not slips:
            return None
        ps = pairs(docs, fields, comparisons)
        if not ps:
            return self.abstain_at(slips[0].id, NEEDS_TWO)
        fs = by_doc(fields)
        out, checked = [], 0
        for a, b, joined in ps:
            r = _progress(fs, a, b, "gross", "ytdGross", "gross", joined)
            if r is None:
                continue
            checked += 1
            if r[0]:
                out.append(r[1])
        if not checked:
            return self.abstain_at(slips[0].id, "The gross or year-to-date gross could not be read on the payslips.")
        if out:
            return self.fired(out)
        return self.passed([note(slips[0].id, f"Year-to-date gross progresses across "
                                              f"{plural(checked, 'pair')} of payslips.")])


class YtdCppEiRule(CrossRule):
    rule_id, rule_version, points, precision = "X-YTD-04", "1", 2, "H"
    title = "Year-to-date CPP or EI over the annual maximum or not progressing"
    question = "Can you ask your payroll office about the CPP and EI amounts?"
    source_link = CRA_CPP

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        slips = [d for d in docs if d.type == "payslip"]
        if not slips:
            return None
        fs = by_doc(fields)
        out: list[Evidence] = []
        checked = 0
        for d in slips:
            f = fs.get(d.id, {})
            pay = txt(f.get("payDate"))
            r = RATES.get(int(pay[:4])) if pay and days(pay) is not None else None
            if r is None:
                continue
            ycpp, yei, ygross = cents_of(f.get("ytdCpp")), cents_of(f.get("ytdEi")), cents_of(f.get("ytdGross"))
            max_cpp, max_ei = rnd((r.ympe - r.exemption) * r.cpp * 100), rnd(r.mie * r.ei * 100)
            for part, ytd, cap, name, ok in (("CPP", ycpp, max_cpp, "ytdCpp",
                                              ygross is not None and ygross <= r.ympe * 100),
                                             ("EI", yei, max_ei, "ytdEi", True)):
                if ytd is None or not ok:
                    continue
                checked += 1
                if ytd > cap + 100:
                    g = f[name]
                    out.append(Evidence(doc_id=d.id, page=g.page, bbox=g.bbox,
                                        text=f"Year-to-date {part} {money(ytd)} on the payslip of {pay}: more than "
                                             f"the {pay[:4]} annual maximum of {money(cap)}."))
        for a, b, joined in pairs(docs, fields, comparisons):
            for cur, ytd, what in (("cpp", "ytdCpp", "CPP"), ("ei", "ytdEi", "EI")):
                r = _progress(fs, a, b, cur, ytd, what, joined)
                if r is None:
                    continue
                checked += 1
                if r[0]:
                    out.append(r[1])
        if not checked:
            return self.abstain_at(slips[0].id, "The year-to-date CPP and EI could not be read and compared on the "
                                                "payslips.")
        if out:
            return self.fired(out)
        return self.passed([note(slips[0].id, "Year-to-date CPP and EI stay within the annual maximums and progress "
                                              "between payslips.")])
