"""Golden evidence files (ADR-007 7c), shared by pytest and node --test. `make goldens` rewrites them; `make
goldens-check` fails when they are stale. Review the diff before committing: a change here is a change in what a
landlord sees. They change on purpose whenever a stage does (e.g. when stage 6 cross-document signals lands).

    tests/parity/report-case.json      "expect": stage 7 + 8 on a hand-built input (stage 8 golden snapshot)
    tests/parity/evidence/index.json   the run settings both sides use: unit policy (the browser's default required
                                       documents), consent (every purpose), and per fixture folder the injected clock
                                       (the persona's as-of date, noon UTC) and the header
    tests/parity/evidence/<id>.json    the evidence file of lease_pipeline.pipeline.run on each fixture folder
                                       (fixtures/personas/* and fixtures/variants/*); js/pipeline/run.js must match

    python -m lease_pipeline.goldens [--check]
"""
from __future__ import annotations

import argparse
import functools
import json
import sys
from pathlib import Path

from .contract import Comparison, Document, Field, Signal
from .ocr import ocr_path
from .stages import assess, report

REPO = Path(__file__).resolve().parents[2]
FIXTURES = REPO / "fixtures"
REPORT_CASE = REPO / "tests" / "parity" / "report-case.json"
EVIDENCE = REPO / "tests" / "parity" / "evidence"
INDEX = EVIDENCE / "index.json"
# The browser's default unit policy (js/policy.js DEFAULT_REQUIRED_DOCS), version 1; every consent purpose.
POLICY = {"version": 1, "requiredDocs": ["id", "credit", "paystub", "bank", "lease"]}
CONSENT = ["identity", "credit", "references", "income", "employment", "public"]


def dumps(obj) -> str:
    return json.dumps(obj, indent=2, ensure_ascii=False) + "\n"


def dumps_evidence(obj) -> str:
    """Evidence goldens: objects spread over lines down to the sections, then one compact line per document, field,
    comparison, signal and audit event, so a diff reads one line per changed item (and the files stay small)."""
    def compact(v) -> str:
        return json.dumps(v, ensure_ascii=False, separators=(", ", ": "))

    def pretty(v, depth: int, pad: str) -> str:
        inner = pad + "  "
        if isinstance(v, dict) and v and depth < 2:
            items = [f"{inner}{json.dumps(k, ensure_ascii=False)}: {pretty(x, depth + 1, inner)}" for k, x in v.items()]
            return "{\n" + ",\n".join(items) + "\n" + pad + "}"
        if isinstance(v, list) and any(isinstance(x, (dict, list)) for x in v):
            return "[\n" + ",\n".join(inner + compact(x) for x in v) + "\n" + pad + "]"
        return compact(v)
    return pretty(obj, 0, "") + "\n"


