"""Shared fixtures. All data is synthetic."""
import hashlib
import json
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from api.pipeline import mrz_check_ok
from api.store import Store, get_store

A = {"Authorization": "Bearer lk_test_org_a"}
B = {"Authorization": "Bearer lk_test_org_b"}
ALL_CHECKS = ["credit_check", "references", "rental_history"]


def check_digit(data: str) -> str:
    return next(d for d in "0123456789" if mrz_check_ok(data, d))


def synthetic_passport(tamper: bool = False, expiry: str = "310101") -> bytes:
    """Synthetic Canadian TD3 MRZ (fictional person). tamper=True breaks the document-number check digit."""
    line1 = "P<CANSAMPLE<<JANE<ALEX".ljust(44, "<")
    docno, dob = "AB1234567", "900101"
    cd = check_digit(docno)
    if tamper:
        cd = str((int(cd) + 1) % 10)
    line2 = docno + cd + "CAN" + dob + check_digit(dob) + "F" + expiry + check_digit(expiry) + "<" * 14 + "0"
    line2 += "0"  # composite digit (not checked by this rule)
    assert len(line1) == 44 and len(line2) == 44
    return f"SPECIMEN\n{line1}\n{line2}\n".encode()


@pytest.fixture
def store():
    return Store()


@pytest.fixture
def client(store):
    app = create_app()
    app.dependency_overrides[get_store] = lambda: store
    with TestClient(app) as c:
        yield c


class Flow:
    """Drives the happy path for one org."""

    def __init__(self, client, headers=A):
        self.c, self.h = client, headers

    def post(self, url, json, **kw):
        return self.c.post(url, json=json, headers={**self.h, "Idempotency-Key": str(uuid.uuid4())}, **kw)

    def policy(self, documents, checks=(), retention_days=30):
        r = self.post("/v1/document-set-policies", {"name": "Std", "required_documents": list(documents),
                      "checks": list(checks), "retention_days": retention_days, "consent_text_version": "2026-12"})
        assert r.status_code == 201, r.text
        return r.json()

    def application(self, policy):
        lst = self.post("/v1/listings", {"label": "Unit 4, 12 Example St", "policy_id": policy["id"]}).json()
        r = self.post("/v1/applications", {"listing_id": lst["id"],
                      "applicant": {"full_name": "Jane Alex Sample", "email": "jane@example.test"}})
        assert r.status_code == 201, r.text
        return r.json()

    def consent(self, app, purposes=("identity_verification", "document_fraud_signals")):
        for purpose in purposes:
            r = self.post(f"/v1/applications/{app['id']}/consents",
                          {"purpose": purpose, "consent_text_version": "2026-12", "method": "applicant_widget"})
            assert r.status_code == 201, r.text

    def upload(self, app, doc_type, content: bytes):
        r = self.post(f"/v1/applications/{app['id']}/documents",
                      {"document_type": doc_type, "filename": doc_type + ".txt", "content_type": "text/plain"})
        assert r.status_code == 201, r.text
        put = self.c.put(r.json()["upload_url"].replace("http://testserver", ""), content=content)
        assert put.status_code == 204, put.text
        return r.json()

    def submit(self, app):
        r = self.post(f"/v1/applications/{app['id']}/submit", {})
        assert r.status_code == 202, r.text
        job = self.c.get(r.headers["location"], headers=self.h).json()
        assert job["status"] == "succeeded", job  # TestClient runs background tasks before returning
        return job


@pytest.fixture
def flow(client):
    return Flow(client)


class FixtureOcr:
    """B6b: the OCR engine in tests. Replays the committed OCR lines of a fixture photo (fixtures/**/ocr/, found by the
    photo's sha256), so every test that sends a photo's bytes (endpoints, read_document) gets what the goldens got,
    whatever OCR engine this machine has. A photo that is not a fixture reads as blank (stage 2 abstains).
    tests/test_ocr.py runs the real engine on its own."""

    def __init__(self):
        root = Path(__file__).resolve().parents[2] / "fixtures"
        self.by_sha = {}
        for p in root.glob("**/ocr/*.json"):
            d = json.loads(p.read_text(encoding="utf-8"))
            self.by_sha[d["sha256"]] = d
        self.name = next(iter(self.by_sha.values()))["extractor"] if self.by_sha else "ocr/fixture@0"

    def lines(self, content: bytes):
        d = self.by_sha.get(hashlib.sha256(content).hexdigest())
        if d is None:
            return 1, 1, []
        pg = d["pages"][0]
        return pg["width"], pg["height"], d["lines"]


_FIXTURE_OCR = FixtureOcr()


@pytest.fixture(autouse=True)
def fixture_ocr(monkeypatch):
    from lease_pipeline import ocr
    monkeypatch.setattr(ocr, "_engine", _FIXTURE_OCR)
    return _FIXTURE_OCR


class FixtureBarcode:
    """B6d: the barcode decoder in tests. Replays the committed payload of a fixture licence back (fixtures/**/barcode/,
    found by the photo's sha256), so a test that sends the photo's bytes gets what the goldens got, with or without
    zxing-cpp on this machine (CI's `make bench` has no barcode extra). tests/test_barcode.py runs the real decoder."""

    name = "barcode/fixture"

    def __init__(self):
        root = Path(__file__).resolve().parents[2] / "fixtures"
        self.by_sha = {}
        for p in root.glob("**/barcode/*.json"):
            photo = next(p.parent.parent.glob(f"docs/{p.stem}.*"), None)
            if photo is not None:
                self.by_sha[hashlib.sha256(photo.read_bytes()).hexdigest()] = json.loads(p.read_text(encoding="utf-8"))

    def read(self, content: bytes):
        from lease_pipeline import barcode
        return self.by_sha.get(hashlib.sha256(content).hexdigest()) if barcode._engine else None


_FIXTURE_BARCODE = FixtureBarcode()


@pytest.fixture(autouse=True)
def fixture_barcode(monkeypatch):
    from lease_pipeline import barcode
    monkeypatch.setattr(barcode, "_engine", _FIXTURE_BARCODE.name)
    monkeypatch.setattr(barcode, "read", _FIXTURE_BARCODE.read)
    return _FIXTURE_BARCODE
