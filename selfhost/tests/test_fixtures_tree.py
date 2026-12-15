"""B4 generated fixtures (ADR-007 7a/7b): rendered documents, ground truth, expected outputs and variants.

Reads the committed tree in repo-root fixtures/ (the same files node --test reads) and checks it against the
generator. All people, employers, banks and numbers are synthetic.
"""
from __future__ import annotations

import io
import json
import re
from datetime import date, timedelta
from pathlib import Path

import pytest
from pypdf import PdfReader

from lease_pipeline.contract import Document, Field, Signal
from lease_pipeline.fixtures_gen import build, dl, mrz, payroll
from lease_pipeline.fixtures_gen.catalogue import RULE_IDS
from lease_pipeline.fixtures_gen.persona import Persona, seed_personas
from lease_pipeline.fixtures_gen.variants import OPERATORS

ROOT = build.FIXTURES
PERSONAS = sorted(p.name for p in (ROOT / "personas").iterdir())
VARIANTS = sorted(p.name for p in (ROOT / "variants").iterdir())
SPECIMEN = "SPECIMEN – SYNTHETIC TEST DOCUMENT"
MONEY = re.compile(r"-?\d{1,3}(?:,\d{3})*\.\d{2}")
REAL_BRANDS = ["RBC", "Royal Bank", "TD Bank", "Toronto-Dominion", "Scotiabank", "BMO", "Bank of Montreal", "CIBC",
               "Desjardins", "Tangerine", "Simplii", "National Bank", "Wealthsimple", "EQ Bank", "ADP", "Ceridian",
               "Dayforce", "Payworks", "Wagepoint", "Rogers", "Bell Canada", "Telus", "Loblaw", "Walmart"]


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def pdf_text(data: bytes) -> str:
    return "\n".join(p.extract_text(extraction_mode="layout") for p in PdfReader(io.BytesIO(data)).pages)


def lines(data: bytes) -> list[str]:
    return [re.sub(r"\s{2,}", "  ", ln).strip() for ln in pdf_text(data).splitlines() if ln.strip()]


def money(s: str) -> float:
    return float(s.replace(",", ""))


def persona(pid: str) -> Persona:
    return Persona.model_validate(load(ROOT / "personas" / pid / "persona.json"))


def manifest(base: Path) -> list[dict]:
    return load(base / "manifest.json")["documents"]


def doc_bytes(base: Path, d: dict) -> bytes:
    return (base / d["path"]).read_bytes()


def fields_of(base: Path, doc_id: str) -> dict[str, list]:
    out: dict[str, list] = {}
    for f in load(base / "expected" / "fields.json"):
        if f["docId"] == doc_id:
            out.setdefault(f["name"], []).append(f["value"])
    return out


def one(fs: dict, name: str):
    assert len(fs[name]) == 1, name
    return fs[name][0]


# ---------- tree, determinism, size ----------


def test_six_personas_and_all_operators_present():
    assert PERSONAS == [p.id for p in seed_personas()]
    assert {v.split("--", 1)[1] for v in VARIANTS} == set(OPERATORS)
    assert set(OPERATORS) == {
        "pdf_incremental_amount_edit", "mrz_digit_break", "second_id_dob_change", "payslip_net_change", "ytd_break",
        "same_session_issuers", "overlapping_statements_balance", "remove_deposit",
        "passport_printed_number_edit", "dl_number_day_edit", "payslip_cpp_shift", "bank_row_amount_edit",
        "institution_number_mismatch", "pdf_created_before_content",
        "second_id_name_change", "financial_name_change", "ytd_cpp_stall", "letter_salary_inflated",
        "letter_employer_change", "deposit_payer_conflict", "shared_font_subsets",
        "signed_pdf", "word_print_letter", "adp_payer", "split_deposit", "bonus_stub", "odsp_income",
        "nickname_transliteration", "two_employers_cpp", "dl_reissued_back"}


def test_rendering_is_byte_identical_across_runs():
    p = seed_personas()[0]
    build.clear_cache()
    a = build.render_persona(p)
    build.clear_cache()
    b = build.render_persona(p)
    assert a.keys() == b.keys() and all(a[k] == b[k] for k in a)


def test_committed_fixtures_are_current():
    """`make fixtures-check`: regenerating gives exactly the committed bytes."""
    assert build.check(ROOT) == []


def test_total_size_under_15_mb():
    total = sum(f.stat().st_size for f in ROOT.rglob("*") if f.is_file())
    assert total < 15 * 1024 * 1024, total


# ---------- documents: text layer, specimen marking, fictional issuers, templates ----------


