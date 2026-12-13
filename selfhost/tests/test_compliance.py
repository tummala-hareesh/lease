"""Product rules as executable invariants. If one of these fails, the API shape broke a hard rule."""
import re

from api.services import purge_expired
from api.store import verify_chain

from .conftest import A, ALL_CHECKS, B, synthetic_passport

# Fee/deposit steps are not allowed in Ontario; the service never computes an outcome or a ratio.
FORBIDDEN = re.compile(
    r"fee|deposit|payment|charge|price|approv|reject|accept|deny|denied|recommend|outcome|verdict|eligib|"
    r"qualif|pass_fail|score|ratio|threshold|min_income|income_multiple|rent_to_income", re.I)


def _walk(schema, path=""):
    """Yield (path, name) for every property name, schema title and enum value in an OpenAPI document."""
    if isinstance(schema, dict):
        for k, v in schema.get("properties", {}).items():
            yield f"{path}.{k}", k
        if isinstance(schema.get("title"), str):
            yield f"{path}#title", schema["title"]
        for e in schema.get("enum", []) or []:
            yield f"{path}#enum", str(e)
        if "const" in schema:
            yield f"{path}#const", str(schema["const"])
        for k, v in schema.items():
            yield from _walk(v, f"{path}.{k}")
    elif isinstance(schema, list):
        for i, v in enumerate(schema):
            yield from _walk(v, f"{path}[{i}]")


def test_openapi_has_no_fee_outcome_or_ratio_terms(client):
    spec = client.get("/openapi.json").json()
    hits = [(p, n) for p, n in _walk(spec["components"]["schemas"]) if FORBIDDEN.search(n)]
    hits += [(p, p) for p in spec["paths"] if FORBIDDEN.search(p)]
    # The fixed disclaimer is the one allowed sentence that mentions "determination".
    assert hits == [], hits


def test_no_endpoint_produces_a_decision(client):
    """Decision is only ever created by the customer via POST; nothing else emits one."""
    spec = client.get("/openapi.json").json()
    producers = [(path, m) for path, ops in spec["paths"].items() for m, op in ops.items()
                 if "Decision" in str(op.get("responses", {}))]
    assert sorted(producers) == [("/v1/applications/{app_id}/decisions", "get"),
                                 ("/v1/applications/{app_id}/decisions", "post")]
    assert spec["components"]["schemas"]["Decision"]["properties"]["made_by"]["const"] == "customer"


def test_unknown_fee_fields_are_rejected(flow, client):
    r = flow.post("/v1/document-set-policies", {"name": "x", "required_documents": ["passport"], "retention_days": 30,
                  "consent_text_version": "v", "application_fee": 50})
    assert r.status_code == 422 and r.headers["content-type"].startswith("application/problem+json")
    assert r.json()["type"].endswith("/validation-error")
    pol = flow.policy(["passport"])
    r = flow.post("/v1/listings", {"label": "u", "policy_id": pol["id"], "damage_deposit": 1000})
    assert r.status_code == 422
    r = flow.post("/v1/document-set-policies", {"name": "x", "required_documents": ["payslip"], "retention_days": 30,
                  "consent_text_version": "v", "min_income_ratio": 3})
    assert r.status_code == 422


def test_signal_report_carries_disclaimer_and_no_outcome(flow, client):
    app = flow.application(flow.policy(["passport"]))
    flow.consent(app)
    flow.upload(app, "passport", synthetic_passport())
    flow.submit(app)
    rep = client.get(f"/v1/applications/{app['id']}/signals", headers=A).json()
    assert rep["disclaimer"] == "Automated signals for review. Not a determination of authenticity."
    assert set(rep) == {"application_id", "ruleset_version", "attention_band", "signals", "disclaimer", "generated_at"}
    assert client.get(f"/v1/applications/{app['id']}/decisions", headers=A).json() == []


PAYSLIP = b"Employer: Example Foods Ltd\nPay date: 2026-11-28\nGross pay: 3,100.00\nNet pay: 2,400.00\n"


def _income_fields(flow, client, checks, consents):
    app = flow.application(flow.policy(["passport", "payslip"], checks=checks))
    flow.consent(app, consents)
    flow.upload(app, "passport", synthetic_passport())
    flow.upload(app, "payslip", PAYSLIP)
    flow.submit(app)
    ex = {e["document_type"]: e for e in client.get(f"/v1/applications/{app['id']}/extractions", headers=A).json()}
    ev = client.get(f"/v1/applications/{app['id']}/evidence-file", headers=A).json()
    ev_payslip = next(e for e in ev["extractions"] if e["document_type"] == "payslip")
    assert ev_payslip == ex["payslip"]  # evidence file applies the same gate
    return ex["payslip"]


