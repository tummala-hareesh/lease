"""Write JSON Schema (draft 2020-12) for every ADR-002 contract model to repo-root schema/.

    python scripts/export_schema.py            # write ../schema/*.json   (make schema)
    python scripts/export_schema.py --check    # exit 1 if the files on disk differ

Output is deterministic (sorted keys, 2-space indent, trailing newline) so a stale schema/ shows up in git diff
and in tests/test_schema_export.py.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

SELFHOST = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SELFHOST))

from lease_pipeline.contract import CONTRACT_VERSION, MODELS  # noqa: E402
from lease_pipeline.rules import RULESET_VERSION  # noqa: E402

DRAFT = "https://json-schema.org/draft/2020-12/schema"
DEFAULT_OUT = SELFHOST.parent / "schema"


def _dump(doc: dict) -> str:
    return json.dumps(doc, indent=2, sort_keys=True, ensure_ascii=False) + "\n"


def render() -> dict[str, str]:
    files: dict[str, str] = {}
    for name, model in MODELS.items():
        schema = model.model_json_schema(by_alias=True, mode="validation")
        files[f"{name}.json"] = _dump({"$schema": DRAFT, "$id": f"urn:lease:schema:{name}", **schema})
    files["index.json"] = _dump({
        "$schema": DRAFT,
        "title": "LEASE data contract (ADR-002)",
        "description": "Generated from selfhost/lease_pipeline/contract by selfhost/scripts/export_schema.py. "
                       "Do not edit by hand: run `make schema`.",
        "contractVersion": CONTRACT_VERSION,
        "rulesetVersion": RULESET_VERSION,
        "models": {name: f"{name}.json" for name in MODELS},
    })
    return files


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--check", action="store_true", help="exit 1 if the files on disk are stale")
    args = ap.parse_args(argv)
    files = render()
    on_disk = {p.name: p.read_text(encoding="utf-8") for p in args.out.glob("*.json")} if args.out.is_dir() else {}
    if args.check:
        if on_disk != files:
            print(f"{args.out} is stale: run `make schema`", file=sys.stderr)
            return 1
        return 0
    args.out.mkdir(parents=True, exist_ok=True)
    for stale in set(on_disk) - set(files):
        (args.out / stale).unlink()
    for name, text in files.items():
        (args.out / name).write_text(text, encoding="utf-8")
    print(f"wrote {len(files)} files to {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