@pytest.mark.parametrize("pid", PERSONAS)
def test_every_pdf_has_a_text_layer_and_ids_carry_specimen(pid):
    base = ROOT / "personas" / pid
    for d in manifest(base):
        data = doc_bytes(base, d)
        if d["path"].endswith(".pdf"):
            assert data.startswith(b"%PDF-")
            text = pdf_text(data)
            assert len(text.strip()) > 80, d["id"]
            if d["type"] in ("passport", "drivers_licence"):
                assert SPECIMEN in text, d["id"]
        else:
            assert data[:3] == b"\xff\xd8\xff" and d["role"] in ("photo_variant", "back") and d["type"] in (
                "passport", "drivers_licence")


def test_no_real_brands_anywhere():
    for f in ROOT.rglob("*"):
        if not f.is_file():
            continue
        text = pdf_text(f.read_bytes()) if f.suffix == ".pdf" else f.read_text("utf-8") if f.suffix == ".json" else ""
        for brand in REAL_BRANDS:
            assert not re.search(rf"\b{re.escape(brand)}\b", text), (f, brand)


def test_at_least_two_issuer_templates_per_document_type():
    seen: dict[str, set] = {}
    for pid in PERSONAS:
        for d in manifest(ROOT / "personas" / pid):
            if d["role"] == "primary":
                seen.setdefault(d["type"], set()).add(d["template"])
    one_layout = {"t4", "notice_of_assessment", "credit_report"}  # B14: one fictional layout each, label-based reader
    assert set(seen) == {"passport", "drivers_licence", "payslip", "bank_statement", "employment_letter"} | one_layout
    assert all(len(t) >= 2 for k, t in seen.items() if k not in one_layout), seen
    assert all(len(seen[k]) == 1 for k in one_layout), seen


@pytest.mark.parametrize("pid", PERSONAS)
def test_photo_variants_for_each_id(pid):
    docs = manifest(ROOT / "personas" / pid)
    for d in docs:
        if d["role"] == "primary" and d["type"] in ("passport", "drivers_licence"):
            photos = [x for x in docs if x["role"] == "photo_variant" and x["of"] == d["id"]]
            assert {x["degradation"] for x in photos} == {"tilt", "blur"}


# ---------- MRZ ----------


@pytest.mark.parametrize("pid", PERSONAS)
def test_clean_mrz_valid_and_in_text_layer(pid):
    base, p = ROOT / "personas" / pid, persona(pid)
    l1, l2 = p.passport.mrz
    assert all(mrz.verify_td3(l1, l2).values())
    assert one(fields_of(base, "passport"), "mrz") == f"{l1}\n{l2}"
    d = next(x for x in manifest(base) if x["id"] == "passport")
    assert l1 in pdf_text(doc_bytes(base, d)).replace(" ", "")


def test_mrz_digit_break_variant_invalid_exactly_where_it_says():
    v = next(x for x in VARIANTS if x.endswith("--mrz_digit_break"))
    base = ROOT / "variants" / v
    meta = load(base / "variant.json")
    l1, l2 = one(fields_of(base, "passport"), "mrz").split("\n")
    result = mrz.verify_td3(l1, l2)
    assert [k for k, ok in result.items() if not ok] == [meta["mrzBreak"]]
    d = next(x for x in manifest(base) if x["id"] == "passport")
    assert l2 in pdf_text(doc_bytes(base, d)).replace(" ", "")


# ---------- Ontario DL ----------


@pytest.mark.parametrize("pid", PERSONAS)
def test_dl_number_encodes_initial_yy_dd(pid):
    base, p = ROOT / "personas" / pid, persona(pid)
    if p.drivers_licence is None:
        assert p.income_type == "newcomer_thin_file"
        return
    fs = fields_of(base, "drivers_licence")
    number, dob = one(fs, "licenceNumber"), date.fromisoformat(one(fs, "dateOfBirth"))
    assert number == p.drivers_licence.number
    assert dl.decode_ontario_dl(number) == {"initial": mrz.mrz_name(p.identity.family_name)[0],
                                            "yy": dob.strftime("%y"), "dd": dob.strftime("%d")}
    d = next(x for x in manifest(base) if x["id"] == "drivers_licence")
    assert number in pdf_text(doc_bytes(base, d))


# ---------- payslips ----------


def payslips(base: Path) -> list[dict]:
    return [d for d in manifest(base) if d["type"] == "payslip"]


