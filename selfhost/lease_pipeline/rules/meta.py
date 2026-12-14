"""PDF metadata across documents from different issuers (research 04 §3.10, research 01 S37). Mirrored in
js/pipeline/cross-doc-signals.js.

Only issuer documents count: payslips, bank statements, employment letters, T4s, notices of assessment and credit
reports, as PDF files with a text layer. ID copies are made by the applicant (a scan or a photo), so their file
metadata says nothing about the issuer. Issuers: employer documents (payslip, letter, T4), the bank, the CRA, the
credit bureau. Two employer documents are from different employers when stage 4 found their employer names in
conflict, or left the pair out (two jobs); two statements are from different banks when the institution names
conflict. Anything unread counts as the same issuer (no finding without evidence).

X-META-01 same editing tool within 24 hours across issuers (3 points, M-H): both files name the same producer (or
creator, when there is no producer), that tool is a PDF / graphics editor or a word processor (the lists of
js/doc-authenticity.js, plus any producer named "... Editor"), and their creation or modification times are within 24
hours. Browser "print to PDF" and scanner apps do not count (X-META-03 notes them). A word processor shared with an
employment letter does not count: letters are normally typed. FP: an applicant re-saving every file in one editor
(still worth asking for the originals).

X-META-02 identical font subsets across issuers (3 points, H): pdfMeta.fontSubsets (stage 0 reads the embedded subset
font names, e.g. "ABCDEF+Arial-BoldMT") shared by documents from different issuers whose files name different
software. Many tools number their subsets in a fixed sequence, so files made by the same software share names
legitimately; those pairs are left to X-META-01, and so are two browser printouts. FP: two issuers whose different
software happen to use the same subset naming and font.

X-META-03 all issuer documents are photos, scans or printed to PDF: info only, 0 points (ADR-004 "Info only";
ADR-003 (c): ask for the original files, never treat it as a finding).
"""
from __future__ import annotations

import re

from ..contract import Comparison, Document, Field, Signal
from ..stages.resolve import compare_employers
from .cross_common import CrossRule, by_doc, label, level, note, plural, txt
from .pdf import epoch

META_TYPES = ("payslip", "bank_statement", "employment_letter", "t4", "notice_of_assessment", "credit_report")
FAMILY = {"payslip": "employer", "employment_letter": "employer", "t4": "employer", "bank_statement": "bank",
          "notice_of_assessment": "cra", "credit_report": "bureau"}
EDIT_TOOLS = re.compile(r"photoshop|illustrator|acrobat pro|acrobat\s*(?:\d|dc|x)|canva|sejda|ilovepdf|smallpdf|"
                        r"pdfescape|pdf-?xchange|foxit|nitro|pdffiller|pdfelement|wondershare|master ?pdf|soda ?pdf|"
                        r"gimp|inkscape|affinity|pdf24|pdfcandy|docfly|lightpdf|\beditor\b", re.I)
DESIGN_TOOLS = re.compile(r"microsoft.{0,12}word|libreoffice|openoffice|writer|apple pages|google docs", re.I)
PRINT_TOOLS = re.compile(r"skia/pdf|quartz pdfcontext|microsoft: print to pdf|print to pdf|chrome|webkit", re.I)
DAY = 24 * 3600


def issuer_docs(docs: list[Document]) -> list[Document]:
    return [d for d in docs if d.type in META_TYPES]


def pdf_files(docs: list[Document]) -> list[Document]:
    return [d for d in issuer_docs(docs) if d.source == "pdf_text" and d.pdf_meta]


def different_issuers(a: Document, b: Document, fs, comparisons: list[Comparison]) -> bool:
    fa, fb = FAMILY[a.type], FAMILY[b.type]
    if fa != fb:
        return True
    if fa == "employer":
        lv = level(comparisons, "employer", a.id, b.id)
        return lv is None or lv == "conflict"  # stage 4 leaves out conflicts between two jobs' payslips
    if fa == "bank":
        ia, ib = txt(fs.get(a.id, {}).get("institution")), txt(fs.get(b.id, {}).get("institution"))
        return ia is not None and ib is not None and compare_employers(ia, ib) == "conflict"
    return False


def tool(doc: Document) -> tuple[str | None, str]:
    """(edit | design | print | None, the software's name as the file gives it: producer, else creator)."""
    m = doc.pdf_meta or {}
    creator, producer = str(m.get("creator") or ""), str(m.get("producer") or "")
    both = f"{creator} {producer}"
    kind = ("edit" if EDIT_TOOLS.search(both) else "design" if DESIGN_TOOLS.search(both)
            else "print" if PRINT_TOOLS.search(both) else None)
    return kind, " ".join((producer or creator).split())


def _times(doc: Document) -> list[int]:
    m = doc.pdf_meta or {}
    return [t for t in (epoch(m.get("creationDate")), epoch(m.get("modDate"))) if t is not None]


def _pairs(xs: list[Document]):
    return [(xs[i], xs[j]) for i in range(len(xs)) for j in range(i + 1, len(xs))]


