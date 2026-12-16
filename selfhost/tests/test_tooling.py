"""B1: one-click local ecosystem. Make targets, VS Code buttons, Docker files, licences."""
import json
import re
import tomllib
from pathlib import Path

SELFHOST = Path(__file__).resolve().parents[1]
REPO = SELFHOST.parent


def make_targets() -> set[str]:
    text = (REPO / "Makefile").read_text()
    return set(re.findall(r"^([A-Za-z][\w-]*):", text, re.M))


def test_makefile_has_targets():
    assert {"bench", "selfhost", "selfhost-down", "test", "schema"} <= make_targets()


def test_vscode_tasks_are_valid_json_and_call_make_targets():
    tasks = json.loads((REPO / ".vscode" / "tasks.json").read_text())
    by_label = {t["label"]: t for t in tasks["tasks"]}
    expected = {"LEASE: bench": "bench", "LEASE: start self-host": "selfhost",
                "LEASE: stop self-host": "selfhost-down", "LEASE: all tests": "test"}
    assert set(expected) <= set(by_label)
    for label, target in expected.items():
        t = by_label[label]
        assert t["type"] == "shell" and t["command"] == "make" and t["args"] == [target], label
        assert t["options"]["cwd"] == "${workspaceFolder}"
        assert target in make_targets()


def test_compose_binds_localhost_only():
    text = (SELFHOST / "docker-compose.yml").read_text()
    assert re.search(r"^\s{2}lease-selfhost:", text, re.M)
    ports = re.findall(r'-\s*"([^"]+)"', text)
    assert ports == ["127.0.0.1:8000:8000"]


def test_dockerfile_contract():
    text = (SELFHOST / "Dockerfile").read_text()
    assert re.search(r"^FROM python:3\.1[1-9]-slim", text, re.M)
    for pkg in ("tesseract-ocr", "tesseract-ocr-eng", "tesseract-ocr-fra"):
        assert re.search(rf"\b{pkg}\b", text), pkg
    assert "libzbar" not in text  # PDF417 via the zxing-cpp wheel instead
    assert re.search(r"^USER (?!root)\w+", text, re.M)
    assert re.search(r"^HEALTHCHECK .*?/health", text, re.M | re.S)


# Licences that would block redistribution (ADR-001 item 5; research 02).
DENY = {"pymupdf", "fitz", "pymupdf4llm", "ghostscript", "pdftotext", "poppler", "pyzbar", "ultralytics",
        "easyocr-gpl", "mupdf"}


def test_dependencies_are_permissively_licensed():
    py = tomllib.loads((SELFHOST / "pyproject.toml").read_text())
    proj = py["project"]
    assert proj["requires-python"] == ">=3.11"
    deps = list(proj["dependencies"]) + [d for ds in proj["optional-dependencies"].values() for d in ds]
    deps += [d for ds in py.get("dependency-groups", {}).values() for d in ds]
    names = {re.split(r"[<>=!~\[ ;]", d, maxsplit=1)[0].lower() for d in deps}
    assert {"fastapi", "pydantic", "uvicorn"} <= names
    assert {"rapidocr", "onnxruntime"} <= set(
        re.split(r"[<>=!~\[ ;]", d, maxsplit=1)[0].lower() for d in proj["optional-dependencies"]["ocr"])
    assert not names & DENY, names & DENY
    assert {"pytest", "httpx"} <= {re.split(r"[<>=!~\[ ;]", d, maxsplit=1)[0] for d in py["dependency-groups"]["dev"]}