@pytest.mark.parametrize("pid", PERSONAS)
def test_payslip_arithmetic_and_text(pid):
    base = ROOT / "personas" / pid
    for d in payslips(base):
        fs = fields_of(base, d["id"])
        g, c, e, t, n = (one(fs, k) for k in ("gross", "cpp", "ei", "tax", "net"))
        assert round(g - c - e - t, 2) == n
        assert round(c + e + t, 2) == one(fs, "totalDeductions")
        assert round(one(fs, "ytdGross") - one(fs, "ytdCpp") - one(fs, "ytdEi") - one(fs, "ytdTax"), 2) == one(
            fs, "ytdNet")
        text = pdf_text(doc_bytes(base, d))
        for k in ("gross", "net", "cpp", "ei", "tax", "ytdGross"):
            assert f"{one(fs, k):,.2f}" in text, (d["id"], k)
        for k in ("employer", "employee", "payDate"):
            assert str(one(fs, k)) in text, (d["id"], k)


@pytest.mark.parametrize("pid", PERSONAS)
def test_payslips_consecutive_with_ytd_progression(pid):
    base, p = ROOT / "personas" / pid, persona(pid)
    by_employer: dict[str, list] = {}
    for d in payslips(base):
        fs = fields_of(base, d["id"])
        by_employer.setdefault(one(fs, "employer"), []).append(fs)
    assert len(by_employer) == len(p.employers)
    for stubs in by_employer.values():
        assert len(stubs) >= 2
        stubs.sort(key=lambda fs: one(fs, "payDate"))
        for a, b in zip(stubs, stubs[1:]):
            assert date.fromisoformat(one(b, "payPeriodStart")) == date.fromisoformat(one(a, "payPeriodEnd")) + \
                timedelta(days=1)
            for k in ("Gross", "Cpp", "Ei", "Tax", "Net"):
                assert round(one(a, "ytd" + k) + one(b, k.lower()), 2) == one(b, "ytd" + k), k


@pytest.mark.parametrize("pid", PERSONAS)
def test_persona_cpp_ei_follow_2026_rates(pid):
    p = persona(pid)
    for s in p.pay_stubs:
        assert payroll.js_plausible(payroll.Stub(
            payroll.Period(s.period_start, s.period_end, s.pay_date), round(s.gross * 100), round(s.cpp * 100),
            round(s.ei * 100), round(s.tax * 100), round(s.net * 100), round(s.ytd_gross * 100), 0, 0, 0, 0, 0),
            s.schedule), s


# ---------- bank statements ----------


def statements(base: Path) -> list[dict]:
    return [d for d in manifest(base) if d["type"] == "bank_statement"]


ROW = re.compile(r"^(\d{4}-\d{2}-\d{2}|\d{2} [A-Z][a-z]{2} \d{4})\s+(.+?)\s+(-?[\d,]+\.\d{2})\s+(-?[\d,]+\.\d{2})$")


def statement_rows(data: bytes) -> tuple[float, float, list[tuple[str, str, float, float]]]:
    """(opening, closing, rows of (date, description, |amount|, balance)) read from the PDF text layer."""
    ls = lines(data)
    opening = money(MONEY.findall(next(x for x in ls if x.startswith("Opening balance")))[-1])
    closing = money(MONEY.findall(next(x for x in ls if x.startswith("Closing balance")))[-1])
    rows = []
    for ln in ls:
        m = ROW.match(ln)
        if m:
            rows.append((m[1], m[2], abs(money(m[3])), money(m[4])))
    return opening, closing, rows


def check_statement(data: bytes, st) -> None:
    """The PDF shows exactly the ground-truth transactions, and the running balance adds up."""
    opening, closing, rows = statement_rows(data)
    assert (opening, closing) == (st.opening_balance, st.closing_balance), st.id
    assert len(rows) == len(st.transactions) > 0, st.id
    bal = opening
    for (day, desc, amt, after), t in zip(rows, st.transactions):
        assert day in (t.date.isoformat(), t.date.strftime("%d %b %Y")) and desc == t.description
        assert amt == abs(t.amount)
        bal = round(bal + t.amount, 2)
        assert bal == after == t.balance, (st.id, desc)
    assert bal == closing


@pytest.mark.parametrize("pid", PERSONAS)
def test_bank_running_balance(pid):
    base, p = ROOT / "personas" / pid, persona(pid)
    sts = statements(base)
    assert 1 <= len(sts) <= 3 and len(sts) == len(p.statements)
    by_id = {s.id: s for s in p.statements}
    for d in sts:
        check_statement(doc_bytes(base, d), by_id[d["id"]])
    for a, b in zip(p.statements, p.statements[1:]):
        assert a.closing_balance == b.opening_balance and b.period_start == a.period_end + timedelta(days=1)


