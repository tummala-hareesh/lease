"""Render personas and variants into the shared fixtures/ tree (ADR-007 7a) and check it is current.

    fixtures/personas/<id>/persona.json            ground truth (Persona)
                          /manifest.json           documents: id, type, template, role, path
                          /docs/*.pdf|*.jpg        rendered documents and photo variants
                          /expected/documents.json contract Documents (sha256, pdfMeta)
                          /expected/fields.json    contract Fields (what a perfect extractor reads, with bboxes)
                          /expected/signals.json   contract Signals (nothing fires on a clean persona)
                          /expected/comparisons.json contract Comparisons (stage 4 Resolve ground truth, B7)
                          /textlayer/<doc>.json    text-layer dump of each PDF (B5; read by node --test)
    fixtures/variants/<persona>--<operator>/variant.json + persona.json + manifest.json + docs/ (changed documents
                          only; unchanged ones point into ../../personas/<id>/docs) + expected/
"""
from __future__ import annotations

import copy
import filecmp
import hashlib
import json
import tempfile
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

from ..contract import Document, Evidence, Field
from ..extractors import aamva
from ..stages.admit import font_subsets
from . import catalogue, dl_back, financial, ids, resolve_truth, taxcredit, textlayer
from .pdfkit import Meta
from .persona import Persona, seed_personas

REPO = Path(__file__).resolve().parents[3]
FIXTURES = REPO / "fixtures"
_ID_CACHE: dict[tuple, list] = {}


def clear_cache() -> None:
    _ID_CACHE.clear()


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def dumps(obj) -> bytes:
    return (json.dumps(obj, indent=2, ensure_ascii=False) + "\n").encode("utf-8")


@dataclass
class Doc:
    id: str
    type: str
    template: str
    path: str
    data: bytes
    fields: list[Field]
    pages: int | None
    pdf_meta: dict | None
    role: str = "primary"
    of: str | None = None
    degradation: str | None = None

    @property
    def source(self) -> str:
        return "pdf_text" if self.path.endswith(".pdf") else "image"

    def manifest(self, path: str | None = None) -> dict:
        m = {"id": self.id, "type": self.type, "template": self.template, "role": self.role,
             "path": path or self.path}
        if self.of:
            m["of"] = self.of
        if self.degradation:
            m["degradation"] = self.degradation
        return m

    def document(self) -> Document:
        return Document(id=self.id, type=self.type, type_confidence=1.0, source=self.source,
                        sha256=sha256(self.data), pages=self.pages, pdf_meta=self.pdf_meta)


@dataclass
class Options:
    """Rendering hooks used by variants."""
    meta_hook: Callable[[str, Meta], Meta] | None = None  # doc id, default Meta -> Meta
    post: dict[str, Callable[[Doc], Doc]] = field(default_factory=dict)  # doc id -> byte-level operator


def _pdf_doc(pdf, type_: str, template: str) -> Doc:
    data = pdf.finish()
    meta = pdf.meta.pdf_meta(template=template)
    if subsets := font_subsets(data):  # what stage 0 admit reads from the bytes (X-META-02)
        meta["fontSubsets"] = subsets
    return Doc(pdf.doc_id, type_, template, f"docs/{pdf.doc_id}.pdf", data, pdf.fields, pdf.page, meta)


