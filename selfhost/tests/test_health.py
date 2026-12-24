"""GET /health: liveness plus the identity of what would run (ruleset + every stage version)."""
from lease_pipeline.rules import RULESET_VERSION
from lease_pipeline.stages import STAGES


def test_health_reports_ruleset_and_stage_versions(client):
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"status", "rulesetVersion", "stageVersions", "ocrEngine"}
    assert body["status"] == "ok"
    assert body["ocrEngine"].startswith("rapidocr@")  # the tests' replayed engine (conftest.FixtureOcr)
    assert body["rulesetVersion"] == RULESET_VERSION == "ON-2026.12"
    assert list(body["stageVersions"]) == [name for name, _ in STAGES]
    assert len(body["stageVersions"]) == 9
    assert all(isinstance(v, str) and v for v in body["stageVersions"].values())


def test_health_needs_no_auth(client):
    # Docker HEALTHCHECK and `make selfhost` call it without a key.
    assert client.get("/health", headers={}).status_code == 200
