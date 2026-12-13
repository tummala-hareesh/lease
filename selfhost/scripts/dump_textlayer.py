"""Print the text-layer dump of one PDF (same JSON as fixtures/**/textlayer/<doc>.json).

    cd selfhost && .venv/bin/python scripts/dump_textlayer.py path/to/file.pdf [doc-id]

`make fixtures` writes these dumps for every fixture PDF itself (lease_pipeline.fixtures_gen.textlayer); this script
is for looking at one file by hand. Synthetic documents only (ADR-007 7f).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from lease_pipeline.fixtures_gen.textlayer import dump  # noqa: E402


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 2
    path = Path(argv[0])
    print(json.dumps(dump(argv[1] if len(argv) > 1 else path.stem, path.read_bytes()), indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
