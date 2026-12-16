from datetime import date

from api.pipeline import ExtractedDoc, MrzCheckDigitRule, RuleContext, mrz_check_ok, parse_td3
from api.schemas import DocumentType

from .conftest import A, synthetic_passport

ICAO_SPECIMEN = ["P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<", "L898902C36UTO7408122F1204159ZE184226B<<<<<10"]


def test_icao_specimen_check_digits():
    assert mrz_check_ok("L898902C3", "6") and mrz_check_ok("740812", "2") and mrz_check_ok("120415", "9")
    f = parse_td3(ICAO_SPECIMEN)
    assert f["mrz_valid"] is True and f["country"] == "UTO" and f["name"] == "Anna Maria Eriksson"


def test_rule_flags_tampered_mrz_only():
    ok = parse_td3(synthetic_passport().decode().splitlines())
    bad = parse_td3(synthetic_passport(tamper=True).decode().splitlines())
    assert ok["mrz_valid"] is True and bad["mrz_valid"] is False
    ctx = RuleContext([ExtractedDoc("d1", DocumentType.passport, ok), ExtractedDoc("d2", DocumentType.passport, bad)],
                      "Jane Alex Sample", date(2026, 12, 13), income_review_permitted=False)
    out = MrzCheckDigitRule().evaluate(ctx)
    assert [(s.rule_id, s.points, s.document_ids) for s in out] == [("mrz_failed", 5, ["d2"])]


def test_end_to_end_signal_report(flow, client):
    app = flow.application(flow.policy(["passport"]))
    flow.consent(app)
    flow.upload(app, "passport", synthetic_passport(tamper=True, expiry="250101"))
    flow.submit(app)
    rep = client.get(f"/v1/applications/{app['id']}/signals", headers=A).json()
    assert [s["rule_id"] for s in rep["signals"]] == ["mrz_failed", "id_expired"]
    assert rep["attention_band"] == "medium"  # 5 + 2 = 7 -> medium (same bands as js/risk.js)
    assert client.get(f"/v1/applications/{app['id']}", headers=A).json()["status"] == "ready_for_review"
