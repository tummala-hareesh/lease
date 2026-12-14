"""PDF file rules, from Document.pdfMeta (stage 0 admit). Mirrored in js/pipeline/per-doc-signals.js.

Photos and images have no PDF structure: both rules abstain ("ask for the original PDF", ADR-003 (c)).

D-PDF-01 edited after creation (5 / 2 points, ADR-004): an incremental update (more than one revision) is 5 points;
a single revision whose ModDate is more than 24 hours after CreationDate is 2 points. Digitally signed PDFs are
exempt: a signature is itself an incremental update. Known false positives: linearized files (two %%EOF markers),
form filling, re-saves by mail clients.

D-PDF-02 content dated after the PDF was created (3 points): the document's own date (statement period end, letter
date, ID issue date) is more than 1 day after the CreationDate's local date. Payslips use the pay date with 7 days of
slack, because payroll systems publish pay advices ahead of payday. Re-downloads give a later CreationDate, which
is normal and does not fire.
"""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone

from ..contract import Document, Evidence, Field, Signal
from .common import Rule, ev, field, text

_DT = re.compile(r"^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:([+-])(\d{2}):(\d{2}))?$")
_ISO = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
NOT_A_PDF = "Photo or image: there is no PDF file to check. Ask for the original PDF."


def epoch(s) -> int | None:
    """ISO 8601 date-time from pdfMeta -> seconds since 1970 (no offset = UTC); None if not one."""
    m = _DT.match(s) if isinstance(s, str) else None
    if not m:
        return None
    y, mo, d, h, mi, sec = (int(x) for x in m.group(1, 2, 3, 4, 5, 6))
    try:
        t = datetime(y, mo, d, h, mi, sec, tzinfo=timezone.utc)
    except ValueError:
        return None
    off = 0 if m.group(7) is None else (1 if m.group(7) == "+" else -1) * (int(m.group(8)) * 3600 + int(m.group(9)) * 60)
    return int(t.timestamp()) - off


def day(s) -> date | None:
    m = _ISO.match(s[:10]) if isinstance(s, str) else None
    if not m:
        return None
    try:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None


class _PdfRule(Rule):
    def meta(self, doc: Document) -> dict | None:
        return doc.pdf_meta if doc.source != "image" and doc.pdf_meta else None


class EditedAfterCreationRule(_PdfRule):
    rule_id, rule_version, points = "D-PDF-01", "1", 5
    points_mod_date = 2
    title = "PDF was edited after it was created"
    question = "Can you send the file exactly as you downloaded it from the issuer?"

    def evaluate(self, doc: Document, fields: list[Field]) -> Signal | None:
        m = self.meta(doc)
        if m is None:
            return self.abstain(doc, NOT_A_PDF)
        if m.get("signed") is True:
            return self.passed([Evidence(doc_id=doc.id, text="Digitally signed: a signature adds a revision, so "
                                                             "revisions are expected.")])
        revisions = m.get("revisions")
        created, modified = epoch(m.get("creationDate")), epoch(m.get("modDate"))
        if isinstance(revisions, int) and not isinstance(revisions, bool) and revisions >= 2:
            return self.fired([Evidence(doc_id=doc.id, text=f"{revisions} revisions: content was added after the "
                                        f"file was first saved (producer: {m.get('producer') or 'not recorded'}; "
                                        f"modified {m.get('modDate') or 'not recorded'})")])
        if created is not None and modified is not None and modified - created > 24 * 3600:
            return self.fired([Evidence(doc_id=doc.id, text=f"Created {m.get('creationDate')}, modified "
                                                            f"{m.get('modDate')}")], self.points_mod_date)
        if not isinstance(revisions, int) and (created is None or modified is None):
            return self.abstain(doc, "The PDF's revision count and dates could not be read.")
        return self.passed([Evidence(doc_id=doc.id, text="One revision; not modified after it was created.")])


# document type -> (field, label, days of slack)
CONTENT_DATE = {
    "payslip": ("payDate", "pay date", 7),
    "bank_statement": ("periodEnd", "statement period end", 1),
    "employment_letter": ("letterDate", "letter date", 1),
    "passport": ("issueDate", "issue date", 1),
    "drivers_licence": ("issueDate", "issue date", 1),
}


class ContentAfterCreationRule(_PdfRule):
    rule_id, rule_version, points = "D-PDF-02", "1", 3
    title = "Document content is dated after the PDF was created"
    question = "Can you send the file exactly as you downloaded it from the issuer?"

    def evaluate(self, doc: Document, fields: list[Field]) -> Signal | None:
        spec = CONTENT_DATE.get(doc.type)
        if spec is None:
            return None
        name, label, slack = spec
        m = self.meta(doc)
        if m is None:
            return self.abstain(doc, NOT_A_PDF)
        created = day(m.get("creationDate"))
        if created is None:
            return self.abstain(doc, "The PDF has no creation date.")
        cf = field(fields, doc.id, name)
        content = day(text(cf)) if text(cf) and _ISO.match(text(cf)) else None
        if content is None:
            return self.abstain(doc, f"The {label} could not be read.")
        if content - created > timedelta(days=slack):
            return self.fired([ev(doc.id, cf, f"{label[0].upper() + label[1:]} {content.isoformat()}; the PDF was "
                                              f"created {m.get('creationDate')}")])
        return self.passed([Evidence(doc_id=doc.id, text=f"{label[0].upper() + label[1:]} {content.isoformat()}; "
                                                         f"PDF created {created.isoformat()}.")])
