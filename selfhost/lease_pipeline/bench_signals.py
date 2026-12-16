"""Stages 5 and 6 over the shared fixtures (ADR-007 7b/7c): run stages 2-3-5 on every document of a persona or
variant, and stages 4-6 on its primary documents.

Input per fixture base: the contract Documents (expected/documents.json, i.e. what stage 0 admit produces, incl.
pdfMeta) and the Fields stages 2-3 read from each document (text layer for PDFs; photos abstain until OCR lands).
`fired(base)` is the set of rule ids that fired: the B8 done-when compares it with the variant's expectedSignals.
Stage 6 runs on the primary documents only (photo variants are other captures of the same ID, not extra documents,
as in stage 4's fixture tests), with stage 4's Comparisons. `run_js` / `run_cross_js` run js/pipeline/
per-doc-signals.js / cross-doc-signals.js on the same input for the parity tests.
"""
from __future__ import annotations

import json
from pathlib import Path

from .bench_extract import FIXTURES, REPO, bases, node
from .contract import Comparison, Document, Field, Signal
from .ocr import ocr_path
from .stages import cross_doc_signals, extract, normalize, per_doc_signals, resolve
from .textlayer import textlayer_path

PER_DOC_RULES = tuple(r.rule_id for r in per_doc_signals.DEFAULT_RULES)
CROSS_DOC_RULES = tuple(r.rule_id for r in cross_doc_signals.DEFAULT_RULES)
SCORED_CROSS_DOC_RULES = tuple(r.rule_id for r in cross_doc_signals.DEFAULT_RULES if not r.info)
JS_CLI = REPO / "tests" / "pipeline-signals-cli.js"
JS_CROSS_CLI = REPO / "tests" / "pipeline-cross-signals-cli.js"


def _load(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def inputs(base: Path) -> tuple[list[Document], list[Field]]:
    docs = [Document.model_validate(d) for d in _load(base / "expected" / "documents.json")]
    paths = {m["id"]: m["path"] for m in _load(base / "manifest.json")["documents"]}
    fields: list[Field] = []
    for d in docs:
        layer = code = None
        if paths[d.id].endswith(".pdf"):
            layer = _load((base / textlayer_path(paths[d.id])).resolve())
        elif (cp := (base / ocr_path(paths[d.id], "barcode")).resolve()).exists():
            code = _load(cp)  # B6d: a licence back's decoded PDF417 (photos are otherwise not read here)
        fields += normalize.run(extract.run(d, textlayer=layer, barcode=code), [d])
    return docs, fields


def cross_inputs(base: Path) -> tuple[list[Document], list[Field], list[Comparison]]:
    """Primary documents, their Fields, and stage 4's Comparisons over them."""
    docs, fields = inputs(base)
    roles = {m["id"]: m.get("role", "primary") for m in _load(base / "manifest.json")["documents"]}
    prim = [d for d in docs if roles[d.id] == "primary"]
    keep = {d.id for d in prim}
    pf = [f for f in fields if f.doc_id in keep]
    return prim, pf, resolve.run(prim, pf)


def run_cross(base: Path) -> list[Signal]:
    return cross_doc_signals.run(*cross_inputs(base))


def run(base: Path) -> list[Signal]:
    docs, fields = inputs(base)
    return per_doc_signals.run(docs, fields)


def fired(signals: list[Signal]) -> set[str]:
    return {s.rule_id for s in signals if s.status == "fired"}


def all_bases(root: Path = FIXTURES) -> list[Path]:
    return bases(root)


def run_js(jobs: dict[str, tuple[list[Document], list[Field]]]) -> dict[str, list[dict]]:
    """Signals from js/pipeline/per-doc-signals.js for each job (key -> (docs, fields)), via node."""
    import subprocess
    payload = [{"key": k, "docs": [d.model_dump(mode="json", by_alias=True) for d in docs],
                "fields": [f.model_dump(mode="json", by_alias=True) for f in fields]}
               for k, (docs, fields) in jobs.items()]
    r = subprocess.run([node() or "node", str(JS_CLI)], input=json.dumps(payload), capture_output=True, text=True,
                       check=True, encoding="utf-8")
    return json.loads(r.stdout)


def run_cross_js(jobs: dict[str, tuple[list[Document], list[Field], list[Comparison]]]) -> dict[str, list[dict]]:
    """Signals from js/pipeline/cross-doc-signals.js for each job (key -> (docs, fields, comparisons)), via node."""
    import subprocess
    dump = lambda xs: [x.model_dump(mode="json", by_alias=True) for x in xs]  # noqa: E731
    payload = [{"key": k, "docs": dump(docs), "fields": dump(fields), "comparisons": dump(comps)}
               for k, (docs, fields, comps) in jobs.items()]
    r = subprocess.run([node() or "node", str(JS_CROSS_CLI)], input=json.dumps(payload), capture_output=True,
                       text=True, check=True, encoding="utf-8")
    return json.loads(r.stdout)