@pytest.mark.parametrize("pid", PERSONAS)
def test_payroll_deposits_equal_net_pay(pid):
    p = persona(pid)
    covered = [(s.period_start, s.period_end) for s in p.statements]
    for stub in p.pay_stubs:
        if not any(a <= stub.pay_date <= b for a, b in covered):
            continue
        st = next(s for s in p.statements if s.period_start <= stub.pay_date <= s.period_end)
        credits = [t.amount for t in st.transactions if t.date == stub.pay_date and t.kind == "payroll"
                   and t.employer == stub.employer]
        assert credits and round(sum(credits), 2) == stub.net, stub
    assert all(any(a <= s.pay_date <= b for a, b in covered) for s in p.pay_stubs if s.rendered)
    # and the deposit Fields the bank statements carry are exactly the payroll/benefit credits
    base = ROOT / "personas" / pid
    deposits = sorted(f["value"] for f in load(base / "expected" / "fields.json") if f["name"] == "deposit")
    assert deposits == sorted(t.amount for s in p.statements for t in s.transactions if t.kind in ("payroll", "odsp"))


# ---------- expected outputs validate against the contract ----------


def all_bases() -> list[Path]:
    return [ROOT / "personas" / p for p in PERSONAS] + [ROOT / "variants" / v for v in VARIANTS]


@pytest.mark.parametrize("base", all_bases(), ids=lambda b: b.name)
def test_expected_json_validates_against_contract(base):
    docs = [Document.model_validate(x) for x in load(base / "expected" / "documents.json")]
    ids = {d.id for d in docs}
    assert {d["id"] for d in manifest(base)} == ids
    for x in load(base / "expected" / "fields.json"):
        assert Field.model_validate(x).doc_id in ids
    sig = [Signal.model_validate(x) for x in load(base / "expected" / "signals.json")]
    assert {s.rule_id for s in sig} <= set(RULE_IDS)
    for d in manifest(base):
        assert next(x for x in docs if x.id == d["id"]).sha256 == build.sha256(doc_bytes(base, d))


@pytest.mark.parametrize("pid", PERSONAS)
def test_nothing_fires_on_clean_personas(pid):
    sig = [Signal.model_validate(x) for x in load(ROOT / "personas" / pid / "expected" / "signals.json")]
    assert sig and not [s.rule_id for s in sig if s.status == "fired"]


@pytest.mark.parametrize("v", VARIANTS)
def test_variant_json_and_expected_signals(v):
    base = ROOT / "variants" / v
    meta = load(base / "variant.json")
    pid, op = v.split("--", 1)
    assert meta["operator"] == op and meta["persona"] == pid and meta["kind"] in ("tamper", "tricky")
    assert set(meta["expectedSignals"]) <= set(RULE_IDS) and set(meta["mustNotFire"]) <= set(RULE_IDS)
    assert not set(meta["expectedSignals"]) & set(meta["mustNotFire"])
    if meta["kind"] == "tamper":
        assert meta["expectedSignals"] and set(meta["expectedSignals"]) | set(meta["mustNotFire"]) == set(RULE_IDS)
    else:
        assert meta["expectedSignals"] == [] and set(meta["mustNotFire"]) == set(RULE_IDS)
    sig = [Signal.model_validate(x) for x in load(base / "expected" / "signals.json")]
    assert sorted(s.rule_id for s in sig if s.status == "fired") == sorted(meta["expectedSignals"])
    assert {s.rule_id for s in sig if s.status == "abstained"} >= set(meta.get("expectedAbstain", []))
    assert meta["changed"], "a variant must change at least one document"
    clean = {d["id"]: d for d in manifest(ROOT / "personas" / pid)}
    for d in manifest(base):
        if d["id"] in meta["changed"]:
            assert d["path"].startswith("docs/")
            assert d["id"] not in clean or doc_bytes(base, d) != doc_bytes(ROOT / "personas" / pid, clean[d["id"]])
        else:
            assert d["path"].startswith("../../personas/")


def variant(op: str) -> Path:
    return ROOT / "variants" / next(x for x in VARIANTS if x.endswith("--" + op))


def doc(base: Path, doc_id: str) -> bytes:
    return doc_bytes(base, next(d for d in manifest(base) if d["id"] == doc_id))


# ---------- tamper operators ----------


def test_pdf_incremental_amount_edit_appends_a_revision():
    base = variant("pdf_incremental_amount_edit")
    meta = load(base / "variant.json")
    pid = meta["persona"]
    target = meta["changed"][0]
    orig, edited = doc(ROOT / "personas" / pid, target), doc(base, target)
    assert edited.startswith(orig) and edited.count(b"%%EOF") == orig.count(b"%%EOF") + 1
    assert meta["from"] in pdf_text(orig) and meta["to"] in pdf_text(edited) and meta["from"] not in pdf_text(edited)


