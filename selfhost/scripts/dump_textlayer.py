"""Dump a PDF's text layer (words + bboxes, top-left origin) as the JSON both extractors read.

    python scripts/dump_textlayer.py some.pdf            # prints JSON
    python scripts/dump_textlayer.py some.pdf -o out.json

The fixtures' fixtures/**/textlayer/*.json are written by `make fixtures` through the same function
(lease_pipeline.textlayer.from_pdf), and `make fixtures-check` verifies them.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from lease_pipeline import textlayer  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf", type=Path)
    ap.add_argument("-o", "--out", type=Path)
    a = ap.parse_args(argv)
    data = textlayer.dumps(textlayer.from_pdf(a.pdf.read_bytes()))
    if a.out:
        a.out.write_bytes(data)
    else:
        sys.stdout.buffer.write(data)
    return 0


if __name__ == "__main__":
    sys.exit(main())
