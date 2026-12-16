"""Payslips against bank statements. Mirrored in js/pipeline/cross-doc-signals.js. Money compares in integer cents.

X-PAY-01 net pay not in bank credits (3 points, M; research 04 §3.4 and §5.2): each payslip whose pay date falls
inside a bank statement's period (statements whose period, dates and amounts were all read) must have its net pay
among the credits from 3 business days before to 3 business days after the pay date (Monday-Friday; statutory
holidays are not modelled): one credit within $1.00, or two credits on the same day of one statement that add up to
it (split deposit). A credit is used for one payslip only. Pay dates outside every statement period are not compared.
Fires when any compared payslip is not found. FP: pay deposited to another account or split between accounts, cash or
cheque pay, a second bank.

X-PAY-02 deposit payer vs employer (2 points, M): stage 4's depositPayer Comparisons (payslip employer vs the payers
named by payroll credits on each statement). For each payslip the best level over the statements counts, so an
earlier job's deposits on an older statement do not conflict with a new employer. Payroll providers (ADP, Ceridian,
"... Payroll ...") name no employer: unknown, so the rule abstains when every payslip is unknown (ADR-004). FP: parent
company or a payroll processor not in the provider list; descriptors cut mid-name (stage 4 reads them as compatible).
"""
from __future__ import annotations

from ..contract import Comparison, Document, Field, Signal
from ..stages.resolve import payroll_payer
from .bank import transactions
from .common import money
from .cross_common import (CrossRule, best, by_doc, cents_of, days, ev, iso, label, note, plural,
                           shift_business_days, txt)

WINDOW = 3  # business days either side of the pay date


def statement_rows(fields: list[Field], st: Document, fs) -> dict | None:
    """Period and credit rows of a statement whose period, row dates and amounts were all read; else None."""
    start, end = days(txt(fs.get("periodStart"))), days(txt(fs.get("periodEnd")))
    rows = transactions(fields, st.id)
    if start is None or end is None or not rows:
        return None
    out = []
    for i, r in enumerate(rows):
        d, a = days(txt(r.get("date"))), cents_of(r.get("amount"))
        if d is None or a is None:
            return None
        out.append({"day": d, "cents": a, "row": i, "field": r.get("amount")})
    return {"doc": st, "start": start, "end": end, "rows": out}


class NetPayDepositRule(CrossRule):
    rule_id, rule_version, points = "X-PAY-01", "1", 3
    title = "Payslip net pay not found in bank deposits"
    question = "Can you show us the bank account your pay is deposited to?"

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        slips = [d for d in docs if d.type == "payslip"]
        sts = [d for d in docs if d.type == "bank_statement"]
        if not slips or not sts:
            return None
        fs = by_doc(fields)
        read = [s for s in (statement_rows(fields, st, fs.get(st.id, {})) for st in sts) if s is not None]
        if not read:
            return self.abstain_at(sts[0].id, "The bank statement periods or transactions could not be read.")
        order = {d.id: i for i, d in enumerate(docs)}
        stubs = []
        for d in slips:
            f = fs.get(d.id, {})
            net, pay = cents_of(f.get("net")), days(txt(f.get("payDate")))
            if net is not None and net > 0 and pay is not None:
                stubs.append((pay, order[d.id], d, net))
        if not stubs:
            return self.abstain_at(slips[0].id, "The net pay or pay date could not be read on the payslips.")
        credits = [(s["rows"][k]["day"], s["rows"][k]["cents"], i, k) for i, s in enumerate(read)
                   for k in range(len(s["rows"])) if s["rows"][k]["cents"] > 0]
        used: set[tuple[int, int]] = set()
        missing, found, outside = [], 0, 0
        for pay, _, d, net in sorted(stubs, key=lambda x: (x[0], x[1])):
            cover = [s for s in read if s["start"] <= pay <= s["end"]]
            if not cover:
                outside += 1
                continue
            lo, hi = shift_business_days(pay, -WINDOW), shift_business_days(pay, WINDOW)
            cands = [c for c in credits if lo <= c[0] <= hi and (c[2], c[3]) not in used]
            singles = [c for c in cands if abs(c[1] - net) <= 100]
            if singles:
                c = min(singles, key=lambda c: (abs(c[1] - net), abs(c[0] - pay), c[2], c[3]))
                used.add((c[2], c[3]))
                found += 1
                continue
            splits = [(x, y) for i, x in enumerate(cands) for y in cands[i + 1:]
                      if x[2] == y[2] and x[0] == y[0] and abs(x[1] + y[1] - net) <= 100]
            if splits:
                x, y = min(splits, key=lambda p: (abs(p[0][1] + p[1][1] - net), abs(p[0][0] - pay), p[0][2],
                                                  p[0][3], p[1][3]))
                used.update({(x[2], x[3]), (y[2], y[3])})
                found += 1
                continue
            missing.append((d, net, pay, lo, hi, cover))
        if not missing and not found:
            return self.abstain_at(slips[0].id, "No payslip's pay date falls inside the bank statement periods.")
        if not missing:
            skipped = f" ({outside} outside the statement periods, not compared)" if outside else ""
            return self.passed([note(slips[0].id, f"Net pay found among the bank credits for "
                                                  f"{plural(found, 'payslip')}{skipped}.")])
        out, seen = [], set()
        for d, net, pay, lo, hi, cover in missing:
            f = fs[d.id]
            out.append(ev(d.id, f.get("net"), f"Net pay {money(net)} on the payslip of {iso(pay)}: no credit of that "
                                              f"amount (within $1.00, or two same-day credits adding up to it) on the "
                                              f"bank statements from {iso(lo)} to {iso(hi)}."))
            for s in cover:
                st = s["doc"]
                if st.id not in seen:
                    seen.add(st.id)
                    out.append(note(st.id, f"The {label(st, fs.get(st.id, {}))} covers the pay date of "
                                           f"{iso(pay)}."))
        return self.fired(out)


class DepositPayerRule(CrossRule):
    rule_id, rule_version, points = "X-PAY-02", "1", 2
    title = "Deposit payer differs from the employer"
    question = "Who pays your salary into this account?"

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        slips = [d for d in docs if d.type == "payslip"]
        sts = [d for d in docs if d.type == "bank_statement"]
        if not slips or not sts:
            return None
        fs = by_doc(fields)
        conflicts, assessed = [], 0
        for d in slips:
            lv = best([c.level for c in comparisons if c.field == "depositPayer" and c.doc_a == d.id])
            if lv == "unknown":
                continue
            assessed += 1
            if lv == "conflict":
                conflicts.append(d)
        if not assessed:
            return self.abstain_at(sts[0].id, "Pay is deposited through a payroll provider, or no deposit names a "
                                              "payer: the employer cannot be compared with the payer.")
        if not conflicts:
            return self.passed([note(slips[0].id, f"Payroll deposits name the employer for "
                                                  f"{plural(assessed, 'payslip')}.")])
        out = []
        for d in conflicts:
            f = fs.get(d.id, {})
            out.append(ev(d.id, f.get("employer"), f"Employer on the {label(d, f)}: {txt(f.get('employer'))}"))
        for st in sts:
            rows = transactions(fields, st.id)
            descs = []
            for r in rows:
                desc, amt = txt(r.get("description")), cents_of(r.get("amount"))
                if desc and (amt is None or amt > 0) and payroll_payer(desc) and desc not in descs:
                    descs.append(desc)
            if descs:
                out.append(note(st.id, f"Payroll deposits on the {label(st, fs.get(st.id, {}))}: "
                                       f"{'; '.join(descs[:3])}"))
        return self.fired(out)