def test_second_id_dob_change_keeps_dl_number_consistent():
    base = variant("second_id_dob_change")
    fs = fields_of(base, "drivers_licence")
    dob, number = date.fromisoformat(one(fs, "dateOfBirth")), one(fs, "licenceNumber")
    p = persona(load(base / "variant.json")["persona"])
    assert dob != p.identity.date_of_birth
    assert dl.decode_ontario_dl(number)["yy"] == dob.strftime("%y")
    assert dl.decode_ontario_dl(number)["dd"] == dob.strftime("%d")
    assert one(fields_of(base, "passport"), "dateOfBirth") == p.identity.date_of_birth.isoformat()


def test_payslip_net_change_breaks_arithmetic_and_deposit():
    base = variant("payslip_net_change")
    target = load(base / "variant.json")["changed"][0]
    fs = fields_of(base, target)
    assert round(one(fs, "gross") - one(fs, "totalDeductions"), 2) != one(fs, "net")
    p = persona(load(base / "variant.json")["persona"])
    credits = [t.amount for s in p.statements for t in s.transactions if t.kind == "payroll"]
    assert one(fs, "net") not in credits


def test_ytd_break_keeps_each_stub_arithmetic():
    base = variant("ytd_break")
    target = load(base / "variant.json")["changed"][0]
    fs = fields_of(base, target)
    assert round(one(fs, "gross") - one(fs, "totalDeductions"), 2) == one(fs, "net")
    assert round(one(fs, "ytdGross") - one(fs, "ytdCpp") - one(fs, "ytdEi") - one(fs, "ytdTax"), 2) == one(fs,
                                                                                                         "ytdNet")
    stubs = sorted((fields_of(base, d["id"]) for d in payslips(base)), key=lambda f: one(f, "payDate"))
    prev = stubs[stubs.index(fs) - 1]
    assert round(one(prev, "ytdGross") + one(fs, "gross"), 2) != one(fs, "ytdGross")


def pdf_meta(base: Path) -> list[tuple[str, str, str]]:
    out = []
    for d in load(base / "expected" / "documents.json"):
        if d["source"] == "pdf_text":
            m = d["pdfMeta"]
            out.append((m["issuer"], m["producer"], m["creationDate"]))
    return out


def within_24h(a: str, b: str) -> bool:
    from datetime import datetime
    return abs(datetime.fromisoformat(a) - datetime.fromisoformat(b)) <= timedelta(hours=24)


def same_tool_across_issuers(base: Path) -> bool:
    m = pdf_meta(base)
    return any(x[0] != y[0] and x[1] == y[1] and within_24h(x[2], y[2]) for x in m for y in m)


@pytest.mark.parametrize("pid", PERSONAS)
def test_clean_personas_do_not_share_a_tool_across_issuers(pid):
    assert not same_tool_across_issuers(ROOT / "personas" / pid)


def test_same_session_issuers_share_tool_within_24h():
    assert same_tool_across_issuers(variant("same_session_issuers"))


def test_overlapping_statements_disagree_on_balance():
    base = variant("overlapping_statements_balance")
    by_date: dict[str, set] = {}
    for d in statements(base):
        _, _, rows = statement_rows(doc_bytes(base, d))
        for day, _, _, bal in rows:
            by_date.setdefault(day, set()).add(bal)
    assert any(len(b) > 1 for b in by_date.values())


def test_remove_deposit_balance_still_consistent():
    base = variant("remove_deposit")
    meta = load(base / "variant.json")
    pv = Persona.model_validate(load(base / "persona.json"))
    target = next(c for c in meta["changed"] if c.startswith("bank_statement"))
    st = next(s for s in pv.statements if s.id == target)
    check_statement(doc(base, target), st)
    assert meta["removedDeposit"]["amount"] not in [t.amount for t in st.transactions if t.kind == "payroll"]


def test_passport_printed_number_edit_changes_the_page_not_the_mrz():
    base = variant("passport_printed_number_edit")
    fs = fields_of(base, "passport")
    l2 = one(fs, "mrz").split("\n")[1]
    assert one(fs, "documentNumber") != l2[0:9].replace("<", "")
    assert all(mrz.verify_td3(*one(fs, "mrz").split("\n")).values())


