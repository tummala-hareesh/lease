"""Stage 5 over the shared fixtures (ADR-007 7b/7c): run stages 2-3-5 on every document of a persona or variant.

Input per fixture base: the contract Documents (expected/documents.json, i.e. what stage 0 admit produces, incl.
pdfMeta) and the Fields stages 2-3 read from each document (text layer for PDFs; photos abstain until OCR lands).
`fired(base)` is the set of per-document rule ids that fired on any document: the B8 done-when compares it with the
variant's expectedSignals. `run_js` runs js/pipeline/per-doc-signals.js on the same input for the parity test.
"""
from __future__ import annotations

import json
from pathlib import Path

from .bench_extract import FIXTURES, REPO, bases, node
from .contract import Document, Field, Signal
from .stages import extract, normalize, per_doc_signals
from .textlayer import textlayer_path

PER_DOC_RULES = tuple(r.rule_id for r in per_doc_signals.DEFAULT_RULES)
JS_CLI = REPO / "tests" / "pipeline-signals-cli.js"


def _load(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def inputs(base: Path) -> tuple[list[Document], list[Field]]:
    docs = [Document.model_validate(d) for d in _load(base / "expected" / "documents.json")]
    paths = {m["id"]: m["path"] for m in _load(base / "manifest.json")["documents"]}
    fields: list[Field] = []
    for d in docs:
        layer = None
        if paths[d.id].endswith(".pdf"):
            layer = _load((base / textlayer_path(paths[d.id])).resolve())
        fields += normalize.run(extract.run(d, textlayer=layer), [d])
    return docs, fields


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
