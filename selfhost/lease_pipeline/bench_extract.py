"""Field-accuracy bench for stages 2-3 over the shared fixtures (ADR-007 7c/7d): tests + `make bench-report`.

A case is one digital-PDF document of a persona or variant: its contract Document (expected/documents.json), its
text layer (textlayer/<id>.json) and the Fields a perfect extractor reads (expected/fields.json). Photo variants are
out of scope for deterministic extraction (they need OCR) and are not cases.

Matching: expected Fields are grouped by name in document order; the i-th expected value of a name is compared
with the i-th extracted value of that name (repeated names such as `deposit`). Values match exactly (numbers
numerically). A bbox matches when either box contains the other (2 pt slack): the ground truth sometimes boxes a
whole sentence and the extractor boxes the amount in it, or the other way round.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from .contract import Document, Field
from .stages import extract, normalize
from .fixtures_gen.textlayer import textlayer_path as path_for

REPO = Path(__file__).resolve().parents[2]
FIXTURES = REPO / "fixtures"
DOC_TYPES = ("payslip", "bank_statement", "passport", "employment_letter", "drivers_licence")


@dataclass
class Case:
    base: Path
    doc: Document
    manifest: dict
    expected: list[dict]

    @property
    def id(self) -> str:
        return f"{self.base.name}/{self.doc.id}"

    @property
    def layer_path(self) -> Path:
        return (self.base / path_for(self.manifest["path"])).resolve()

    def layer(self) -> dict:
        return json.loads(self.layer_path.read_text(encoding="utf-8"))


def _load(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def bases(root: Path = FIXTURES) -> list[Path]:
    return [d for kind in ("personas", "variants") for d in sorted((root / kind).iterdir()) if d.is_dir()]


def cases(doc_type: str | None = None, root: Path = FIXTURES) -> list[Case]:
    out = []
    for base in bases(root):
        docs = {d["id"]: Document.model_validate(d) for d in _load(base / "expected" / "documents.json")}
        fields = _load(base / "expected" / "fields.json")
        for m in _load(base / "manifest.json")["documents"]:
            if not m["path"].endswith(".pdf") or (doc_type and m["type"] != doc_type):
                continue
            out.append(Case(base, docs[m["id"]], m, [f for f in fields if f["docId"] == m["id"]]))
    return out


def run_case(case: Case) -> list[Field]:
    return normalize.run(extract.run(case.doc, textlayer=case.layer()), [case.doc])


def values_equal(a, b) -> bool:
    if isinstance(a, bool) or isinstance(b, bool):
        return a is b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return round(float(a), 2) == round(float(b), 2)
    return a == b


def bbox_ok(exp, got, slack: float = 2.0) -> bool:
    if exp is None:
        return True
    if got is None:
        return False

    def inside(a, b):
        return a[0] >= b[0] - slack and a[1] >= b[1] - slack and a[2] <= b[2] + slack and a[3] <= b[3] + slack
    return inside(exp, got) or inside(got, exp)


# Ground-truth values no deterministic reader can produce from the document, with the reason. Excluded from the
# tests' zero-miss assertion, still counted (and listed) as misses by `make bench-report`.
KNOWN_LIMITS: dict[tuple[str, str], str] = {
    ("p04/passport", "surname"): "printed in capitals (MACPHERSON): the 'MacPherson' casing is not on the document",
    ("p04/drivers_licence", "name"): "printed in capitals (MACPHERSON, ROBERT JAMES): casing not on the document",
}


# Fields whose bbox cannot match: the shared text layer (fixtures_gen/textlayer.py, pypdf + standard-14 metrics)
# ignores the horizontal scaling (Tz) of the invisible OCR-style layer on scanned IDs, so those widths are short.
BBOX_LIMITS: dict[tuple[str, str], str] = {
    ("passport", "mrz"): "MRZ is horizontally scaled invisible text; the shared text layer ignores Tz, so x1 is short",
    ("drivers_licence", "address"): "two scaled invisible lines (Tz ignored, x1 short) vs a ground-truth box of the "
                                    "first line only, so neither box contains the other",
}


def bbox_limit(doc_type: str, name: str) -> str | None:
    return BBOX_LIMITS.get((doc_type, name))


def known_limit(case_id: str, name: str) -> str | None:
    persona_doc = case_id.split("--", 1)[0] + "/" + case_id.split("/", 1)[1] if "--" in case_id else case_id
    return KNOWN_LIMITS.get((case_id, name)) or KNOWN_LIMITS.get((persona_doc, name))


@dataclass
class Result:
    name: str
    index: int
    expected: object
    got: object
    value_ok: bool
    bbox_ok: bool


def compare(expected: list[dict], got: list[Field] | list[dict]) -> list[Result]:
    rows = [g.model_dump(mode="json", by_alias=True) if isinstance(g, Field) else g for g in got]
    by_name: dict[str, list[dict]] = {}
    for g in rows:
        by_name.setdefault(g["name"], []).append(g)
    seen: dict[str, int] = {}
    out = []
    for e in expected:
        i = seen.get(e["name"], 0)
        seen[e["name"]] = i + 1
        g = by_name.get(e["name"], [])
        g = g[i] if i < len(g) else None
        out.append(Result(e["name"], i, e["value"], None if g is None else g["value"],
                          g is not None and values_equal(e["value"], g["value"]),
                          g is not None and (e.get("page") is None or e["page"] == g["page"])
                          and bbox_ok(e.get("bbox"), g["bbox"])))
    return out


def misses(case: Case, got: list[Field] | list[dict] | None = None) -> list[str]:
    """Misses other than the documented KNOWN_LIMITS (a known-limit field must still have the right bbox)."""
    got = run_case(case) if got is None else got
    return [f"{r.name}[{r.index}]: expected {r.expected!r}, got {r.got!r}" + ("" if r.bbox_ok else " (bbox)")
            for r in compare(case.expected, got)
            if not ((r.value_ok or known_limit(case.id, r.name))
                    and (r.bbox_ok or bbox_limit(case.doc.type, r.name)))]


# ---------------------------------------------------------------- JS <-> Python parity (ADR-001 item 3)

JS_CLI = REPO / "tests" / "pipeline-cli.js"


def node() -> str | None:
    import shutil
    return shutil.which("node")


def run_js(cs: list[Case]) -> dict[str, list[dict]]:
    """Normalized Fields from js/pipeline for each case (key: case id), via node tests/pipeline-cli.js."""
    import subprocess
    jobs = [{"key": c.id, "doc": c.doc.model_dump(mode="json", by_alias=True), "layerPath": str(c.layer_path)}
            for c in cs]
    r = subprocess.run([node() or "node", str(JS_CLI)], input=json.dumps(jobs), capture_output=True, text=True,
                       check=True, encoding="utf-8")
    return json.loads(r.stdout)


def _same(a, b) -> bool:
    num = (int, float)
    if isinstance(a, num) and isinstance(b, num) and not isinstance(a, bool) and not isinstance(b, bool):
        return float(a) == float(b)
    if isinstance(a, (list, tuple)) and isinstance(b, (list, tuple)):
        return len(a) == len(b) and all(_same(x, y) for x, y in zip(a, b))
    return a == b


def parity_diffs(py: list[Field], js: list[dict]) -> list[str]:
    """Every Field must agree on every key (numbers numerically: 2400.0 in Python is 2400 in JSON from JS)."""
    rows = [f.model_dump(mode="json", by_alias=True) for f in py]
    out = []
    if len(rows) != len(js):
        out.append(f"field count: python {len(rows)}, js {len(js)}")
    for p, j in zip(rows, js):
        for k in sorted(set(p) | set(j)):
            if not _same(p.get(k), j.get(k)):
                out.append(f"{p.get('name')}.{k}: python {p.get(k)!r}, js {j.get(k)!r}")
    return out


# ---------------------------------------------------------------- make bench-report

def _pct(n: int, d: int) -> str:
    return f"{100 * n / d:.1f}%" if d else "-"


def extract_report() -> str:
    """Stages 2-3 per document type: value exact-match, bbox match, JS = Python (whole documents); misses listed."""
    have_node = node() is not None
    lines = ["Stages 2-3 extract + normalize vs expected/fields.json (digital PDFs; photos need OCR)", "",
             "| type | docs | fields | value exact | bbox | JS = Python |", "|---|---:|---:|---:|---:|---:|"]
    misses: list[str] = []
    for t in DOC_TYPES:
        cs = cases(t)
        js = run_js(cs) if have_node and cs else {}
        n = v = b = same = 0
        tm: list[str] = []
        for c in cs:
            got = run_case(c)
            for r in compare(c.expected, got):
                n, v, b = n + 1, v + r.value_ok, b + r.bbox_ok
                if not (r.value_ok and r.bbox_ok):
                    why = (known_limit(c.id, r.name) if not r.value_ok else None) or \
                        (bbox_limit(t, r.name) if not r.bbox_ok else None)
                    tm.append(f"- {t} {c.id} {r.name}[{r.index}]: expected {r.expected!r}, got {r.got!r}"
                              + ("" if r.bbox_ok else " (bbox)") + (f" [known limit: {why}]" if why else ""))
            same += have_node and not parity_diffs(got, js[c.id])
        misses += tm[:10] + ([f"- {t} ... and {len(tm) - 10} more"] if len(tm) > 10 else [])
        parity = f"{same}/{len(cs)} docs" if have_node else "node missing"
        lines.append(f"| {t} | {len(cs)} | {n} | {v} ({_pct(v, n)}) | {b} ({_pct(b, n)}) | {parity} |")
    if misses:
        lines += ["", "Misses:", *misses]
    return "\n".join(lines)