def test_dl_number_day_edit_changes_only_the_day_digits():
    base = variant("dl_number_day_edit")
    pid = load(base / "variant.json")["persona"]
    old, new = one(fields_of(ROOT / "personas" / pid, "drivers_licence"), "licenceNumber"), \
        one(fields_of(base, "drivers_licence"), "licenceNumber")
    assert old[:-2] == new[:-2] and old[-2:] != new[-2:]
    assert one(fields_of(base, "drivers_licence"), "dateOfBirth") == \
        one(fields_of(ROOT / "personas" / pid, "drivers_licence"), "dateOfBirth")


def test_payslip_cpp_shift_keeps_arithmetic_and_ytd():
    base = variant("payslip_cpp_shift")
    target = load(base / "variant.json")["changed"][0]
    fs = fields_of(base, target)
    assert round(one(fs, "gross") - one(fs, "totalDeductions"), 2) == one(fs, "net")
    assert round(one(fs, "cpp") + one(fs, "ei") + one(fs, "tax"), 2) == one(fs, "totalDeductions")
    assert round(one(fs, "ytdGross") - one(fs, "ytdCpp") - one(fs, "ytdEi") - one(fs, "ytdTax"), 2) == one(fs,
                                                                                                         "ytdNet")
    stubs = sorted((fields_of(base, d["id"]) for d in payslips(base)), key=lambda f: one(f, "payDate"))
    prev = stubs[stubs.index(fs) - 1]
    assert round(one(prev, "ytdCpp") + one(fs, "cpp"), 2) == one(fs, "ytdCpp")


def test_bank_row_amount_edit_breaks_the_running_balance_once():
    base = variant("bank_row_amount_edit")
    meta = load(base / "variant.json")
    target = next(c for c in meta["changed"] if c.startswith("bank_statement"))
    pv = Persona.model_validate(load(base / "persona.json"))
    st = next(s for s in pv.statements if s.id == target)
    bal, breaks = round(st.opening_balance * 100), 0
    for t in st.transactions:
        bal += round(t.amount * 100)
        breaks += bal != round(t.balance * 100)
        bal = round(t.balance * 100)
    assert breaks == 1
    assert f"{abs(meta['editedRow']['to']):,.2f}" in pdf_text(doc(base, target))


def test_institution_number_mismatch_and_pdf_created_before_content():
    base = variant("institution_number_mismatch")
    for d in statements(base):
        assert one(fields_of(base, d["id"]), "institutionNumber") == "003"
    base = variant("pdf_created_before_content")
    meta = load(base / "variant.json")
    (target,) = meta["changed"]
    d = next(x for x in load(base / "expected" / "documents.json") if x["id"] == target)
    end = one(fields_of(base, target), "periodEnd")
    assert d["pdfMeta"]["creationDate"][:10] < end and d["pdfMeta"]["creationDate"] == d["pdfMeta"]["modDate"]



# ---------- B8b cross-document tamper operators ----------


def test_second_id_name_change_keeps_dl_number_and_dob_consistent():
    base = variant("second_id_name_change")
    fs = fields_of(base, "drivers_licence")
    p = persona(load(base / "variant.json")["persona"])
    assert one(fs, "name") == "Chantal Marie Tremblay" != p.identity.legal_name
    number = one(fs, "licenceNumber")
    assert dl.decode_ontario_dl(number)["initial"] == "T"
    assert dl.decode_ontario_dl(number)["yy"] == p.identity.date_of_birth.strftime("%y")
    assert one(fs, "dateOfBirth") == p.identity.date_of_birth.isoformat()
    assert set(load(base / "variant.json")["changed"]) == {  # the back's barcode follows the (fake) card
        "drivers_licence", "drivers_licence-photo-tilt", "drivers_licence-photo-blur", "drivers_licence-back",
        "drivers_licence-back-photo-tilt"}


def test_financial_name_change_only_touches_financial_documents():
    base = variant("financial_name_change")
    meta = load(base / "variant.json")
    assert meta["changed"] and all(c.startswith("bank_statement") for c in meta["changed"])
    for c in meta["changed"]:
        assert one(fields_of(base, c), "accountHolder") == "Gerald Thornbury"


def test_ytd_cpp_stall_keeps_every_total():
    base = variant("ytd_cpp_stall")
    (target,) = load(base / "variant.json")["changed"]
    fs = fields_of(base, target)
    assert round(one(fs, "gross") - one(fs, "totalDeductions"), 2) == one(fs, "net")
    assert round(one(fs, "ytdGross") - one(fs, "ytdCpp") - one(fs, "ytdEi") - one(fs, "ytdTax"), 2) == one(fs,
                                                                                                         "ytdNet")
    emp = one(fs, "employer")
    stubs = sorted((fields_of(base, d["id"]) for d in payslips(base) if one(fields_of(base, d["id"]), "employer")
                    == emp), key=lambda f: one(f, "payDate"))
    prev = stubs[stubs.index(fs) - 1]
    assert one(prev, "ytdCpp") == one(fs, "ytdCpp") and one(fs, "cpp") > 0