def render_docs(p: Persona, opts: Options | None = None) -> list[Doc]:
    opts = opts or Options()
    hook = opts.meta_hook or (lambda _id, m: m)
    docs: list[Doc] = []

    def id_card(doc_id: str, type_: str, make_card: Callable[[], ids.Card], template: str, issuer: str,
                heading: str, inputs: str) -> None:
        meta = hook(doc_id, ids.scan_meta(p, doc_id, issuer))
        key = (p.id, doc_id, inputs, repr(meta))
        if key not in _ID_CACHE:  # ID images are the slow part; variants rarely change them
            card = make_card()
            pdf = ids.card_pdf(doc_id, card, meta, heading)
            out = [_pdf_doc(pdf, type_, template)]
            for kind, fn in (("tilt", ids.photo_tilt), ("blur", ids.photo_blur)):
                data = fn(card.img, f"{p.id}:{doc_id}")
                out.append(Doc(f"{doc_id}-photo-{kind}", type_, template, f"docs/{doc_id}-photo-{kind}.jpg", data,
                               [], None, None, role="photo_variant", of=doc_id, degradation=kind))
            _ID_CACHE[key] = out
        docs.extend(copy.deepcopy(_ID_CACHE[key]))

    who = p.identity.model_dump_json() + p.address.model_dump_json() + p.as_of.isoformat()
    id_card("passport", "passport", lambda: ids.passport_card(p), p.passport.template,
            f"{p.passport.issuing_state} passport authority (synthetic)", "Passport data page, scanned by applicant",
            who + p.passport.model_dump_json())
    if p.drivers_licence:
        id_card("drivers_licence", "drivers_licence", lambda: ids.licence_card(p), p.drivers_licence.template,
                "Ontario licensing authority (synthetic)", "Driver's licence front, scanned by applicant",
                who + p.drivers_licence.model_dump_json())
        docs.extend(licence_back(p))
    for n, e in enumerate(p.employers, 1):
        for s in p.pay_stubs:
            if s.employer == e.legal_name and s.rendered:
                doc_id = f"payslip-{n}-{s.pay_date.isoformat()}"
                meta = hook(doc_id, financial.payslip_meta(e, s))
                docs.append(_pdf_doc(financial.render_payslip(p, e, s, doc_id, meta), "payslip", e.payslip_template))
    for st in p.statements:
        meta = hook(st.id, financial.statement_meta(p, st))
        docs.append(_pdf_doc(financial.render_statement(p, st, meta), "bank_statement", p.bank.template))
    for e in p.employers:
        if e.letter_template:
            meta = hook("employment_letter", financial.letter_meta(p, e))
            docs.append(_pdf_doc(financial.render_letter(p, e, "employment_letter", meta), "employment_letter",
                                 e.letter_template))
            break  # one letter per persona (from the main employer)
    for doc_id, type_, template, render, meta_of, have in (  # B14
            (f"t4-{p.t4.year}" if p.t4 else "", "t4", "t4-a", taxcredit.render_t4, taxcredit.t4_meta, p.t4),
            (f"notice_of_assessment-{p.notice_of_assessment.year}" if p.notice_of_assessment else "",
             "notice_of_assessment", "noa-a", taxcredit.render_noa, taxcredit.noa_meta, p.notice_of_assessment),
            ("credit_report", "credit_report", "credit-a", taxcredit.render_credit, taxcredit.credit_meta,
             p.credit_report)):
        if have:
            docs.append(_pdf_doc(render(p, doc_id, hook(doc_id, meta_of(p))), type_, template))
    return [opts.post[d.id](d) if d.id in opts.post else d for d in docs]


def licence_back(p: Persona) -> list[Doc]:
    """B6d: a phone photo of the licence back (PDF417, AAMVA) and a tilted one (read only with the rotation sweep)."""
    lic = p.drivers_licence
    assert lic is not None
    key = (p.id, "drivers_licence-back", repr(dl_back.elements(p, lic.barcode)), lic.template)
    if key not in _ID_CACHE:
        img = dl_back.card(p, lic.barcode)
        back = "drivers_licence-back"
        fields = aamva.fields(back, dl_back.payload(p, lic.barcode))
        _ID_CACHE[key] = [
            Doc(back, "drivers_licence", lic.template, f"docs/{back}.jpg", ids.jpeg(img, 85), fields, None, None,
                role="back", of="drivers_licence"),
            Doc(f"{back}-photo-tilt", "drivers_licence", lic.template, f"docs/{back}-photo-tilt.jpg",
                ids.photo_tilt(img, f"{p.id}:{back}"), [], None, None, role="photo_variant", of=back,
                degradation="tilt"),
        ]
    return copy.deepcopy(_ID_CACHE[key])


def clean_statuses(p: Persona, docs: list[Doc]) -> dict[str, str]:
    prim = [d for d in docs if d.role == "primary"]
    types = [d.type for d in prim]
    issuers = {d.pdf_meta["issuer"] for d in prim if d.pdf_meta}
    per_emp: dict[str, int] = {}
    for d in prim:
        if d.type == "payslip":
            emp = next(f.value for f in d.fields if f.name == "employer")
            per_emp[emp] = per_emp.get(emp, 0) + 1
    st = catalogue.applicable(types, issuers=len(issuers), statements=types.count("bank_statement"),
                              payslip_employers=list(per_emp.values()),
                              id_count=sum(t in ("passport", "drivers_licence") for t in types),
                              dl_back=any(d.role == "back" for d in docs))
    if "X-PAY-02" in st and any(e.payroll_provider for e in p.employers):
        st["X-PAY-02"] = "abstained"  # ADR-004: payroll providers abstain
    return st


def _expected(p: Persona, docs: list[Doc], signals) -> dict[str, bytes]:
    return {
        "expected/documents.json": dumps([d.document().model_dump(mode="json", by_alias=True) for d in docs]),
        "expected/fields.json": dumps([f.model_dump(mode="json", by_alias=True) for d in docs for f in d.fields]),
        "expected/signals.json": dumps([s.model_dump(mode="json", by_alias=True) for s in signals]),
        "expected/comparisons.json": dumps([c.model_dump(mode="json", by_alias=True)
                                            for c in resolve_truth.comparisons(p, docs)]),
    }


def _textlayers(docs: list[Doc]) -> dict[str, bytes]:
    return {textlayer.textlayer_path(d.path): dumps(textlayer.dump(d.id, d.data)) for d in docs
            if d.path.endswith(".pdf")}


def _persona_json(p: Persona) -> bytes:
    return dumps(p.model_dump(mode="json", by_alias=True))


