"""Self-host hook-up for the screening flow (B11 + B12, ADR-001 item 6): POST /v1/documents/read runs stages 0-3 on
ONE file on the landlord's own server and returns only the contract Document and Fields (or the refusal), which is
all the browser keeps (ADR-005 5h). Stages 4-8 stay in the browser (JS = Python: tests/parity), so a screening read
through the server and one read in the browser give the same evidence file.

Acceptance: reading every file of each fixture folder through the endpoint, then evaluating, gives the golden
evidence file. Guardrails as /v1/evidence-file: consent first, bytes in memory only, optional access token.
"""
from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from api.store import Store, get_store
from lease_pipeline import goldens, pipeline
from lease_pipeline.contract import Document, Field

URL = "/v1/documents/read"
INDEX = json.loads((goldens.EVIDENCE / "index.json").read_text(encoding="utf-8"))
PDF = goldens.fixture_files(goldens.FIXTURES / "personas" / "p01")[0]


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


def one(f: dict, **req) -> dict:
    """TestClient kwargs: the `request` JSON field + the single `file` part (what js/selfhost-client.js sends)."""
    req.setdefault("document", {k: f[k] for k in ("id", "name", "type") if k in f})
    return {"data": {"request": json.dumps(req)},
            "files": [("file", (f.get("name") or f["id"], f["content"], "application/octet-stream"))]}


def _problem(r, status: int, slug: str):
    assert r.status_code == status, r.text
    assert r.headers["content-type"].startswith("application/problem+json")
    assert r.json()["type"].endswith("/" + slug)


# ---------------------------------------------------------------- acceptance

@pytest.mark.parametrize("run", INDEX["runs"], ids=lambda r: r["base"])
def test_reading_each_file_on_the_server_then_evaluating_gives_the_golden(client, run):
    docs, fields, refused = [], [], []
    for f in goldens.fixture_files(goldens.FIXTURES / run["base"]):
        r = client.post(URL, **one(f, consent=INDEX["consent"]))
        assert r.status_code == 200, r.text
        out = r.json()
        if "refused" in out:
            assert set(out) == {"refused"}
            refused.append(out["refused"])
            continue
        assert set(out) == {"document", "fields"}
        docs.append(Document.model_validate(out["document"]))
        fields += [Field.model_validate(x) for x in out["fields"]]
    ev = pipeline.evaluate(docs, fields, refused=refused, policy=INDEX["policy"], now=run["now"],
                           header=run["header"])
    golden = json.loads((goldens.EVIDENCE / run["golden"]).read_text(encoding="utf-8"))
    assert json.loads(json.dumps(ev)) == golden


def test_the_answer_is_read_document_as_json(client):
    out = client.post(URL, **one(PDF, consent=INDEX["consent"])).json()
    want = pipeline.read_document(PDF, consent=INDEX["consent"])
    assert out["document"] == want["document"].model_dump(mode="json", by_alias=True)
    assert out["fields"] == [x.model_dump(mode="json", by_alias=True) for x in want["fields"]]
    assert out["document"]["id"] == PDF["id"]


# ---------------------------------------------------------------- consent first, nothing kept, token

def test_without_consent_the_file_is_refused_unread(client):
    r = client.post(URL, **one(PDF, consent=[]))
    assert r.status_code == 200, r.text
    assert set(r.json()) == {"refused"} and r.json()["refused"]["id"] == PDF["id"]


def test_document_bytes_are_not_kept(monkeypatch):
    app, store = _app(monkeypatch)
    with TestClient(app) as c:
        assert c.post(URL, **one(PDF, consent=INDEX["consent"])).status_code == 200
    assert store.orgs == {} and store.upload_tokens == {}


def test_access_token_when_the_server_sets_one(monkeypatch):
    app, _ = _app(monkeypatch, LEASE_SELFHOST_TOKEN="s3cret-token")
    with TestClient(app) as c:
        _problem(c.post(URL, **one(PDF, consent=INDEX["consent"])), 401, "unauthorized")
        ok = c.post(URL, **one(PDF, consent=INDEX["consent"]), headers={"Authorization": "Bearer s3cret-token"})
        assert ok.status_code == 200, ok.text


# ---------------------------------------------------------------- bad requests: problem details, never a 500

def test_exactly_one_file_part(client):
    req = {"request": json.dumps({"consent": [], "document": {"id": "a"}})}
    _problem(client.post(URL, data=req, files=[("other", ("x.pdf", b"%PDF-1.4", "application/pdf"))]), 422,
             "validation-error")
    two = [("file", ("a.pdf", b"%PDF-1.4", "application/pdf")), ("file", ("b.pdf", b"%PDF-1.4", "application/pdf"))]
    _problem(client.post(URL, data=req, files=two), 422, "validation-error")


def test_request_is_checked(client):
    _problem(client.post(URL, **one(PDF, consent=["telepathy"])), 422, "validation-error")
    _problem(client.post(URL, **one(PDF, consent=[], surprise=1)), 422, "validation-error")
    _problem(client.post(URL, files=[("file", ("a.pdf", b"%PDF-1.4", "application/pdf"))]), 422, "validation-error")


def test_unknown_document_type_is_a_problem_not_a_500(client):
    f = {**PDF, "type": "horoscope"}
    _problem(client.post(URL, **one(f, consent=INDEX["consent"])), 422, "invalid-document")


def test_not_multipart_is_415(client):
    _problem(client.post(URL, json={"consent": []}), 415, "unsupported-media-type")
