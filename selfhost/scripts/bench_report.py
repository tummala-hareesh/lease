"""`make bench-report`: metrics over the shared fixtures (ADR-007 7d). B5: stage 1 classify accuracy per type;
B6: stages 2-3 field accuracy per type and JS = Python agreement; B6b: field accuracy on photos (OCR); B9: band per fixture folder, as run (observe mode)
and with observe mode off (what the band would be once the rules leave observe mode).

    cd selfhost && .venv/bin/python scripts/bench_report.py                  # markdown table
    cd selfhost && .venv/bin/python scripts/bench_report.py --classify-json  # per-document rows (parity tests)
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from lease_pipeline.bench import classify_accuracy, classify_fixtures, format_classify_table  # noqa: E402
from lease_pipeline.bench_extract import extract_report  # noqa: E402
from lease_pipeline.bench_ocr import photo_report  # noqa: E402
from lease_pipeline.goldens import bands_report  # noqa: E402

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="bench_report.py")
    ap.add_argument("--classify-json", action="store_true", help="print per-document classify rows as JSON")
    ap.add_argument("--fixtures", type=Path, default=FIXTURES)
    a = ap.parse_args(argv)
    rows = classify_fixtures(a.fixtures)
    if a.classify_json:
        print(json.dumps(rows, ensure_ascii=False))
        return 0
    print(format_classify_table(classify_accuracy(rows)))
    print()
    print(extract_report())
    print()
    print(photo_report())
    print()
    print("## Stage 7 bands per fixture folder (default unit policy, every consent)")
    print()
    print(bands_report())
    return 0


if __name__ == "__main__":
    sys.exit(main())