def render_persona(p: Persona) -> dict[str, bytes]:
    docs = render_docs(p)
    out = {"persona.json": _persona_json(p),
           "manifest.json": dumps({"persona": p.id, "documents": [d.manifest() for d in docs]})}
    out.update({d.path: d.data for d in docs})
    out.update(_textlayers(docs))
    out.update(_expected(p, docs, catalogue.signals(clean_statuses(p, docs))))
    return out


def render_variant(op_name: str, base_docs: dict[str, list[Doc]] | None = None) -> tuple[str, dict[str, bytes]]:
    from .variants import OPERATORS, apply

    op = OPERATORS[op_name]
    persona, opts, extra = apply(op_name)
    if base_docs is not None and op.persona in base_docs:
        base = base_docs[op.persona]
    else:
        base = render_docs(next(p for p in seed_personas() if p.id == op.persona))
    by_id = {d.id: d for d in base}
    docs = render_docs(persona, opts)
    changed = [d.id for d in docs if d.id not in by_id or by_id[d.id].data != d.data]
    statuses = clean_statuses(persona, docs)
    for rid in op.abstain:
        statuses[rid] = "abstained"
    evidence = {}
    for rid in op.expected:
        statuses[rid] = "fired"
        evidence[rid] = [Evidence(doc_id=c, text=op.description) for c in changed]
    name = f"{op.persona}--{op.name}"
    manifest = [d.manifest() if d.id in changed else d.manifest(f"../../personas/{op.persona}/{by_id[d.id].path}")
                for d in docs]
    meta = {"persona": op.persona, "operator": op.name, "kind": op.kind, "description": op.description,
            "expectedSignals": list(op.expected),
            "mustNotFire": [r for r in catalogue.RULE_IDS if r not in op.expected],
            "changed": changed}
    if op.abstain:
        meta["expectedAbstain"] = list(op.abstain)
    meta.update(extra)
    out = {"variant.json": dumps(meta), "persona.json": _persona_json(persona),
           "manifest.json": dumps({"persona": op.persona, "variant": name, "documents": manifest})}
    out.update({d.path: d.data for d in docs if d.id in changed})
    out.update(_textlayers([d for d in docs if d.id in changed]))
    out.update(_expected(persona, docs, catalogue.signals(statuses, evidence)))
    return name, out


def render_all() -> dict[str, bytes]:
    from .variants import OPERATORS

    files: dict[str, bytes] = {}
    index = {"personas": [], "variants": []}
    base_docs: dict[str, list[Doc]] = {}
    for p in seed_personas():
        base_docs[p.id] = render_docs(p)
        for rel, data in render_persona(p).items():
            files[f"personas/{p.id}/{rel}"] = data
        index["personas"].append({"id": p.id, "label": p.label, "incomeType": p.income_type})
    for op_name in OPERATORS:
        name, out = render_variant(op_name, base_docs)
        for rel, data in out.items():
            files[f"variants/{name}/{rel}"] = data
        index["variants"].append({"id": name, "kind": OPERATORS[op_name].kind})
    files["index.json"] = dumps({
        "description": "Synthetic LEASE fixtures (ADR-007). Every person, employer, bank and number is fictional. "
                       "Regenerate with `make fixtures`; `make fixtures-check` verifies this tree is current.",
        **index})
    return files


# Engine output (OCR layers, decoded barcodes) lives beside the rendered files but is written by its own commands
# (`make ocr-fixtures`, `make barcode-fixtures`): a regeneration keeps it.
ENGINE_DIRS = ("ocr", "barcode")


def _engine(rel: str) -> bool:
    return any(f"/{d}/" in f"/{rel}" for d in ENGINE_DIRS)


def write(root: Path, files: dict[str, bytes]) -> None:
    for sub in ("personas", "variants", "index.json"):
        target = root / sub
        if target.is_dir():
            for f in sorted(target.rglob("*"), reverse=True):
                if f.is_file() and not _engine(str(f.relative_to(root))):
                    f.unlink()
                elif f.is_dir() and not any(f.iterdir()):
                    f.rmdir()
        elif target.exists():
            target.unlink()
    for rel, data in files.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


def generate(root: Path = FIXTURES) -> int:
    files = render_all()
    write(root, files)
    return len(files)


def check(root: Path = FIXTURES) -> list[str]:
    """Differences between the committed tree and a fresh render ([] when current)."""
    clear_cache()
    with tempfile.TemporaryDirectory() as tmp:
        fresh = Path(tmp)
        write(fresh, render_all())
        diffs: list[str] = []

        def walk(base: Path) -> set[str]:
            return {str(p.relative_to(base)) for p in base.rglob("*") if p.is_file()} if base.exists() else set()
        a = {x for x in walk(root) - {"README.md"} if not _engine(x)}  # engine output: ENGINE_DIRS
        b = walk(fresh)
        diffs += [f"missing: {x}" for x in sorted(b - a)]
        diffs += [f"stale extra file: {x}" for x in sorted(a - b)]
        diffs += [f"differs: {x}" for x in sorted(a & b) if not filecmp.cmp(root / x, fresh / x, shallow=False)]
        return diffs
