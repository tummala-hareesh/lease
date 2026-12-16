"""B3: JSON Schema (draft 2020-12) generated from the Pydantic contract is committed in repo-root schema/.

If this fails with "stale", run `make schema` and commit the result.
"""
import json
import subprocess
import sys
from pathlib import Path

from lease_pipeline.contract import MODELS

SELFHOST = Path(__file__).resolve().parents[1]
REPO = SELFHOST.parent
SCHEMA_DIR = REPO / "schema"
DRAFT = "https://json-schema.org/draft/2020-12/schema"

sys.path.insert(0, str(SELFHOST / "scripts"))
import export_schema  # noqa: E402


def test_render_has_one_file_per_model_plus_index():
    files = export_schema.render()
    assert set(files) == {f"{n}.json" for n in MODELS} | {"index.json"}
    index = json.loads(files["index.json"])
    assert index["models"] == {n: f"{n}.json" for n in MODELS}
    assert index["rulesetVersion"] == "ON-2026.12" and index["contractVersion"]


def test_each_file_is_plain_draft_2020_12_json_schema():
    for name, text in export_schema.render().items():
        doc = json.loads(text)
        assert doc["$schema"] == DRAFT, name
        assert text.endswith("\n") and text == json.dumps(doc, indent=2, sort_keys=True, ensure_ascii=False) + "\n"
        if name != "index.json":
            assert doc["$id"] == f"urn:lease:schema:{name[:-5]}"
            assert doc["type"] == "object" and doc["additionalProperties"] is False
            # self-contained: every $ref points into its own $defs
            refs = [v for v in _values(doc, "$ref")]
            assert all(r.startswith("#/$defs/") for r in refs), (name, refs)


def _values(o, key):
    if isinstance(o, dict):
        for k, v in o.items():
            if k == key:
                yield v
            yield from _values(v, key)
    elif isinstance(o, list):
        for v in o:
            yield from _values(v, key)


def test_render_is_deterministic():
    assert export_schema.render() == export_schema.render()


def test_committed_schema_is_not_stale():
    expected = export_schema.render()
    on_disk = {p.name: p.read_text(encoding="utf-8") for p in SCHEMA_DIR.glob("*.json")} if SCHEMA_DIR.is_dir() else {}
    assert on_disk == expected, "schema/ is stale: run `make schema` and commit the result"


def test_check_flag_reports_staleness(tmp_path):
    script = SELFHOST / "scripts" / "export_schema.py"
    r = subprocess.run([sys.executable, str(script), "--out", str(tmp_path), "--check"], capture_output=True)
    assert r.returncode == 1
    assert subprocess.run([sys.executable, str(script), "--out", str(tmp_path)]).returncode == 0
    assert subprocess.run([sys.executable, str(script), "--out", str(tmp_path), "--check"]).returncode == 0
