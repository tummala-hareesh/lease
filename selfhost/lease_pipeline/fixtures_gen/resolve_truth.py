"""Ground truth for stage 4 Resolve (B7): expected/comparisons.json, written from what the generator *knows* (which
name, date, employer and payer each document prints), not by running the resolver.

Levels follow ADR-002 as defined in stages/resolve.py. The generator knows two names per persona: the legal name
(IDs) and the name on financial documents; how those two relate is labelled by hand below, and an unlabelled pair
fails the build, so a new persona or variant cannot slip through without a decision.

Pairs and order are the resolver's contract: name, dateOfBirth, address, employer, depositPayer; documents in render
order (primary documents only; photo variants are alternative captures of the same ID, not extra documents).
"""
from __future__ import annotations

from ..contract import Comparison
from .persona import Persona

# (legal name, name printed on financial documents) -> level. Reasons in the persona labels (persona.py).
NAME_RELATIONS = {
    ("Robert James MacPherson", "Bob MacPherson"): "compatible",    # nickname, middle name omitted
    ("Anjali Rao Venkataraman", "A. R. Venkataraman"): "compatible",  # initials
    ("Weilin Zhang", "Wei-Lin Zhang"): "equivalent",                  # hyphenated transliteration of one given name
    # tamper variants: another person's name
    ("Émilie Josée Bélanger", "Chantal Marie Tremblay"): "conflict",   # second_id_name_change (licence)
    ("Robert James MacPherson", "Gerald Thornbury"): "conflict",       # financial_name_change
}
LEGAL_FORMS = ("Professional Corporation", "Inc.", "Ltd.", "Limited", "Corp.")
ID_TYPES = ("passport", "drivers_licence")
STREAM_TYPES = ("payslip", "t4")  # issued by payroll: one per job (= stages/resolve.py)
LEGAL_NAME_TYPES = (*ID_TYPES, "credit_report", "notice_of_assessment")  # B14: bureaus and CRA print the legal name
DOB_TYPES = (*ID_TYPES, "credit_report")
ADDRESS_TYPES = ("drivers_licence", "credit_report", "notice_of_assessment")


def _name_level(a: str, b: str) -> str:
    if a == b:
        return "exact"
    key = (a, b) if (a, b) in NAME_RELATIONS else (b, a)
    return NAME_RELATIONS[key]  # KeyError: label the new name pair above


def _employer_of(p: Persona, doc) -> str | None:
    if doc.type == "payslip":
        return p.employers[int(doc.id.split("-")[1]) - 1].legal_name
    if doc.type == "t4":  # B14
        return p.t4.employer
    if doc.type == "employment_letter":
        return next(e.letter_employer or e.legal_name for e in p.employers if e.letter_template)
    return None


def _without_form(name: str) -> str:
    for form in LEGAL_FORMS:
        if name.endswith(" " + form):
            return name[: -len(form) - 1]
    return name


def _payer_level(p: Persona, employer: str, statement) -> str:
    emps = {e.legal_name: e for e in p.employers}
    if emps[employer].deposit_payer:
        return "conflict"        # deposit_payer_conflict: the bank names another payer
    payroll = [t for t in statement.transactions if t.kind == "payroll"]
    direct = [t for t in payroll if t.employer == employer and not emps[employer].payroll_provider]
    if direct:
        printed = direct[0].description.removeprefix("PAYROLL DEP ")
        e = emps[employer]
        if printed in (e.payer, _without_form(e.legal_name).upper().replace(".", "").replace(",", "")):
            return "equivalent"  # case, punctuation or legal form only
        return "compatible"      # bank descriptor cut mid-name
    if any(emps[t.employer].payroll_provider for t in payroll):
        return "unknown"         # a payroll provider pays: employer not named, abstain
    return "conflict" if payroll else "unknown"


def comparisons(p: Persona, docs) -> list[Comparison]:
    prim = [d for d in docs if d.role == "primary"]
    out: list[Comparison] = []

    def pairs(xs):
        return [(xs[i], xs[j]) for i in range(len(xs)) for j in range(i + 1, len(xs))]

    def add(field, a, b, level):
        out.append(Comparison(field=field, doc_a=a.id, doc_b=b.id, level=level))

    def name(d):
        dl = p.drivers_licence
        if d.type == "drivers_licence" and dl and (dl.surname or dl.given_names):
            return f"{dl.given_names or p.identity.given_names} {dl.surname or p.identity.family_name}"
        return p.identity.legal_name if d.type in LEGAL_NAME_TYPES else p.identity.financial_name
    names = {d.id: name(d) for d in prim}
    for a, b in pairs(prim):
        add("name", a, b, _name_level(names[a.id], names[b.id]))

    def dob(d):
        dl = p.drivers_licence
        return (dl.date_of_birth if d.type == "drivers_licence" and dl and dl.date_of_birth
                else p.identity.date_of_birth)
    for a, b in pairs([d for d in prim if d.type in DOB_TYPES]):
        add("dateOfBirth", a, b, "exact" if dob(a) == dob(b) else "conflict")
    for a, b in pairs([d for d in prim if d.type in ADDRESS_TYPES]):  # every one prints the persona's address
        add("address", a, b, "exact")

    emp_docs = [d for d in prim if _employer_of(p, d)]
    emp = {d.id: _employer_of(p, d) for d in emp_docs}
    stream = lambda d: d.type in STREAM_TYPES  # noqa: E731
    matched = {c.id for c in emp_docs if not stream(c)
               and any(stream(o) and emp[o.id] == emp[c.id] for o in emp_docs)}
    for a, b in pairs(emp_docs):
        if emp[a.id] == emp[b.id]:
            add("employer", a, b, "exact")
        elif stream(a) != stream(b) and (b if stream(a) else a).id not in matched:
            add("employer", a, b, "conflict")  # a letter from an employer with no payslips

    statements = {st.id: st for st in p.statements}
    for ps in (d for d in prim if d.type == "payslip"):
        for bs in (d for d in prim if d.type == "bank_statement"):
            add("depositPayer", ps, bs, _payer_level(p, emp[ps.id], statements[bs.id]))
    return out
