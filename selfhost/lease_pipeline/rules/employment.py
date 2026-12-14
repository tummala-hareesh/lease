"""Employment letter and payslips. Mirrored in js/pipeline/cross-doc-signals.js. Money compares in integer cents.

X-INC-01 letter salary vs payslips annualised (2 points, M; research 04 §3.6, js/risk.js salary_gap): a letter is
compared only with the payslips of its own employer (stage 4 employer level exact / equivalent / compatible). Annual
salary on the letter vs each payslip's regular pay x pay periods a year (52 / 26 / 24 / 12; gross when no regular
line was read, so a bonus or overtime does not count); an hourly rate on the letter vs the payslip's hourly rate.
Fires when every compared payslip differs from the letter by more than 20% of the payslip figure. This is about the
documents agreeing with each other, never about how much anyone earns (ADR-004 "Never"). FP: a raise between the
payslips and the letter, changed hours, commissions.

X-EMP-01 employer name conflict (3 points, M): any stage 4 employer Comparison at `conflict`. Stage 4 already leaves
out payslip-vs-payslip conflicts (two jobs are not a contradiction) and compares a letter with the payslips of its own
employer when there are any, so a conflict means a letter whose employer matches none of the payslips (or a T4 /
letter mismatch). FP: legal vs operating name not recognised, parent / subsidiary, a job change (new employer's letter,
old employer's payslips).

X-EMP-02 personal (free-mail) email as the employer contact on a letter: info only, 0 points (ADR-004 "Info only";
the domain-vs-employer check of research 04 X-EMP-02 is not in v1). Small employers legitimately use free mail.
"""
from __future__ import annotations

from ..contract import Comparison, Document, Field, Signal
from .common import money
from .cross_common import (PERIODS, SAME, CrossRule, by_doc, cap, cents_of, ev, label, level, note, ok, plural,
                           txt)

FREQ = {"weekly": "weekly", "biweekly": "bi-weekly", "semimonthly": "semi-monthly", "monthly": "monthly"}
EMPLOYER_TYPES = ("payslip", "employment_letter", "t4")
# Personal mailbox domains: webmail providers and Canadian internet providers' customer mail.
FREE_MAIL = frozenset({
    "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.ca", "live.com", "live.ca", "msn.com",
    "yahoo.com", "yahoo.ca", "ymail.com", "rocketmail.com", "icloud.com", "me.com", "mac.com", "aol.com",
    "protonmail.com", "proton.me", "pm.me", "gmx.com", "gmx.net", "mail.com", "yandex.com", "zohomail.com",
    "fastmail.com", "tutanota.com", "hushmail.com", "rogers.com", "sympatico.ca", "bell.net", "shaw.ca",
    "telus.net", "videotron.ca", "cogeco.ca", "eastlink.ca", "sasktel.net", "mts.net",
})


class LetterSalaryRule(CrossRule):
    rule_id, rule_version, points = "X-INC-01", "1", 2
    title = "Salary in the employment letter differs from the payslips by more than 20%"
    question = "Can you explain the difference between your letter and your payslips?"

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        letters = [d for d in docs if d.type == "employment_letter"]
        slips = [d for d in docs if d.type == "payslip"]
        if not letters or not slips:
            return None
        fs = by_doc(fields)
        out, compared = [], 0
        for lt in letters:
            lf = fs.get(lt.id, {})
            salary, rate = cents_of(lf.get("annualSalary")), cents_of(lf.get("hourlyRate"))
            if salary is None and rate is None:
                continue
            rows = []
            for p in slips:
                if level(comparisons, "employer", lt.id, p.id) not in SAME:
                    continue
                pf = fs.get(p.id, {})
                if salary is not None:
                    freq = txt(pf.get("frequency"))
                    kind = "regular" if cents_of(pf.get("regular")) is not None else "gross"
                    amt = cents_of(pf.get(kind))
                    if freq not in PERIODS or amt is None:
                        continue
                    annual = amt * PERIODS[freq]
                    rows.append((5 * abs(salary - annual) > annual,
                                 ev(p.id, pf.get(kind), f"{cap(label(p, pf))}: {FREQ[freq]} {kind} "
                                                        f"pay {money(amt)}, about {money(annual)} a year")))
                else:
                    pr = cents_of(pf.get("rate"))
                    if pr is None:
                        continue
                    rows.append((5 * abs(rate - pr) > pr,
                                 ev(p.id, pf.get("rate"), f"{cap(label(p, pf))}: hourly rate "
                                                          f"{money(pr)}")))
            if not rows:
                continue
            compared += 1
            if all(off for off, _ in rows):
                what = f"{money(salary)} a year" if salary is not None else f"{money(rate)} an hour"
                out.append(ev(lt.id, lf.get("annualSalary" if salary is not None else "hourlyRate"),
                              f"Employment letter: {what}"))
                out += [e for _, e in rows]
        if not compared:
            return self.abstain_at(letters[0].id, "The letter's salary or hourly rate could not be compared with "
                                                  "payslips from the same employer.")
        if out:
            return self.fired(out)
        return self.passed([note(letters[0].id, "The letter's pay is within 20% of the payslips from the same "
                                                "employer.")])


class EmployerNameRule(CrossRule):
    rule_id, rule_version, points = "X-EMP-01", "1", 3
    title = "Employer name differs between documents"
    question = "Can you explain the different employer names on your documents?"

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        emp = [d for d in docs if d.type in EMPLOYER_TYPES]
        if not emp:
            return None
        comps = [c for c in comparisons if c.field == "employer"]
        involved = {x for c in comps if c.level == "conflict" for x in (c.doc_a, c.doc_b)}
        if involved:
            fs = by_doc(fields)
            out = []
            for d in emp:
                if d.id in involved:
                    f = fs.get(d.id, {})
                    out.append(ev(d.id, f.get("employer"), f"Employer on the {label(d, f)}: {txt(f.get('employer'))}"))
            return self.fired(out)
        if len(emp) < 2:
            return self.abstain_at(emp[0].id, "Only one document names the employer.")
        known = [c for c in comps if c.level != "unknown"]
        if not known:
            return self.abstain_at(emp[0].id, "The employer names could not be read.")
        return self.passed([note(emp[0].id, f"Employer names agree ({plural(len(known), 'pair')} of documents "
                                            f"compared; payslips from two jobs are not compared with each other).")])


class FreeMailContactRule(CrossRule):
    rule_id, rule_version, points, info = "X-EMP-02", "1", 0, True
    title = "Employment letter gives a personal email address as the employer contact"
    question = "Can you give us a contact for your employer that we can also find on their website or business listing?"

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        letters = [d for d in docs if d.type == "employment_letter"]
        if not letters:
            return None
        fs = by_doc(fields)
        read = [d for d in letters if any(ok(f) for f in fs.get(d.id, {}).values())]
        if not read:
            return self.abstain_at(letters[0].id, "The employment letter could not be read yet (photo or scan: needs "
                                                  "OCR).")
        out = []
        for d in read:
            f = fs[d.id]
            dom = txt(f.get("contactDomain"))
            if dom and dom.lower() in FREE_MAIL:
                email = txt(f.get("contactEmail")) or dom
                out.append(ev(d.id, f.get("contactEmail") or f.get("contactDomain"),
                              f"Contact email on the letter: {email} (a personal mailbox; small employers often use "
                              f"one)"))
        if out:
            return self.fired(out, 0)
        return self.passed([note(read[0].id, "The letter gives no personal (free-mail) email address as the "
                                             "contact.")])
