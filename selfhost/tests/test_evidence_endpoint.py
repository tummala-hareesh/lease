"""B12 self-host wiring (ADR-001 item 6): POST /v1/evidence-file runs lease_pipeline.pipeline.run on one application's
files and returns the sealed evidence file. The browser (js/selfhost-client.js) calls it only when the landlord opts in.

Acceptance: for every fixture folder in tests/parity/evidence/index.json, posting its files with the index's settings
gives exactly the golden evidence file (read at test time, so it follows `make goldens` when a stage changes).
Guardrails: bytes handled in memory and dropped (nothing stored); consent first (none -> every file refused unread);
CORS only for configured origins, never a wildcard; an optional access token.
"""
from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient
from starlette.formparsers import MultiPartParser

from api.main import create_app
from api.routers import evidence as evidence_router
from api.store import Store, get_store
from lease_pipeline import goldens
from lease_pipeline.pipeline_constants import MAX_BYTES

URL = "/v1/evidence-file"
PROD = "https://lease-ontario.vercel.app"
OLD_PROD = "https://tenant-screening-rose.vercel.app"  # the Vercel address before the rename, kept during the switch
ONE = [{"id": "a", "name": "a.txt", "content": b"x"}]  # a request always carries a file part (multipart)
INDEX = json.loads((goldens.EVIDENCE / "index.json").read_text(encoding="utf-8"))


def _app(monkeypatch, **env):
    for k in ("LEASE_SELFHOST_TOKEN", "LEASE_ALLOWED_ORIGINS"):
        monkeypatch.delenv(k, raising=False)
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    store = Store()
    app = create_app()
    app.dependency_overrides[get_store] = lambda: store
    return app, store


@pytest.fixture
def client(monkeypatch):
    app, _ = _app(monkeypatch)
    with TestClient(app) as c:
        yield c


def multipart(files: list[dict], **req) -> dict:
    """TestClient kwargs: the `request` JSON field + one `files` part per file, in order (what the browser sends)."""
    req.setdefault("documents", [{k: f[k] for k in ("id", "name", "type") if k in f} for f in files])
    parts = [("files", (f.get("name") or f["id"], f["content"], "application/octet-stream")) for f in files]
    return {"data": {"request": json.dumps(req)}, "files": parts}


def run_settings(run: dict) -> dict:
    return {"consent": INDEX["consent"], "policy": INDEX["policy"], "now": run["now"], "header": run["header"]}


# ---------------------------------------------------------------- acceptance: same JSON as the goldens

@pytest.mark.parametrize("run", INDEX["runs"], ids=lambda r: r["base"])
def test_every_fixture_folder_gives_its_golden_evidence_file(client, run):
    files = goldens.fixture_files(goldens.FIXTURES / run["base"])
    r = client.post(URL, **multipart(files, **run_settings(run)))
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("application/json")
    golden = json.loads((goldens.EVIDENCE / run["golden"]).read_text(encoding="utf-8"))
    assert r.json() == golden


def test_chains_onto_the_callers_audit_log(client):
    run = INDEX["runs"][0]
    files = goldens.fixture_files(goldens.FIXTURES / run["base"])
    first = client.post(URL, **multipart(files, **run_settings(run))).json()
    log = first["audit"]["events"]
    again = client.post(URL, **multipart(files, **run_settings(run), auditLog=log)).json()
    assert again["audit"]["prev"] == first["footer"]["auditHead"]
    assert again["footer"]["auditEvents"] == len(log) + len(again["audit"]["events"])


# ---------------------------------------------------------------- consent first, stage 0 limits, nothing kept

def test_without_consent_every_file_is_refused_unread(client):
    files = goldens.fixture_files(goldens.FIXTURES / "personas" / "p01")
    r = client.post(URL, **multipart(files, consent=[]))
    assert r.status_code == 200, r.text
    ev = r.json()
    assert ev["documents"] == [] and ev["fields"] == []
    assert [x["id"] for x in ev["refused"]] == [f["id"] for f in files]


def test_stage_0_refuses_what_it_cannot_read(client):
    files = [{"id": "notes", "name": "notes.txt", "content": b"just some text, not a PDF or a photo"}]
    ev = client.post(URL, **multipart(files, consent=INDEX["consent"])).json()
    assert ev["documents"] == [] and ev["refused"][0]["id"] == "notes"
    assert ev["refused"][0]["code"] == "unsupported_type"


def test_document_bytes_are_not_kept(monkeypatch):
    app, store = _app(monkeypatch)
    files = goldens.fixture_files(goldens.FIXTURES / "personas" / "p02")
    with TestClient(app) as c:
        assert c.post(URL, **multipart(files, consent=INDEX["consent"])).status_code == 200
    assert store.orgs == {} and store.upload_tokens == {}
    # Uploads up to the stage 0 limit stay in memory: the multipart parser never spools them to a temp file on disk.
    assert MultiPartParser.spool_max_size >= MAX_BYTES


# ---------------------------------------------------------------- bad requests: problem details, never a 500

def _problem(r, status: int, slug: str):
    assert r.status_code == status, r.text
    assert r.headers["content-type"].startswith("application/problem+json")
    assert r.json()["type"].endswith("/" + slug)


def test_request_field_is_required_and_must_be_json(client):
    part = [("files", ("a.pdf", b"%PDF-1.4", "application/pdf"))]
    _problem(client.post(URL, files=part), 422, "validation-error")
    _problem(client.post(URL, data={"request": "{not json"}, files=part), 422, "validation-error")
    _problem(client.post(URL, data={"request": json.dumps({"documents": [{"id": "a"}]})}, files=part), 422,
             "validation-error")  # consent is required
    _problem(client.post(URL, files=[("request", ("r.json", b'{"consent": []}', "application/json")), *part]), 422,
             "validation-error")  # a text field, not a file


