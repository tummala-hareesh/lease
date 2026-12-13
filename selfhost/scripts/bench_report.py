"""`make bench-report`: field-level accuracy of stages 2-3 per document type vs fixtures' expected/fields.json, and
JS <-> Python agreement (ADR-007 7d). Digital-PDF fixtures only; photo variants need OCR (not yet integrated).

    value  = extracted value equals the ground truth exactly (numbers to the cent)
    bbox   = page matches and either box contains the other (2 pt slack)
    JS=Py  = documents whose full normalized Field lists are identical in js/pipeline and Python
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from lease_pipeline import bench  # noqa: E402


def pct(n: int, d: int) -> str:
    return f"{100 * n / d:.1f}%" if d else "-"


def main() -> int:
    have_node = bench.node() is not None
    rows, misses = [], []
    for t in bench.DOC_TYPES:
        cs = bench.cases(t)
        js = bench.run_js(cs) if have_node and cs else {}
        n = v = b = same_docs = 0
        type_misses: list[str] = []
        for c in cs:
            got = bench.run_case(c)
            for r in bench.compare(c.expected, got):
                n += 1
                v += r.value_ok
                b += r.bbox_ok
                if not r.value_ok:
                    why = bench.known_limit(c.id, r.name)
                    type_misses.append(f"{t}  {c.id}  {r.name}[{r.index}]: expected {r.expected!r}, got {r.got!r}"
                                       + (f"  [known limit: {why}]" if why else ""))
            if have_node and not bench.parity_diffs(got, js[c.id]):
                same_docs += 1
        misses += type_misses[:10] + ([f"{t}  ... and {len(type_misses) - 10} more"] if len(type_misses) > 10 else [])
        parity = f"{same_docs}/{len(cs)} docs" if have_node else "node missing"
        rows.append((t, len(cs), n, f"{v}/{n} {pct(v, n)}", f"{b}/{n} {pct(b, n)}", parity))
    head = ("document type", "docs", "fields", "value exact", "bbox", "JS=Py")
    widths = [max(len(str(x[i])) for x in [head, *rows]) for i in range(len(head))]
    for r in [head, *rows]:
        print("  ".join(str(x).ljust(w) for x, w in zip(r, widths)))
    if misses:
        print("\nMisses:")
        print("\n".join(misses))
    return 0


if __name__ == "__main__":
    sys.exit(main())
