"""Stage 3 typing (B6). Same cases as tests/pipeline-normalize.test.js (JS side)."""
from lease_pipeline.contract import Document, Field
from lease_pipeline.stages import normalize

SHA = "0" * 64


def doc(doc_id, doc_type):
    return Document(id=doc_id, type=doc_type, type_confidence=1.0, source="pdf_text", sha256=SHA)


def f(name, value, doc_id="d", **kw):
    return Field(doc_id=doc_id, name=name, value=value, extractor="pdf_text", confidence=1.0, **kw)


def v(name, value):
    return normalize.run([f(name, value)], [doc("d", "passport")])[0].value


def test_dates_money_frequency_names_addresses_nationality():
    assert v("payDate", "2026-03-13") == "2026-03-13"
    assert v("payDate", "2026/03/13") == "2026-03-13"
    assert v("periodStart", "01 Mar 2026") == "2026-03-01"
    assert v("letterDate", "April 10, 2026") == "2026-04-10"
    assert v("dateOfBirth", "23 JUN 1991") == "1991-06-23"
    assert v("gross", "14,400.00") == 14400.0
    assert v("transactions[3].amount", "-1,650.00") == -1650.0
    assert v("rate", "$24.50") == 24.5
    assert v("frequency", "Bi-weekly") == "biweekly"
    assert v("frequency", "Semi-monthly") == "semimonthly"
    assert v("surname", "BÉLANGER") == "Bélanger"
    assert v("surname", "OKAFOR-MENSAH") == "Okafor-Mensah"
    assert v("employee", "A. R. Venkataraman") == "A. R. Venkataraman"
    assert v("name", "BÉLANGER, ÉMILIE JOSÉE") == "Émilie Josée Bélanger"
    assert v("address", "1209 HERON BAY ROAD, UNIT 6, MISSISSAUGA, ON L5B 0Z8") == \
        "1209 Heron Bay Road, Unit 6, Mississauga, ON L5B 0Z8"
    assert v("nationality", "CANADIAN / CANADIENNE") == "CAN"
    assert v("nationality", "UTOPIAN (ICAO SPECIMEN STATE)") == "UTO"


def test_unparseable_kept_with_capped_confidence_and_corrections_keep_original():
    d = [doc("d", "payslip")]
    (bad,) = normalize.run([f("payDate", "next Friday")], d)
    assert bad.value == "next Friday" and bad.confidence == 0.5
    (fixed,) = normalize.run([f("gross", "2,500.00", edited_by_user=True, original_value="2,400.00")], d)
    assert fixed.value == 2500.0 and fixed.original_value == "2,400.00" and fixed.edited_by_user


def test_mrz_dates():
    out = normalize.run([f("mrzDateOfBirth", "910623"), f("mrzExpiryDate", "290501")], [doc("d", "passport")])
    assert [x.value for x in out] == ["1991-06-23", "2029-05-01"]
    kid = normalize.run([f("mrzDateOfBirth", "200115"), f("mrzExpiryDate", "300101")], [doc("d", "passport")])
    assert kid[0].value == "2020-01-15"
