"""The self-host runtime (Docker image) installs only [project].dependencies, not the dev group.

Extracting from real PDF bytes must therefore work without the dev-only fixture package pyHanko.
reportlab is a runtime dependency (standard-font metrics for the shared text layer); it pulls in Pillow itself. The probe runs the stage
in a fresh interpreter that blocks the dev-only imports.
"""
from __future__ import annotations

import json
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT.parent / "fixtures" / "personas" / "p01" / "docs" / "payslip-1-2026-03-13.pdf"

PROBE = r"""
import sys, json, importlib.abc
BLOCKED = {"pyhanko"}
class Block(importlib.abc.MetaPathFinder):
    def find_spec(self, name, path=None, target=None):
        if name.split(".")[0] in BLOCKED:
            raise ImportError("dev-only package imported at runtime: " + name)
        return None
sys.meta_path.insert(0, Block())
from lease_pipeline.contract.models import Document
from lease_pipeline.stages import extract
data = open(sys.argv[1], "rb").read()
doc = Document.model_validate({"id": "d1", "type": "payslip", "typeConfidence": 1.0, "source": "pdf_text",
                               "sha256": "0" * 64, "pages": 1})
fields = extract.run(doc, data)
print(json.dumps({"n": len(fields), "names": sorted({f.name for f in fields})}))
"""


def test_extract_from_pdf_bytes_needs_no_dev_packages():
    out = subprocess.run([sys.executable, "-c", PROBE, str(FIXTURE)], cwd=ROOT, capture_output=True, text=True)
    assert out.returncode == 0, out.stderr[-2000:]
    res = json.loads(out.stdout.strip().splitlines()[-1])
    assert res["n"] > 5
    assert "net" in " ".join(res["names"]).lower()


def test_runtime_dependencies_exclude_fixture_only_packages():
    deps = " ".join(tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]["dependencies"]).lower()
    assert "pyhanko" not in deps
    assert "reportlab" in deps and "pypdf" in deps
