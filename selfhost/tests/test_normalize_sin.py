"""ADR-005 5g, refined (B4): SIN removal must not eat bank account numbers.

About 10% of random 9-digit numbers pass the SIN Luhn check, so a value-shape rule alone would drop real bank
account numbers. Rule: SIN-named fields always go; a SIN-shaped value goes only when it is labelled as a SIN / NAS /
social insurance number, or sits on a T4, NOA or payslip; never on a bank statement's account fields.
"""
import re

from lease_pipeline.contract import Document, Field
from lease_pipeline.stages import normalize

LUHN_OK = "046454286"  # SIN-shaped and Luhn-valid (a well-known specimen number)
SHA = "0" * 64


def doc(doc_id, doc_type):
    return Document(id=doc_id, type=doc_type, type_confidence=1.0, source="pdf_text", sha256=SHA)


def f(name, value, doc_id):
    return Field(doc_id=doc_id, name=name, value=value, extractor="pdf_text", confidence=1.0)


def names(fields):
    return [x.name for x in fields]


def test_bank_account_number_that_passes_luhn_is_kept():
    docs = [doc("b1", "bank_statement")]
    out = normalize.run([f("accountNumber", LUHN_OK, "b1"), f("account_number", "046-454-286", "b1"),
                         f("closingBalance", 1200.5, "b1")], docs)
    assert names(out) == ["accountNumber", "account_number", "closingBalance"]


def test_sin_named_field_is_dropped_on_any_document_type():
    docs = [doc("b1", "bank_statement"), doc("u1", "unknown")]
    out = normalize.run([f("sin", "x", "b1"), f("socialInsuranceNumber", LUHN_OK, "u1"), f("tenant_sin", "y", "u1"),
                         f("nas", LUHN_OK, "u1"), f("employer", "Quillfeather Analytics Inc.", "u1")], docs)
    assert names(out) == ["employer"]


def test_shape_only_values_dropped_on_t4_noa_and_payslip():
    docs = [doc("t", "t4"), doc("n", "notice_of_assessment"), doc("p", "payslip")]
    out = normalize.run([f("box_12", "046 454 286", "t"), f("ref", LUHN_OK, "n"), f("employee_id", LUHN_OK, "p"),
                         f("gross", 2400.0, "p")], docs)
    assert names(out) == ["gross"]


def test_labelled_value_dropped_anywhere_but_unlabelled_kept_on_other_types():
    docs = [doc("l", "employment_letter"), doc("u", "unknown")]
    out = normalize.run([f("line_7", "SIN: 046 454 286", "l"), f("line_8", "NAS 046-454-286", "l"),
                         f("line_9", "Social insurance number 046454286", "u"),
                         f("reference", LUHN_OK, "l"), f("employer", "Quillfeather Analytics Inc.", "l")], docs)
    assert names(out) == ["reference", "employer"]


def test_luhn_invalid_nine_digits_kept_even_on_payslip():
    out = normalize.run([f("employee_id", "046454287", "p")], [doc("p", "payslip")])
    assert names(out) == ["employee_id"]


def test_t4_never_leaks_a_sin_shaped_value():
    """The ADR-005 5g compliance test: feed a T4 and an NOA, assert nothing SIN-shaped survives."""
    docs = [doc("t", "t4"), doc("n", "notice_of_assessment")]
    raw = [f("box_12", "046-454-286", "t"), f("box_14", 61200.0, "t"), f("sin_masked", "XXX XX4 286", "n"),
           f("taxpayer_number", "046 454 286", "n"), f("year", 2025, "n")]
    out = normalize.run(raw, docs)
    dumped = str([x.model_dump() for x in out])
    assert not re.search(r"\d{3}[ -]?\d{3}[ -]?\d{3}", dumped)
    assert names(out) == ["box_14", "year"]