class SameToolRule(CrossRule):
    rule_id, rule_version, points = "X-META-01", "1", 3
    title = "Documents from different issuers made with the same editing tool within 24 hours"
    question = "Can you send the files exactly as you downloaded them from each issuer?"

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        if not issuer_docs(docs):
            return None
        fs = by_doc(fields)
        files = pdf_files(docs)
        pairs = [(a, b) for a, b in _pairs(files) if different_issuers(a, b, fs, comparisons)]
        if not pairs:
            first = (files or issuer_docs(docs))[0]
            return self.abstain_at(first.id, "Needs PDF files from at least two different issuers to compare.")
        flagged: set[str] = set()
        for a, b in pairs:
            (ka, ta), (kb, tb) = tool(a), tool(b)
            if ka not in ("edit", "design") or kb not in ("edit", "design") or not ta or ta.lower() != tb.lower():
                continue
            if "design" in (ka, kb) and "employment_letter" in (a.type, b.type):
                continue  # letters are normally typed in a word processor
            near = [abs(x - y) for x in _times(a) for y in _times(b)]
            if near and min(near) <= DAY:
                flagged |= {a.id, b.id}
        if not flagged:
            return self.passed([note(files[0].id, f"No editing tool is shared by documents from different issuers "
                                                  f"within 24 hours ({plural(len(pairs), 'pair')} of files "
                                                  f"compared).")])
        out = []
        for d in (d for d in docs if d.id in flagged):
            m = d.pdf_meta or {}
            mod = f", modified {m.get('modDate')}" if m.get("modDate") and m.get("modDate") != m.get("creationDate") \
                else ""
            out.append(note(d.id, f"The {label(d, fs.get(d.id, {}))} was made with {tool(d)[1]}, created "
                                  f"{m.get('creationDate') or 'at an unknown time'}{mod}"))
        return self.fired(out)


class SharedFontSubsetsRule(CrossRule):
    rule_id, rule_version, points, precision = "X-META-02", "1", 3, "H"
    title = "Documents from different issuers share identical font subsets"
    question = "Can you send the files exactly as you downloaded them from each issuer?"

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        if not issuer_docs(docs):
            return None
        fs = by_doc(fields)
        files = [d for d in pdf_files(docs) if _subsets(d)]
        pairs = [(a, b) for a, b in _pairs(files) if different_issuers(a, b, fs, comparisons)]
        if not pairs:
            return self.abstain_at((files or issuer_docs(docs))[0].id,
                                   "Fewer than two documents from different issuers embed font subsets: nothing to "
                                   "compare.")
        out, compared = [], 0
        for a, b in pairs:
            (ka, ta), (kb, tb) = tool(a), tool(b)
            if (ta and ta.lower() == tb.lower()) or (ka == "print" and kb == "print"):
                continue  # the same software numbers its subsets the same way: X-META-01's case
            compared += 1
            shared = sorted(_subsets(a) & _subsets(b))
            if shared:
                la, lb = label(a, fs.get(a.id, {})), label(b, fs.get(b.id, {}))
                names = ", ".join(shared[:3]) + (f" and {len(shared) - 3} more" if len(shared) > 3 else "")
                text = f"The {la} and the {lb} embed the same font subsets ({names}), while their files name different " \
                       f"software ({ta or 'not recorded'}; {tb or 'not recorded'})"
                out += [note(a.id, text), note(b.id, text)]
        if out:
            return self.fired(out)
        if not compared:
            return self.abstain_at(files[0].id, "The documents from different issuers that embed font subsets name the "
                                                "same software, so identical subset names are expected.")
        return self.passed([note(files[0].id, f"No font subset is shared by documents from different issuers "
                                              f"({plural(compared, 'pair')} of files compared).")])


def _subsets(doc: Document) -> set[str]:
    v = (doc.pdf_meta or {}).get("fontSubsets")
    return set(v.split()) if isinstance(v, str) else set()


class CopiesOnlyRule(CrossRule):
    rule_id, rule_version, points, info = "X-META-03", "1", 0, True
    title = "All financial documents are photos, scans or printed to PDF"
    question = "Can you send the files as you downloaded them from each issuer (bank, employer, payroll portal)?"

    def evaluate(self, docs: list[Document], fields: list[Field], comparisons: list[Comparison]) -> Signal | None:
        fin = issuer_docs(docs)
        if not fin:
            return None
        counts = {"photo": 0, "scan": 0, "print": 0}
        originals = 0
        for d in fin:
            if d.source == "image":
                counts["photo"] += 1
            elif d.source == "pdf_scan":
                counts["scan"] += 1
            elif d.pdf_meta and tool(d)[0] == "print":
                counts["print"] += 1
            else:
                originals += 1
        if originals:
            return self.passed([note(fin[0].id, f"PDF files that are not photos, scans or printouts: {originals} of "
                                                f"{plural(len(fin), 'financial document')}.")])
        parts = [plural(n, w) for w, n in (("photo", counts["photo"]), ("scan", counts["scan"]),
                                            ("printout", counts["print"])) if n]
        return self.fired([note(fin[0].id, f"All {plural(len(fin), 'financial document')} are copies "
                                           f"({', '.join(parts)}): file checks are limited. You can ask for the files "
                                           f"as downloaded from each issuer.")], 0)
