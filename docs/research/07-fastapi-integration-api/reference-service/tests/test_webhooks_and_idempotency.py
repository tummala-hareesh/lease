import json

import httpx

from app import webhook_delivery, webhook_signing

from .conftest import A, synthetic_passport


def test_sign_verify_roundtrip_and_tamper():
    secret = webhook_signing.new_secret()
    body = b'{"type":"signals.ready"}'
    h = webhook_signing.headers_for(secret, "msg_1", body, timestamp=1_800_000_000)
    assert webhook_signing.verify(secret, h, body, now=1_800_000_010)
    assert not webhook_signing.verify(secret, h, body + b" ", now=1_800_000_010)
    assert not webhook_signing.verify(secret, h, body, now=1_800_000_000 + 301)  # replay window
    assert not webhook_signing.verify(webhook_signing.new_secret(), h, body, now=1_800_000_010)
    rotated = {**h, "webhook-signature": "v1,AAAA " + h["webhook-signature"]}
    assert webhook_signing.verify(secret, rotated, body, now=1_800_000_010)


def test_delivery_signs_payloads_without_pii_and_retries(flow, client, store):
    r = flow.post("/v1/webhook-endpoints", {"url": "https://pms.example.test/hooks", "events": ["signals.ready"]})
    secret = r.json()["secret"]
    assert "secret" not in client.get("/v1/webhook-endpoints", headers=A).json()[0]
    app = flow.application(flow.policy(["passport"]))
    flow.consent(app)
    flow.upload(app, "passport", synthetic_passport())
    flow.submit(app)

    received, calls = [], {"n": 0}

    def handler(req: httpx.Request):
        calls["n"] += 1
        if calls["n"] == 1:
            return httpx.Response(500)
        assert webhook_signing.verify(secret, dict(req.headers), req.content)
        received.append(json.loads(req.content))
        return httpx.Response(204)

    with httpx.Client(transport=httpx.MockTransport(handler)) as http:
        assert webhook_delivery.deliver_due(store, "org_a", http) == 0
        msg = store.org("org_a").outbox[0]
        assert msg["attempts"] == 1 and msg["status"] == "pending"
        msg["next_at"] = msg["next_at"].replace(year=2000)  # fast-forward backoff
        assert webhook_delivery.deliver_due(store, "org_a", http) == 1
    assert received[0]["type"] == "signals.ready" and set(received[0]["data"]) == {"application_id", "job_id"}
    assert "Jane" not in json.dumps(received)


def test_idempotency_key(flow, client):
    pol = flow.policy(["passport"])
    lst = flow.post("/v1/listings", {"label": "u", "policy_id": pol["id"]}).json()
    body = {"listing_id": lst["id"], "applicant": {"full_name": "Jane Alex Sample", "email": "j@example.test"}}
    r = client.post("/v1/applications", json=body, headers=A)
    assert r.status_code == 400 and r.json()["type"].endswith("/idempotency-key-required")
    h = {**A, "Idempotency-Key": "create-1"}
    r1 = client.post("/v1/applications", json=body, headers=h)
    r2 = client.post("/v1/applications", json=body, headers=h)
    assert r1.status_code == r2.status_code == 201
    assert r1.json()["id"] == r2.json()["id"] and r2.headers.get("idempotent-replayed") == "true"
    assert len(client.get("/v1/applications", headers=A).json()) == 1
    r3 = client.post("/v1/applications", json={**body, "external_ref": "other"}, headers=h)
    assert r3.status_code == 422 and r3.json()["type"].endswith("/idempotency-key-reused")