def test_letter_salary_inflated_and_letter_employer_change():
    base = variant("letter_salary_inflated")
    assert load(base / "variant.json")["changed"] == ["employment_letter"]
    p = persona("p06")
    assert one(fields_of(base, "employment_letter"), "annualSalary") == round(p.employers[0].annual_salary * 1.3, 2)
    base = variant("letter_employer_change")
    assert load(base / "variant.json")["changed"] == ["employment_letter"]
    assert one(fields_of(base, "employment_letter"), "employer") == "Ashgrove Distribution Ltd."
    assert {one(fields_of(base, d["id"]), "employer") for d in payslips(base)} == {persona("p02").employers[0]
                                                                                   .legal_name}


def test_deposit_payer_conflict_keeps_amounts():
    base = variant("deposit_payer_conflict")
    pv = Persona.model_validate(load(base / "persona.json"))
    clean = persona("p01")
    pay = lambda p: [(t.date, t.amount) for s in p.statements for t in s.transactions if t.kind == "payroll"]  # noqa
    assert pay(pv) == pay(clean)
    descs = {t.description for s in pv.statements for t in s.transactions if t.kind == "payroll"}
    assert descs and all("QUILLFEATHER HOLDINGS" in d for d in descs)


def test_shared_font_subsets_across_issuers_only():
    base = variant("shared_font_subsets")
    docs = {d["id"]: d for d in load(base / "expected" / "documents.json")}
    subsets = {i: (d["pdfMeta"] or {}).get("fontSubsets") for i, d in docs.items() if d["source"] == "pdf_text"}
    fin = [i for i in subsets if i.startswith(("payslip", "bank_statement"))]
    assert fin and len({subsets[i] for i in fin}) == 1 and subsets[fin[0]].startswith("AAAAAA+")
    assert len({docs[i]["pdfMeta"]["producer"] for i in fin}) == 2   # each issuer's own software
    assert subsets["employment_letter"] is None and subsets["passport"] is None
    for pid in PERSONAS:  # clean personas use the standard (non-embedded) fonts
        for d in load(ROOT / "personas" / pid / "expected" / "documents.json"):
            assert "fontSubsets" not in (d["pdfMeta"] or {})


# ---------- tricky variants ----------


def test_signed_pdf_has_a_valid_signature():
    from pyhanko.pdf_utils.reader import PdfFileReader
    from pyhanko.sign.validation import validate_pdf_signature
    from pyhanko_certvalidator import ValidationContext

    base = variant("signed_pdf")
    data = doc(base, load(base / "variant.json")["changed"][0])
    r = PdfFileReader(io.BytesIO(data))
    assert len(r.embedded_signatures) == 1
    status = validate_pdf_signature(r.embedded_signatures[0], ValidationContext(allow_fetching=False))
    assert status.intact and status.valid


def test_word_print_letter_metadata():
    base = variant("word_print_letter")
    target = load(base / "variant.json")["changed"][0]
    info = PdfReader(io.BytesIO(doc(base, target))).metadata
    assert "Word" in info.creator and "Print To PDF" in info.producer


def test_adp_payer_and_split_deposit():
    p = persona(load(variant("adp_payer") / "variant.json")["persona"])
    pv = Persona.model_validate(load(variant("adp_payer") / "persona.json"))
    payers = {t.description for s in pv.statements for t in s.transactions if t.kind == "payroll"}
    assert all("MAPLE PAYROLL" in d for d in payers) and pv.employers[0].payroll_provider
    assert p.employers[0].payroll_provider is None
    ps = Persona.model_validate(load(variant("split_deposit") / "persona.json"))
    for stub in ps.pay_stubs:
        parts = [t.amount for s in ps.statements for t in s.transactions
                 if t.kind == "payroll" and t.date == stub.pay_date]
        if parts:
            assert len(parts) == 2 and round(sum(parts), 2) == stub.net


def test_bonus_stub_annualises_above_letter_salary():
    base = variant("bonus_stub")
    target = load(base / "variant.json")["changed"][0]
    fs = fields_of(base, target)
    assert one(fs, "bonus") > 0
    salary = one(fields_of(base, "employment_letter"), "annualSalary")
    assert one(fs, "gross") * payroll.PERIODS[one(fs, "frequency")] > 1.2 * salary


