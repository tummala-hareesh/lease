"""Self-host smoke test, end to end (ADR-007 7e, B12): POST one fixture folder's files to a running self-host's
/v1/evidence-file with the golden run settings, and compare the answer with tests/parity/evidence/<id>.json.
Standard library only, so the CI host runs it with plain python3 (`make selfhost-smoke`).

    python3 selfhost/scripts/smoke_evidence.py [--url http://localhost:8000] [--fixture personas/p01] [--token T]

Exit 0 when the evidence file matches the golden, 1 otherwise (the first differences are printed).

Photos (B6b): the server OCRs them itself, and OCR output differs slightly between machines (research 08), so the
golden is matched with compare_ocr: everything that does not mention a photo is compared exactly, the outcome
(signals, band, band basis, fired rules) too; at least PHOTO_SHARE of the golden's photo items (fields, comparisons,
rule lines, assessment lines) must come back identical; the audit hash chain, which covers the photo fields, is skipped.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


def _load(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def fixture_files(base: Path) -> list[dict]:
    """Same as lease_pipeline.goldens.fixture_files: manifest order; a photo carries the type the landlord gives it."""
    out = []
    for d in _load(base / "manifest.json")["documents"]:
        path = (base / d["path"]).resolve()
        f = {"id": d["id"], "name": path.name, "content": path.read_bytes()}
        if not d["path"].endswith(".pdf"):
            f["type"] = d["type"]
        out.append(f)
    return out


def multipart(fields: dict[str, str], files: list[tuple[str, str, bytes]]) -> tuple[bytes, str]:
    boundary = "lease-" + uuid.uuid4().hex
    out = []
    for name, value in fields.items():
        out.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n'.encode() +
                   value.encode("utf-8") + b"\r\n")
    for name, filename, content in files:
        out.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'
                   f"Content-Type: application/octet-stream\r\n\r\n".encode() + content + b"\r\n")
    out.append(f"--{boundary}--\r\n".encode())
    return b"".join(out), f"multipart/form-data; boundary={boundary}"


def build(repo: Path, base: str) -> tuple[bytes, str, dict]:
    """(body, content type, golden evidence file) for one fixture folder, with the goldens' run settings."""
    index = _load(repo / "tests" / "parity" / "evidence" / "index.json")
    run = next((r for r in index["runs"] if r["base"] == base), None)
    if run is None:
        raise SystemExit(f"no golden run for {base!r} in tests/parity/evidence/index.json")
    files = fixture_files(repo / "fixtures" / base)
    req = {"consent": index["consent"], "policy": index["policy"], "now": run["now"], "header": run["header"],
           "documents": [{k: f[k] for k in ("id", "name", "type") if k in f} for f in files]}
    body, ctype = multipart({"request": json.dumps(req)}, [("files", f["name"], f["content"]) for f in files])
    return body, ctype, _load(repo / "tests" / "parity" / "evidence" / run["golden"])


def compare(got, want, at: str = "$") -> list[str]:
    """Paths where `got` differs from `want` (exact JSON equality)."""
    if isinstance(got, dict) and isinstance(want, dict):
        if set(got) != set(want):
            return [at]
        return [d for k in want for d in compare(got[k], want[k], f"{at}.{k}")]
    if isinstance(got, list) and isinstance(want, list):
        if len(got) != len(want):
            return [at]
        return [d for i, (g, w) in enumerate(zip(got, want)) for d in compare(g, w, f"{at}[{i}]")]
    return [] if got == want and isinstance(got, bool) == isinstance(want, bool) else [at]


PHOTO_SHARE = 0.9
STRICT = ("format", "version", "header", "disclaimer", "completeness", "documents", "refused", "signals",
          "bandBasis", "versions", "decision")


def _mentions(item, ids: set[str]) -> bool:
    if isinstance(item, dict):
        return any(_mentions(v, ids) for v in item.values())
    if isinstance(item, list):
        return any(_mentions(v, ids) for v in item)
    return isinstance(item, str) and item in ids


def compare_ocr(got, want) -> list[str]:
    """compare() for a server that OCRs the photos itself (see the module docstring)."""
    if not isinstance(got, dict) or not isinstance(want, dict):
        return ["$"]
    photos = {d["id"] for d in want.get("documents", []) if d.get("source") == "image"}
    diffs = [d for k in STRICT if k in want for d in compare(got.get(k), want[k], f"$.{k}")]
    diffs += compare(got.get("rules", {}).get("fired"), want.get("rules", {}).get("fired"), "$.rules.fired")
    ga, wa = got.get("assessment", {}), want.get("assessment", {})
    diffs += [d for k in wa if k != "signals" for d in compare(ga.get(k), wa[k], f"$.assessment.{k}")]
    want_photo, got_photo = [], []
    for at, g_items, w_items in (("$.fields", got.get("fields", []), want.get("fields", [])),
                                 ("$.comparisons", got.get("comparisons", []), want.get("comparisons", [])),
                                 ("$.rules.line", got.get("rules", {}).get("line", []),
                                  want.get("rules", {}).get("line", [])),
                                 ("$.assessment.signals", ga.get("signals", []), wa.get("signals", []))):
        g_rest = [x for x in g_items if not _mentions(x, photos)]
        w_rest = [x for x in w_items if not _mentions(x, photos)]
        diffs += compare(g_rest, w_rest, at + " (not photos)")
        want_photo += [json.dumps(x, sort_keys=True) for x in w_items if _mentions(x, photos)]
        got_photo += [json.dumps(x, sort_keys=True) for x in g_items if _mentions(x, photos)]
    if want_photo:
        pool = {}
        for x in got_photo:
            pool[x] = pool.get(x, 0) + 1
        same = 0
        for x in want_photo:
            if pool.get(x):
                pool[x] -= 1
                same += 1
        share = same / len(want_photo)
        if share < PHOTO_SHARE:
            diffs.insert(0, f"photo items: {same}/{len(want_photo)} identical ({share:.0%} < {PHOTO_SHARE:.0%}); "
                            "is OCR installed on the server (EXTRAS=...,ocr)?")
    return diffs


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="smoke_evidence.py", description=__doc__.splitlines()[0])
    ap.add_argument("--url", default=os.environ.get("URL", "http://localhost:8000"))
    ap.add_argument("--fixture", default="personas/p01", help="fixture folder, as in tests/parity/evidence/index.json")
    ap.add_argument("--token", default=os.environ.get("LEASE_SELFHOST_TOKEN"), help="access token, if the server has one")
    a = ap.parse_args(argv)
    body, ctype, golden = build(REPO, a.fixture)
    headers = {"Content-Type": ctype}
    if a.token:
        headers["Authorization"] = "Bearer " + a.token
    url = a.url.rstrip("/") + "/v1/evidence-file"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=body, headers=headers, method="POST"),
                                    timeout=120) as resp:
            got = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        print(f"FAIL {url}: HTTP {e.code}: {e.read().decode('utf-8', 'replace')[:500]}")
        return 1
    except (urllib.error.URLError, OSError) as e:
        print(f"FAIL {url}: {e}")
        return 1
    diffs = compare_ocr(got, golden)
    if diffs:
        print(f"FAIL {a.fixture}: the evidence file differs from its golden at {len(diffs)} place(s):")
        for d in diffs[:20]:
            print("  ", d)
        return 1
    print(f"OK {a.fixture}: {len(got['documents'])} documents, band {got['assessment']['band']}, "
          f"same as the golden (photos read by the server's OCR within tolerance)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
