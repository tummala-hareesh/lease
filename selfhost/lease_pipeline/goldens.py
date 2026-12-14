"""Golden evidence files (ADR-007 7c), shared by pytest and node --test. `make goldens` rewrites them; `make
goldens-check` fails when they are stale. Review the diff before committing: a change here is a change in what a
landlord sees.

    tests/parity/report-case.json   "expect": stage 7 + 8 on a hand-built input (stage 8 golden snapshot)

    python -m lease_pipeline.goldens [--check]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from .contract import Comparison, Document, Field, Signal
from .stages import assess, report

REPO = Path(__file__).resolve().parents[2]
REPORT_CASE = REPO / "tests" / "parity" / "report-case.json"


def dumps(obj) -> str:
    return json.dumps(obj, indent=2, ensure_ascii=False) + "\n"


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


def render() -> dict[Path, str]:
    """Every golden file and its fresh content."""
    case = json.loads(REPORT_CASE.read_text(encoding="utf-8"))
    files = {REPORT_CASE: _report_case_file(case)}
    return files


def _report_case_file(case: dict) -> str:
    # the snapshot keeps the hand-written layout of "about" and "input"; only "expect" is regenerated
    return dumps({"about": case["about"], "input": case["input"],
                  "expect": json.loads(json.dumps(report_case(case["input"])))})


def check() -> list[str]:
    return [str(p.relative_to(REPO)) for p, text in render().items()
            if not p.exists() or p.read_text(encoding="utf-8") != text]


def write() -> int:
    files = render()
    for p, text in files.items():
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")
    return len(files)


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
    print(f"wrote {write()} golden file(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