def test_unknown_fields_and_bad_values_are_refused(client):
    one = [{"id": "a", "content": b"%PDF-1.4"}]
    _problem(client.post(URL, **multipart(one, consent=[], surprise=1)), 422, "validation-error")
    _problem(client.post(URL, **multipart(one, consent=["telepathy"])), 422, "validation-error")
    _problem(client.post(URL, **multipart(one, consent=[], now="yesterday")), 422, "validation-error")


def test_documents_must_describe_each_file_in_order(client):
    two = [{"id": "a", "content": b"x"}, {"id": "b", "content": b"y"}]
    _problem(client.post(URL, **multipart(two, consent=[], documents=[{"id": "a"}])), 422, "documents-mismatch")
    _problem(client.post(URL, **multipart(two, consent=[], documents=[{"id": "a"}, {"id": "a"}])), 422,
             "invalid-application")
    bad_type = [{"id": "a", "type": "horoscope", "content": b"x"}]
    _problem(client.post(URL, **multipart(bad_type, consent=[])), 422, "invalid-application")


def test_unknown_policy_document_type_is_a_bad_request(client):
    files = goldens.fixture_files(goldens.FIXTURES / "personas" / "p01")[:1]
    r = client.post(URL, **multipart(files, consent=INDEX["consent"], policy={"version": 1, "requiredDocs": ["tea"]}))
    _problem(r, 422, "invalid-application")


def test_too_many_files(client):
    many = [{"id": f"d{i}", "content": b"x"} for i in range(evidence_router.MAX_FILES + 1)]
    _problem(client.post(URL, **multipart(many, consent=[])), 422, "too-many-files")


def test_request_too_large(client, monkeypatch):
    monkeypatch.setattr(evidence_router, "MAX_REQUEST_BYTES", 1000)
    r = client.post(URL, **multipart([{"id": "a", "content": b"x" * 2000}], consent=[]))
    _problem(r, 413, "request-too-large")


def test_not_multipart(client):
    _problem(client.post(URL, json={"consent": []}), 415, "unsupported-media-type")


# ---------------------------------------------------------------- optional access token

def test_open_without_a_configured_token(client):
    assert client.post(URL, **multipart(ONE, consent=[])).status_code == 200


def test_token_required_when_configured(monkeypatch):
    app, _ = _app(monkeypatch, LEASE_SELFHOST_TOKEN="s3cret-token")
    with TestClient(app) as c:
        _problem(c.post(URL, **multipart(ONE, consent=[])), 401, "unauthorized")
        _problem(c.post(URL, **multipart(ONE, consent=[]), headers={"Authorization": "Bearer nope"}), 401,
                 "unauthorized")
        ok = c.post(URL, **multipart(ONE, consent=[]), headers={"Authorization": "Bearer s3cret-token"})
        assert ok.status_code == 200, ok.text
        assert c.get("/health").status_code == 200  # Test connection works before the token is typed in


# ---------------------------------------------------------------- CORS: configured origins only

def _preflight(c, origin, **extra):
    return c.options(URL, headers={"Origin": origin, "Access-Control-Request-Method": "POST",
                                   "Access-Control-Request-Headers": "authorization", **extra})


def test_cors_allows_the_app_and_localhost_by_default(client):
    for origin in (PROD, OLD_PROD, "http://localhost:3000", "http://127.0.0.1:5500", "http://localhost"):
        r = _preflight(client, origin)
        assert r.status_code == 200 and r.headers["access-control-allow-origin"] == origin, origin
    assert client.get("/health", headers={"Origin": PROD}).headers["access-control-allow-origin"] == PROD


def test_cors_refuses_other_origins_and_never_sends_a_wildcard(client):
    for origin in ("https://evil.example", "http://localhost.evil.example", "null", PROD + ".evil.example", OLD_PROD + ".evil.example"):
        r = _preflight(client, origin)
        assert "access-control-allow-origin" not in r.headers, origin
    r = client.get("/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in r.headers
    assert client.get("/health", headers={"Origin": PROD}).headers["access-control-allow-origin"] != "*"


def test_cors_origins_from_the_environment(monkeypatch):
    app, _ = _app(monkeypatch, LEASE_ALLOWED_ORIGINS="https://lease.example.ca, http://intranet:8080")
    with TestClient(app) as c:
        assert _preflight(c, "https://lease.example.ca").headers["access-control-allow-origin"] == \
            "https://lease.example.ca"
        assert _preflight(c, "http://intranet:8080").status_code == 200
        assert "access-control-allow-origin" not in _preflight(c, PROD).headers  # the list replaces the default
        assert "access-control-allow-origin" not in _preflight(c, "http://localhost:3000").headers


def test_wildcard_origin_is_refused(monkeypatch):
    with pytest.raises(ValueError, match="wildcard"):
        _app(monkeypatch, LEASE_ALLOWED_ORIGINS="*")


def test_private_network_preflight_from_an_allowed_origin(client):
    r = _preflight(client, PROD, **{"Access-Control-Request-Private-Network": "true"})
    assert r.headers.get("access-control-allow-private-network") == "true"
    r = _preflight(client, "https://evil.example", **{"Access-Control-Request-Private-Network": "true"})
    assert "access-control-allow-private-network" not in r.headers
