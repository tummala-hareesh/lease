"""Identity across documents, from stage 4's name and date-of-birth Comparisons. Mirrored in
js/pipeline/cross-doc-signals.js.

ID documents are passports, Ontario driver's licences and PR cards (credit reports join once their extractor is
ported). Agreement levels are stage 4's (B7): exact, equivalent and compatible (initials, nickname, middle name on one
side, MRZ truncation, transliteration) agree; partial is "some agreement" (possible name change); conflict is nothing
in common; unknown = not read, never counted against anyone.

X-ID-02 date of birth differs between IDs (5 points, H; research 04 §3.1, the Mississauga two-licences case): a
`conflict` between two IDs whose names do not conflict (two different people's IDs are X-ID-01's finding). A
day/month swap (`partial`: an ambiguous printed format) is 1 point, "check". FP: OCR digit errors (the passport's MRZ
check digit anchors its date).

X-ID-01 name conflict between IDs (4 points, M): `conflict` only; partial passes. FP: legal name change,
transliteration, OCR on a low-resolution photo.

X-ID-04 ID name vs financial documents (3 conflict / 1 partial, M): a financial document (payslip, bank statement,
employment letter, T4, notice of assessment, credit report) whose name matches NONE of the ID documents, using the
best level against any ID. Conflict 3 points, partial (e.g. maiden name on the bank account) 1 point. FP: joint
accounts (stage 4 reads each holder), a spouse's document sent by mistake, preferred names not in the nickname table.
"""
from __future__ import annotations

from ..contract import Comparison, Document, Field, Signal
from .cross_common import (FINANCIAL_TYPES, ID_TYPES, CrossRule, best, by_doc, ev, label, level, name_of, note,
                           plural, value_of)


def _ids(docs: list[Document]) -> list[Document]:
    return [d for d in docs if d.type in ID_TYPES]


def _pairs(xs: list[Document]) -> list[tuple[Document, Document]]:
    return [(xs[i], xs[j]) for i in range(len(xs)) for j in range(i + 1, len(xs))]


class IdDateOfBirthRule(CrossRule):
    rule_id, rule_version, points, precision = "X-ID-02", "1", 5, "H"
    points_swapped = 1
    title = "Date of birth differs between ID documents"
    question = "Can you show us the original ID documents?"

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        ids = _ids(docs)
        if not ids:
            return None
        if len(ids) < 2:
            return self.abstain_at(ids[0].id, "Only one ID document: there is no second date of birth to compare.")
        fs = by_doc(fields)
        flagged, compared = [], set()
        for a, b in _pairs(ids):
            lv = level(comparisons, "dateOfBirth", a.id, b.id) or "unknown"
            if lv == "unknown" or level(comparisons, "name", a.id, b.id) == "conflict":
                continue  # not read, or two different people's IDs (X-ID-01)
            compared |= {a.id, b.id}
            if lv in ("conflict", "partial"):
                flagged.append((a, b, lv))
        if not compared:
            return self.abstain_at(ids[0].id, "The dates of birth could not be read on two ID documents.")
        if not flagged:  # counts the IDs whose date was read and compared (photos not read yet are not counted)
            return self.passed([note(ids[0].id, f"The date of birth agrees on {plural(len(compared), 'ID document')}.")])
        out, seen = [], set()
        for a, b, lv in flagged:
            for d in (a, b):
                if d.id not in seen:
                    seen.add(d.id)
                    v, f = value_of(fs.get(d.id, {}), "dateOfBirth")
                    out.append(ev(d.id, f, f"Date of birth on the {label(d, fs.get(d.id, {}))}: {v}"))
        if all(lv == "partial" for _, _, lv in flagged):
            out.append(note(flagged[0][0].id, "Day and month are swapped between the documents: this can be a "
                                              "different date format, worth a check."))
            return self.fired(out, self.points_swapped)
        return self.fired(out)


class IdNameRule(CrossRule):
    rule_id, rule_version, points = "X-ID-01", "1", 4
    title = "Names differ between ID documents"
    question = "Can you explain the difference in the name on your ID documents?"

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        ids = _ids(docs)
        if not ids:
            return None
        if len(ids) < 2:
            return self.abstain_at(ids[0].id, "Only one ID document: there is no second name to compare.")
        fs = by_doc(fields)
        conflicts, compared = [], set()
        for a, b in _pairs(ids):
            lv = level(comparisons, "name", a.id, b.id) or "unknown"
            if lv == "unknown":
                continue
            compared |= {a.id, b.id}
            if lv == "conflict":
                conflicts.append((a, b))
        if not compared:
            return self.abstain_at(ids[0].id, "The names could not be read on two ID documents.")
        if not conflicts:  # counts the IDs whose name was read and compared
            return self.passed([note(ids[0].id, f"The name agrees on {plural(len(compared), 'ID document')}.")])
        out, seen = [], set()
        for a, b in conflicts:
            for d in (a, b):
                if d.id not in seen:
                    seen.add(d.id)
                    v, f = name_of(fs.get(d.id, {}))
                    out.append(ev(d.id, f, f"Name on the {label(d, fs.get(d.id, {}))}: {v}"))
        return self.fired(out)


class IdFinancialNameRule(CrossRule):
    rule_id, rule_version, points = "X-ID-04", "1", 3
    points_partial = 1
    title = "Name on ID differs from the name on financial documents"
    question = "Can you explain the difference between the name on your ID and on these documents?"

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        ids = _ids(docs)
        fin = [d for d in docs if d.type in FINANCIAL_TYPES]
        if not ids or not fin:
            return None
        fs = by_doc(fields)
        flagged, compared = [], 0
        for d in fin:
            lv = best([level(comparisons, "name", d.id, i.id) or "unknown" for i in ids])
            if lv == "unknown":
                continue
            compared += 1
            if lv in ("conflict", "partial"):
                flagged.append((d, lv))
        if not compared:
            return self.abstain_at(fin[0].id, "The names could not be read on the ID and financial documents.")
        if not flagged:
            return self.passed([note(fin[0].id, f"The name on {plural(compared, 'financial document')} matches the "
                                                f"ID documents.")])
        out = []
        for d, lv in flagged:
            v, f = name_of(fs.get(d.id, {}))
            what = "matches none of the ID documents" if lv == "conflict" else \
                "only partly matches the ID documents (for example a previous or married name)"
            out.append(ev(d.id, f, f"Name on the {label(d, fs.get(d.id, {}))}: {v}; it {what}"))
        for i in ids:
            v, f = name_of(fs.get(i.id, {}))
            if v:
                out.append(ev(i.id, f, f"Name on the {label(i, fs.get(i.id, {}))}: {v}"))
        conflict = any(lv == "conflict" for _, lv in flagged)
        return self.fired(out, self.points if conflict else self.points_partial)