def test_two_employers_cpp_combined_over_max_each_under():
    base = variant("two_employers_cpp")
    r = payroll.RATES[2026]
    cap = round((r.ympe - r.exemption) * r.cpp, 2)
    last: dict[str, float] = {}
    for d in sorted(payslips(base), key=lambda d: one(fields_of(base, d["id"]), "payDate")):
        fs = fields_of(base, d["id"])
        last[one(fs, "employer")] = one(fs, "ytdCpp")
    assert len(last) == 2 and all(v < cap for v in last.values()) and sum(last.values()) > cap


def test_odsp_and_nickname_variants():
    po = Persona.model_validate(load(variant("odsp_income") / "persona.json"))
    kinds = {t.kind for s in po.statements for t in s.transactions}
    assert {"odsp", "payroll"} <= kinds and po.income_type == "odsp"
    pn = Persona.model_validate(load(variant("nickname_transliteration") / "persona.json"))
    assert pn.identity.name_on_financial_docs in pn.identity.alternate_names


def test_makefile_has_fixture_targets():
    text = (build.REPO / "Makefile").read_text()
    assert re.search(r"^fixtures:", text, re.M) and re.search(r"^fixtures-check:", text, re.M)
    assert "lease_pipeline.fixtures_gen --check" in text


def test_regenerating_keeps_engine_output(tmp_path):
    """`make fixtures` rewrites personas/ and variants/ but keeps what engines wrote there (fixtures/**/ocr/, written
    by fixtures_gen.ocr_layers; fixtures/**/barcode/, by fixtures_gen.barcodes): the generator does not run them."""
    from lease_pipeline.fixtures_gen.build import write

    kept = [tmp_path / "personas" / "p01" / "ocr" / "x.json", tmp_path / "variants" / "v" / "barcode" / "y.json"]
    for k in kept:
        k.parent.mkdir(parents=True)
        k.write_text("{}")
    (tmp_path / "personas" / "p01" / "stale.json").write_text("{}")
    write(tmp_path, {"personas/p01/manifest.json": b"{}"})
    assert all(k.read_text() == "{}" for k in kept)
    assert not (tmp_path / "personas" / "p01" / "stale.json").exists()
    assert (tmp_path / "personas" / "p01" / "manifest.json").exists()



# ---------- B6d: licence backs (PDF417, AAMVA) ----------

def _barcode(base, doc_id):
    from lease_pipeline.extractors import aamva
    d = next(x for x in manifest(base) if x["id"] == doc_id)
    return {f.name: f.value for f in aamva.fields(doc_id, json.loads(
        (base / d["path"]).resolve().parent.parent.joinpath("barcode", doc_id + ".json").read_text())["text"])}


@pytest.mark.parametrize("pid", PERSONAS)
def test_each_licence_has_a_back_and_its_barcode_matches_the_front(pid):
    base = ROOT / "personas" / pid
    docs = {d["id"]: d for d in manifest(base)}
    if "drivers_licence" not in docs:
        assert "drivers_licence-back" not in docs
        return
    back, tilt = docs["drivers_licence-back"], docs["drivers_licence-back-photo-tilt"]
    assert (back["role"], back["of"], tilt["role"], tilt["of"]) == ("back", "drivers_licence", "photo_variant",
                                                                     "drivers_licence-back")
    exp = {f["name"]: f["value"] for f in load(base / "expected" / "fields.json") if f["docId"] == "drivers_licence"}
    for doc_id in ("drivers_licence-back", "drivers_licence-back-photo-tilt"):
        code = _barcode(base, doc_id)
        assert code["barcodeLicenceNumber"] == exp["licenceNumber"]
        assert code["barcodeDateOfBirth"] == exp["dateOfBirth"]
        assert (code["barcodeIssueDate"], code["barcodeExpiryDate"]) == (exp["issueDate"], exp["expiryDate"])


def test_dl_number_day_edit_back_keeps_the_real_number():
    base = variant("dl_number_day_edit")
    meta = load(base / "variant.json")
    assert _barcode(base, "drivers_licence-back")["barcodeLicenceNumber"] == meta["from"] != meta["to"]


def test_dl_reissued_back_differs_only_in_what_a_new_card_changes():
    base = variant("dl_reissued_back")
    exp = {f["name"]: f["value"] for f in load(base / "expected" / "fields.json") if f["docId"] == "drivers_licence"}
    code = _barcode(base, "drivers_licence-back")
    assert code["barcodeLicenceNumber"] == exp["licenceNumber"] and code["barcodeDateOfBirth"] == exp["dateOfBirth"]
    assert code["barcodeIssueDate"] < exp["issueDate"] and code["barcodeExpiryDate"] < exp["expiryDate"]
    assert load(base / "variant.json")["kind"] == "tricky"
