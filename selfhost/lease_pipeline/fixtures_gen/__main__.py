"""`python -m lease_pipeline.fixtures_gen [--check] [--out DIR]` (make fixtures / make fixtures-check)."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from .build import FIXTURES, check, generate


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m lease_pipeline.fixtures_gen")
    ap.add_argument("--check", action="store_true", help="exit 1 if the committed fixtures are not current")
    ap.add_argument("--out", type=Path, default=FIXTURES)
    a = ap.parse_args(argv)
    if a.check:
        diffs = check(a.out)
        for d in diffs[:50]:
            print(d)
        if diffs:
            print(f"{len(diffs)} fixture file(s) out of date: run `make fixtures` and commit the result.")
            return 1
        print(f"fixtures current: {a.out}")
        return 0
    n = generate(a.out)
    size = sum(f.stat().st_size for f in a.out.rglob("*") if f.is_file())
    print(f"wrote {n} files to {a.out} ({size / 1024 / 1024:.2f} MB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