BASE = ("identity_verification", "document_fraud_signals")


def test_income_hidden_without_all_three_checks(flow, client):
    for checks in ([], ["credit_check"], ["credit_check", "references"], ["references", "rental_history"]):
        p = _income_fields(flow, client, checks, BASE + ("income_review",))
        assert "net_pay" not in p["fields"] and "gross_pay" not in p["fields"]
        assert p["withheld_fields"] == ["gross_pay", "net_pay"]
        assert p["fields"]["employer"] == "Example Foods Ltd"  # non-income fields still shown


def test_income_hidden_without_income_consent(flow, client):
    p = _income_fields(flow, client, ALL_CHECKS, BASE)
    assert "net_pay" not in p["fields"]


def test_income_shown_with_all_three_checks_and_consent(flow, client):
    p = _income_fields(flow, client, ALL_CHECKS, BASE + ("income_review",))
    assert p["fields"]["net_pay"] == 2400.0 and p["withheld_fields"] == []
    pol = client.get("/v1/document-set-policies", headers=A).json()[-1]
    assert pol["income_review_permitted"] is True and pol["locked"] is True


def test_same_document_set_and_consent_first(flow, client):
    app = flow.application(flow.policy(["passport"]))
    r = flow.post(f"/v1/applications/{app['id']}/documents",
                  {"document_type": "passport", "filename": "p.txt", "content_type": "text/plain"})
    assert r.status_code == 409 and r.json()["type"].endswith("/consent-required")
    flow.consent(app)
    r = flow.post(f"/v1/applications/{app['id']}/documents",
                  {"document_type": "bank_statement", "filename": "b.txt", "content_type": "text/plain"})
    assert r.status_code == 422 and r.json()["type"].endswith("/document-not-in-policy")
    r = flow.post(f"/v1/applications/{app['id']}/submit", {})
    assert r.status_code == 409 and r.json()["missing"] == ["passport"]


def test_policy_is_immutable(client):
    spec = client.get("/openapi.json").json()
    ops = spec["paths"]["/v1/document-set-policies/{policy_id}"]
    assert set(ops) == {"get"}
    assert set(spec["paths"]["/v1/listings/{listing_id}"]) == {"get"}


def test_retention_ttl_purges_documents_and_extractions(flow, client, store):
    app = flow.application(flow.policy(["passport"], retention_days=7))
    flow.consent(app)
    flow.upload(app, "passport", synthetic_passport())
    flow.submit(app)
    org = store.org("org_a")
    assert org.blobs and org.extractions and org.signal_reports
    assert purge_expired(store) == 0  # not due yet
    from datetime import timedelta
    from api.store import now
    assert purge_expired(store, at=now() + timedelta(days=8)) == 1
    assert not org.blobs and not org.extractions and not org.signal_reports and not org.applicants
    assert client.get(f"/v1/applications/{app['id']}", headers=A).status_code == 404
    assert org.audit[-1]["action"] == "application.erased" and org.audit[-1]["actor"] == "system:retention"


def test_delete_api_erases(flow, client, store):
    app = flow.application(flow.policy(["passport"]))
    flow.consent(app)
    flow.upload(app, "passport", synthetic_passport())
    assert client.delete(f"/v1/applications/{app['id']}", headers=A).status_code == 204
    assert not store.org("org_a").blobs
    assert client.get(f"/v1/applications/{app['id']}/evidence-file", headers=A).status_code == 404


def test_tenant_isolation(flow, client):
    app = flow.application(flow.policy(["passport"]))
    r = client.get(f"/v1/applications/{app['id']}", headers=B)
    assert r.status_code == 404 and r.headers["content-type"].startswith("application/problem+json")
    assert client.get("/v1/applications", headers={"Authorization": "Bearer nope"}).status_code == 401
    ro = {"Authorization": "Bearer lk_test_readonly_a"}
    assert client.post("/v1/listings", json={}, headers=ro).status_code in (403, 422)


def test_audit_log_is_hash_chained_and_exportable(flow, client, store):
    app = flow.application(flow.policy(["passport"]))
    flow.consent(app)
    events = client.get("/v1/audit-events", headers=A).json()
    assert [e["seq"] for e in events] == list(range(1, len(events) + 1))
    assert verify_chain(store.org("org_a").audit)
    store.org("org_a").audit[1]["details"]["tampered"] = True
    assert not verify_chain(store.org("org_a").audit)
    r = client.get("/v1/audit-events/export", headers=A)
    assert r.headers["content-type"].startswith("application/x-ndjson")
    assert len(r.text.strip().splitlines()) == len(events)
    assert "Jane" not in r.text and "jane@example.test" not in r.text  # no applicant PII in the audit log