def _load(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


# ---------------------------------------------------------------- stage 8 snapshot

def report_case(inp: dict) -> dict:
    """Stage 7 evaluate, stage 8 run + seal on the hand-built report case."""
    docs = [Document.model_validate(d) for d in inp["documents"]]
    fields = [Field.model_validate(f) for f in inp["fields"]]
    ev = assess.evaluate([Signal.model_validate(s) for s in inp["signals"]], docs=docs, fields=fields,
                         policy=inp["policy"], as_of=inp["asOf"], observe=inp["observe"])
    out = report.run(ev, documents=docs, fields=fields,
                     comparisons=[Comparison.model_validate(c) for c in inp["comparisons"]], refused=inp["refused"],
                     policy=inp["policy"], header=inp["header"], generated_at=inp["at"], versions=inp["versions"])
    return report.seal(out, at=inp["at"])


def _report_case_file() -> str:
    case = _load(REPORT_CASE)  # only "expect" is regenerated; "about" and "input" are hand-written
    return dumps({"about": case["about"], "input": case["input"],
                  "expect": json.loads(json.dumps(report_case(case["input"])))})


# ---------------------------------------------------------------- one evidence file per fixture folder

def bases() -> list[Path]:
    return [d for kind in ("personas", "variants") for d in sorted((FIXTURES / kind).iterdir()) if d.is_dir()]


def fixture_files(base: Path) -> list[dict]:
    """The files a landlord adds for one fixture folder, in manifest order. A photo carries the type the landlord gives
    it and its committed OCR layer (fixtures/**/ocr/, so the goldens do not depend on the OCR engine of the machine)
    and, for a licence back, its decoded barcode (fixtures/**/barcode/);
    a PDF is classified from its text layer (read from the bytes)."""
    out = []
    for d in _load(base / "manifest.json")["documents"]:
        path = (base / d["path"]).resolve()
        f = {"id": d["id"], "name": path.name, "content": path.read_bytes()}
        if not d["path"].endswith(".pdf"):
            f["type"] = d["type"]
            f["textlayer"] = _load((base / ocr_path(d["path"])).resolve())
            code = (base / ocr_path(d["path"], "barcode")).resolve()
            if code.exists():  # B6d: a licence back's decoded PDF417 (fixtures/**/barcode/, make barcode-fixtures)
                f["barcode"] = _load(code)
        out.append(f)
    return out


def runs() -> list[dict]:
    out = []
    for b in bases():
        as_of = _load(b / "persona.json")["asOf"]
        out.append({"base": f"{b.parent.name}/{b.name}", "golden": f"{b.name}.json", "now": f"{as_of}T12:00:00.000Z",
                    "header": {"ref": f"fixture:{b.name}"}})
    return out


@functools.lru_cache(maxsize=None)
def run_fixture(base: str, observe: tuple[str, ...] | None = None) -> dict:
    from .pipeline import run  # late: the runner imports every stage
    r = next(x for x in runs() if x["base"] == base)
    return run(fixture_files(FIXTURES / base), consent=CONSENT, policy=POLICY, now=r["now"], header=r["header"],
               observe=observe)


def _index() -> dict:
    return {"about": "Run settings for the golden evidence files (written by `make goldens`; read by "
                     "tests/pipeline-run-cli.js and lease_pipeline.goldens). Each run: fixture folder, golden file, "
                     "injected clock (persona as-of date, noon UTC), evidence file header.",
            "policy": POLICY, "consent": CONSENT, "runs": runs()}


# ---------------------------------------------------------------- write / check

def render() -> dict[Path, str]:
    files = {REPORT_CASE: _report_case_file(), INDEX: dumps(_index())}
    for r in runs():
        files[EVIDENCE / r["golden"]] = dumps_evidence(run_fixture(r["base"]))
    return files


def check() -> list[str]:
    fresh = render()
    stale = [str(p.relative_to(REPO)) for p, text in fresh.items()
             if not p.exists() or p.read_text(encoding="utf-8") != text]
    extra = [str(p.relative_to(REPO)) for p in EVIDENCE.glob("*.json") if p not in fresh] if EVIDENCE.exists() else []
    return stale + [f"{x} (no fixture folder)" for x in extra]


def write() -> int:
    files = render()
    if EVIDENCE.exists():
        for p in EVIDENCE.glob("*.json"):
            if p not in files:
                p.unlink()
    for p, text in files.items():
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")
    return len(files)


def bands_report() -> str:
    """Markdown: per fixture folder, the band as run (observe mode on) and with observe mode off."""
    rows = ["| fixture | band | points | fired (observe mode) | band, observe off | points | fired |",
            "|---|---|---|---|---|---|---|"]
    for r in runs():
        on, off = run_fixture(r["base"]), run_fixture(r["base"], ())
        rows.append(f"| {r['base']} | {on['assessment']['band']} | {on['bandBasis']['points']} | "
                    f"{', '.join(on['bandBasis']['observed']) or '-'} | {off['assessment']['band']} | "
                    f"{off['bandBasis']['points']} | {', '.join(off['rules']['fired']) or '-'} |")
    return "\n".join(rows)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m lease_pipeline.goldens")
    ap.add_argument("--check", action="store_true", help="exit 1 if a golden file is stale")
    a = ap.parse_args(argv)
    if a.check:
        stale = check()
        for s in stale:
            print("stale:", s)
        if stale:
            print(f"{len(stale)} golden file(s) out of date: run `make goldens`, review the diff, commit.")
            return 1
        print("goldens current")
        return 0
    print(f"wrote {write()} golden file(s) to tests/parity/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
