"""Tamper and tricky variant operators (ADR-007 7b).

Tamper operators must make their expected ADR-004 signal fire and nothing else, so each one keeps every other
relationship intact (e.g. a changed DOB on the licence comes with a licence number re-derived from it, so only
X-ID-02 fires and not D-DL-01). Tricky operators are legitimate documents that must not fire anything (they may
make a rule abstain).

Operators work at three levels: the persona *spec* (then re-derived: bonus, split deposit, payer, as-of date), the
finalized persona (printed values, statements), or the rendered bytes (incremental PDF update, signature).
"""
from __future__ import annotations

import io
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from unittest import mock

from . import dl as dlmod
from . import mrz as mrzmod
from .build import Doc, Options
from .pdfkit import Meta, iso_local
from .persona import (NOVEMBER, PAYROLL_PROVIDER, Address, Bonus, Employer, Persona, Statement, _rng, finalize,
                      seed_specs, statements_from)


@dataclass(frozen=True)
class Operator:
    name: str
    persona: str
    kind: str  # tamper | tricky
    expected: tuple[str, ...]
    description: str
    abstain: tuple[str, ...] = ()


OPERATORS: dict[str, Operator] = {o.name: o for o in [
    # ---- tamper
    Operator("pdf_incremental_amount_edit", "p01", "tamper", ("D-PDF-01",),
             "Salary in the employment letter changed with an incremental PDF update (+3.8%, under the X-INC-01 "
             "threshold)."),
    Operator("mrz_digit_break", "p02", "tamper", ("D-MRZ-01",),
             "Passport MRZ document-number check digit wrong (composite recomputed, so only that digit fails)."),
    Operator("second_id_dob_change", "p05", "tamper", ("X-ID-02",),
             "Date of birth on the driver's licence one day later than on the passport; licence number re-derived "
             "from the changed date so D-DL-01 stays consistent."),
    Operator("payslip_net_change", "p01", "tamper", ("D-PAY-01", "X-PAY-01"),
             "Net pay on the latest payslip raised by $150.00; gross, deductions and YTD unchanged; the bank "
             "deposit still shows the real net."),
    Operator("ytd_break", "p02", "tamper", ("X-YTD-01",),
             "Latest payslip YTD gross (and YTD net) raised by one period's gross: each stub still adds up, but "
             "YTD no longer progresses from the previous stub."),
    Operator("same_session_issuers", "p01", "tamper", ("X-META-01",),
             "Payslips, bank statements and employment letter all produced by the same editing tool within one "
             "hour, the evening before the application."),
    Operator("overlapping_statements_balance", "p01", "tamper", ("X-DATE-03",),
             "Extra statement covering 15 Feb to 14 Mar with the same transactions but every balance $1,500.00 "
             "higher (internally consistent)."),
    Operator("remove_deposit", "p02", "tamper", ("X-PAY-01",),
             "Latest payroll deposit removed from the last bank statement; running balance recomputed so the "
             "statement still adds up."),
    Operator("passport_printed_number_edit", "p06", "tamper", ("D-MRZ-02",),
             "Passport number on the printed data page changed in its last digit; the machine-readable zone (and "
             "all its check digits) still carries the original number."),
    Operator("dl_number_day_edit", "p04", "tamper", ("D-DL-01", "D-DL-02"),
             "Driver's licence number changed in its last two digits (the day of birth), while the printed date "
             "of birth is unchanged; the barcode on the back still carries the real number."),
    Operator("payslip_cpp_shift", "p06", "tamper", ("D-PAY-02",),
             "Latest payslip shows 30% less CPP and the same amount more income tax (current and year to date): "
             "every total still adds up, but CPP no longer follows the 2026 rate."),
    Operator("bank_row_amount_edit", "p04", "tamper", ("D-BANK-01",),
             "One purchase on the latest bank statement raised by $100.00 while the printed running balances "
             "are unchanged."),
    Operator("institution_number_mismatch", "p03", "tamper", ("D-BANK-02",),
             "Bank statements print institution number 003, which belongs to another bank than the one named on "
             "the statement."),
    Operator("pdf_created_before_content", "p02", "tamper", ("D-PDF-02",),
             "Latest bank statement PDF created on 20 March, eleven days before the end of the statement period "
             "it covers."),
    Operator("second_id_name_change", "p01", "tamper", ("X-ID-01",),
             "Driver's licence printed in another person's name (Chantal Marie Tremblay); licence number "
             "re-derived from the printed surname so D-DL-01 stays consistent; date of birth unchanged."),
    Operator("financial_name_change", "p04", "tamper", ("X-ID-04",),
             "Bank statements printed for another account holder (Gerald Thornbury) than the person on the "
             "passport and driver's licence."),
    Operator("ytd_cpp_stall", "p05", "tamper", ("X-YTD-04",),
             "Latest Orchard Lane payslip: year-to-date CPP left at the previous stub's amount and the difference "
             "moved to year-to-date tax, so every total still adds up but YTD CPP no longer progresses."),
    Operator("letter_salary_inflated", "p06", "tamper", ("X-INC-01",),
             "Employment letter states $62,400.00 a year (+30%) while the monthly payslips pay $48,000.00 a year."),
    Operator("letter_employer_change", "p02", "tamper", ("X-EMP-01",),
             "Employment letter names another employer (Ashgrove Distribution Ltd.) than the payslips."),
    Operator("deposit_payer_conflict", "p01", "tamper", ("X-PAY-02",),
             "Payroll deposits on the bank statements come from Quillfeather Holdings Ltd., neither the employer "
             "on the payslips nor a payroll provider; amounts unchanged."),
    Operator("shared_font_subsets", "p06", "tamper", ("X-META-02",),
             "Payslips and bank statements typeset with the same embedded TrueType subsets (one template), while "
             "their files still name each issuer's own software."),
    # ---- tricky (legitimate)
    Operator("signed_pdf", "p01", "tricky", (),
             "Employment letter digitally signed (pyHanko, self-signed test certificate): the signature is an "
             "incremental update, and signed PDFs are exempt from D-PDF-01."),
    Operator("word_print_letter", "p05", "tricky", (),
             "Employment letter typed in a word processor and printed to PDF (no letterhead, Word metadata)."),
    Operator("adp_payer", "p01", "tricky", (),
             "Payroll deposits come from a payroll provider (Maple Payroll Co.), not the employer's name.",
             abstain=("X-PAY-02",)),
    Operator("split_deposit", "p01", "tricky", (),
             "Each net pay arrives as two deposits on the same day that add up to the net."),
    Operator("bonus_stub", "p01", "tricky", (),
             "Latest payslip includes a $1,500.00 bonus: annualised gross is far above the letter salary, but the "
             "regular pay matches it."),
    Operator("odsp_income", "p03", "tricky", (),
             "ODSP recipient with part-time earnings (allowed under ODSP): ODSP deposits plus payroll deposits."),
    Operator("dl_reissued_back", "p03", "tricky", (),
             "Back of the licence photographed from the previous card: its barcode has the earlier issue and expiry "
             "dates and the old address; number, name and date of birth are the same as on the front."),
    Operator("nickname_transliteration", "p03", "tricky", (),
             "Bank statements use another transliteration of the name (Wei-Lin Zhang vs passport ZHANG, WEILIN)."),
    Operator("two_employers_cpp", "p05", "tricky", (),
             "Two employers each deduct CPP up to their own limit: combined YTD CPP is over the annual maximum, "
             "each employer's is under it (November payslips)."),
]}


def _spec(pid: str) -> Persona:
    return next(p for p in seed_specs() if p.id == pid).model_copy(deep=True)


def _last_rendered(p: Persona, employer: str | None = None):
    stubs = [s for s in p.pay_stubs if s.rendered and (employer is None or s.employer == employer)]
    return max(stubs, key=lambda s: s.pay_date)


def _recompute(st: Statement, opening: float, txs, new_id: str | None = None) -> Statement:
    bal = round(opening * 100)
    rows = []
    for t in txs:
        bal += round(t.amount * 100)
        rows.append(t.model_copy(update={"balance": round(bal / 100, 2)}))
    return st.model_copy(update={"id": new_id or st.id, "opening_balance": opening, "closing_balance": round(
        bal / 100, 2), "transactions": rows})


# ---------------------------------------------------------------- byte-level operators

def incremental_text_edit(old: str, new: str, modified: datetime) -> Callable[[Doc], Doc]:
    """Replace text in the page content stream and append the change as an incremental update (pypdf)."""
    from pypdf import PdfReader, PdfWriter
    from pypdf.generic import NameObject, TextStringObject

    def op(d: Doc) -> Doc:
        w = PdfWriter(PdfReader(io.BytesIO(d.data)), incremental=True)
        page = w.pages[0]
        content = page.get_contents()
        data = content.get_data()
        assert old.encode("latin-1") in data, old
        content.set_data(data.replace(old.encode("latin-1"), new.encode("latin-1")))
        page.replace_contents(content)
        stamp = modified.strftime("D:%Y%m%d%H%M%S") + iso_local(modified)[-6:].replace(":", "'") + "'"
        w.add_metadata({NameObject("/ModDate"): TextStringObject(stamp),
                        NameObject("/Producer"): TextStringObject("PageSmith Editor 3.1 (synthetic)")})
        buf = io.BytesIO()
        w.write(buf)
        out = buf.getvalue()
        meta = dict(d.pdf_meta, revisions=2, modDate=iso_local(modified),
                    producer="PageSmith Editor 3.1 (synthetic)")
        return Doc(d.id, d.type, d.template, d.path, out, d.fields, d.pages, meta, d.role, d.of, d.degradation)
    return op


def _test_signer():
    """Self-signed Ed25519 test certificate, generated at build time from a fixed seed (deterministic)."""
    from asn1crypto import keys as akeys
    from asn1crypto import x509 as ax509
    from cryptography import x509
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
    from cryptography.x509.oid import NameOID
    from pyhanko.sign import signers
    from pyhanko_certvalidator.registry import SimpleCertificateStore

    key = Ed25519PrivateKey.from_private_bytes(bytes(range(32)))  # test-only key, never a secret
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "LEASE Synthetic Test Signer"),
                      x509.NameAttribute(NameOID.ORGANIZATION_NAME, "Bellwood Analytics Inc. (fictional)")])
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
            .serial_number(0x1EA5E).not_valid_before(datetime(2026, 1, 1, tzinfo=timezone.utc))
            .not_valid_after(datetime(2031, 1, 1, tzinfo=timezone.utc))
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(x509.KeyUsage(digital_signature=True, content_commitment=True, key_encipherment=False,
                                         data_encipherment=False, key_agreement=False, key_cert_sign=False,
                                         crl_sign=False, encipher_only=False, decipher_only=False), critical=True)
            .sign(key, None))
    a_cert = ax509.Certificate.load(cert.public_bytes(serialization.Encoding.DER))
    a_key = akeys.PrivateKeyInfo.load(key.private_bytes(serialization.Encoding.DER, serialization.PrivateFormat.PKCS8,
                                                        serialization.NoEncryption()))
    return signers.SimpleSigner(signing_cert=a_cert, signing_key=a_key,
                                cert_registry=SimpleCertificateStore.from_certs([a_cert]))


def sign_pdf(when: datetime) -> Callable[[Doc], Doc]:
    from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
    from pyhanko.pdf_utils.metadata import info as info_md
    from pyhanko.pdf_utils.metadata import xmp_xml as xmp_md
    from pyhanko.sign import signers
    from pyhanko.sign.signers import pdf_signer

    aware = when.replace(tzinfo=timezone(timedelta(hours=int(iso_local(when)[-6:-3]))))

    class FixedDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return aware

    def op(d: Doc) -> Doc:
        signer = _test_signer()
        # pyHanko stamps wall-clock time (signature /M, CMS signingTime, Info and XMP ModDate) and a random
        # second /ID half; pin both so the signed fixture is byte-identical on every run.
        with mock.patch.object(pdf_signer, "datetime", FixedDatetime), \
                mock.patch.object(info_md, "datetime", FixedDatetime), \
                mock.patch.object(xmp_md, "datetime", FixedDatetime), \
                mock.patch("pyhanko.pdf_utils.incremental_writer.os.urandom", lambda n: b"\x5a" * n):
            w = IncrementalPdfFileWriter(io.BytesIO(d.data))
            meta = signers.PdfSignatureMetadata(field_name="Signature1", md_algorithm="sha512",
                                                reason="Employment confirmation", location="Ottawa, ON")
            out = signers.PdfSigner(meta, signer).sign_pdf(w).getvalue()
        pm = dict(d.pdf_meta, revisions=2, signed=True, modDate=iso_local(when))
        return Doc(d.id, d.type, d.template, d.path, out, d.fields, d.pages, pm, d.role, d.of, d.degradation)
    return op


# ---------------------------------------------------------------- apply

def apply(name: str) -> tuple[Persona, Options, dict]:
    op = OPERATORS[name]
    extra: dict = {}
    opts = Options()
    spec = _spec(op.persona)

    if name == "adp_payer":
        spec.employers[0].payroll_provider = PAYROLL_PROVIDER
    elif name == "split_deposit":
        spec.bank.split_amount = 400.0
    elif name == "bonus_stub":
        last = _last_rendered(finalize(spec))
        spec.employers[0].bonuses = [Bonus(pay_date=last.pay_date, amount=1500.0)]
    elif name == "word_print_letter":
        spec.employers[0].letter_template = "letter-word"
    elif name == "nickname_transliteration":
        spec.identity.name_on_financial_docs = "Wei-Lin Zhang"
    elif name == "institution_number_mismatch":
        spec.bank.institution_number = "003"
    elif name == "two_employers_cpp":
        spec.as_of = NOVEMBER
        spec.bank.months = ["2026-09", "2026-10"]
    elif name == "financial_name_change":
        spec.identity.name_on_financial_docs = "Gerald Thornbury"
    elif name == "letter_salary_inflated":
        spec.employers[0].letter_salary = round(spec.employers[0].annual_salary * 1.3, 2)
    elif name == "letter_employer_change":
        spec.employers[0].letter_employer = "Ashgrove Distribution Ltd."
    elif name == "deposit_payer_conflict":
        spec.employers[0].deposit_payer = "Quillfeather Holdings Ltd."
    elif name == "odsp_income":
        spec.employers = [Employer(
            legal_name="Pemberton Community Market Co-operative Inc.", trade_name="Pemberton Market",
            address=Address(line1="260 Alder Street", city="Toronto", postal_code="M2N 0Z9"), phone="416-555-0188",
            hr_contact="Rosa Delacroix, Market Coordinator", schedule="biweekly", hourly_rate=17.6, hours=(20, 30),
            hours_per_week=12, start_date=date(2025, 10, 6), job_title="Market Assistant",
            employment_type="part-time, casual", payslip_template="payslip-a")]
        spec.notes = spec.notes + ["ODSP lets recipients work; earnings here stay under the monthly exemption, so the "
                                   "ODSP amount is unchanged."]
    p = finalize(spec)

    if name == "mrz_digit_break":
        l1, l2 = p.passport.mrz
        bad = mrzmod.break_check_digit(l2, "documentNumber")
        bad = bad[:43] + mrzmod.check_digit(bad[0:10] + bad[13:20] + bad[21:43])
        p.passport = p.passport.model_copy(update={"mrz": (l1, bad)})
        extra["mrzBreak"] = "documentNumber"
    elif name == "dl_reissued_back":
        lic = p.drivers_licence
        years = lambda d, n: d.replace(year=d.year - n)  # noqa: E731
        p.drivers_licence = lic.model_copy(update={"barcode": {
            "DBD": years(lic.issue_date, 5).strftime("%Y%m%d"), "DBA": years(lic.expiry_date, 5).strftime("%Y%m%d"),
            "DAG": "41 CEDARVALE CRESCENT", "DAI": "SCARBOROUGH", "DAK": "M1K2X6".ljust(11)}})
        extra["previousCard"] = {"issueDate": years(lic.issue_date, 5).isoformat(),
                                 "expiryDate": years(lic.expiry_date, 5).isoformat()}
    elif name == "second_id_dob_change":
        dob = p.identity.date_of_birth + timedelta(days=1)
        number = dlmod.ontario_dl_number(p.identity.family_name, dob, _rng(p, "dl"))
        p.drivers_licence = p.drivers_licence.model_copy(update={"date_of_birth": dob, "number": number})
        extra["printedDateOfBirth"] = dob.isoformat()
    elif name == "second_id_name_change":
        surname, given = "Tremblay", "Chantal Marie"
        number = dlmod.ontario_dl_number(surname, p.identity.date_of_birth, _rng(p, "dl"))
        p.drivers_licence = p.drivers_licence.model_copy(update={"surname": surname, "given_names": given,
                                                                 "number": number})
        extra["printedName"] = f"{given} {surname}"
    elif name == "ytd_cpp_stall":
        s = _last_rendered(p)
        s.printed = {"ytd_cpp": round(s.ytd_cpp - s.cpp, 2), "ytd_tax": round(s.ytd_tax + s.cpp, 2)}
        extra["ytdCppHeldBack"] = s.cpp
    elif name == "shared_font_subsets":
        fonts = {"Helvetica": "Vera", "Helvetica-Bold": "VeraBd"}

        def typeset(doc_id: str, m: Meta) -> Meta:
            if not doc_id.startswith(("payslip", "bank_statement")):
                return m
            return Meta(creator=m.creator, producer=m.producer, created=m.created, issuer=m.issuer, title=m.title,
                        author=m.author, font_map=fonts)
        opts.meta_hook = typeset
    elif name == "payslip_net_change":
        s = _last_rendered(p)
        s.printed = {"net": round(s.net + 150, 2)}
    elif name == "ytd_break":
        s = _last_rendered(p)
        s.printed = {"ytd_gross": round(s.ytd_gross + s.gross, 2), "ytd_net": round(s.ytd_net + s.gross, 2)}
    elif name == "overlapping_statements_balance":
        txs = [t for st in p.statements for t in st.transactions]
        start, end = date(2026, 2, 15), date(2026, 3, 14)
        before = [t for t in txs if t.date < start]
        true_open = before[-1].balance
        window = [t for t in txs if start <= t.date <= end]
        extra_st = _recompute(p.statements[1].model_copy(update={"period_start": start, "period_end": end}),
                              round(true_open + 1500, 2), window, new_id="bank_statement-2026-02-15")
        p.statements = sorted(p.statements + [extra_st], key=lambda s: (s.period_start, s.id))
    elif name == "remove_deposit":
        st = p.statements[-1]
        drop = max((t for t in st.transactions if t.kind == "payroll"), key=lambda t: t.date)
        p.statements[-1] = _recompute(st, st.opening_balance, [t for t in st.transactions if t is not drop])
        extra["removedDeposit"] = {"date": drop.date.isoformat(), "amount": drop.amount}
    elif name == "same_session_issuers":
        evening = datetime.combine(p.as_of - timedelta(days=1), time(21, 0))
        order = {"employment_letter": 0}

        def hook(doc_id: str, m: Meta) -> Meta:
            i = order.setdefault(doc_id, len(order))
            return Meta(creator="PageSmith Editor 3.1", producer="PageSmith Editor 3.1 (synthetic)",
                        created=evening + timedelta(minutes=6 * i), issuer=m.issuer, title=m.title)

        def guarded(doc_id: str, m: Meta) -> Meta:
            return m if doc_id in ("passport", "drivers_licence") else hook(doc_id, m)
        opts.meta_hook = guarded
    elif name == "pdf_incremental_amount_edit":
        e = p.employers[0]
        old, new = f"${e.annual_salary:,.2f} per year", f"${e.annual_salary + 2400:,.2f} per year"
        when = datetime.combine(p.as_of - timedelta(days=2), time(22, 14))
        base_op = incremental_text_edit(old, new, when)

        def edit(d: Doc) -> Doc:
            out = base_op(d)
            out.fields = [f.model_copy(update={"value": e.annual_salary + 2400}) if f.name == "annualSalary" else f
                          for f in d.fields]
            return out
        opts.post["employment_letter"] = edit
        extra.update({"from": old, "to": new})
    elif name == "passport_printed_number_edit":
        n = p.passport.number
        printed = n[:-1] + str((int(n[-1]) + 1) % 10)
        p.passport = p.passport.model_copy(update={"printed_number": printed})
        extra.update({"from": n, "to": printed})
    elif name == "dl_number_day_edit":
        n = p.drivers_licence.number
        day = int(n[-2:]) % 28 + 1
        p.drivers_licence = p.drivers_licence.model_copy(update={"number": f"{n[:-2]}{day:02d}",
                                                                 "barcode": {"DAQ": n.replace("-", "")}})
        extra.update({"from": n, "to": f"{n[:-2]}{day:02d}"})
    elif name == "payslip_cpp_shift":
        s = _last_rendered(p)
        shift = round(s.cpp * 0.3, 2)
        s.printed = {"cpp": round(s.cpp - shift, 2), "ytd_cpp": round(s.ytd_cpp - shift, 2),
                     "tax": round(s.tax + shift, 2), "ytd_tax": round(s.ytd_tax + shift, 2)}
        extra["cppShift"] = shift
    elif name == "bank_row_amount_edit":
        st = p.statements[-1]
        i = next(k for k, t in enumerate(st.transactions) if t.kind == "purchase")
        t = st.transactions[i]
        rows = list(st.transactions)
        rows[i] = t.model_copy(update={"amount": round(t.amount - 100, 2)})  # balance left as printed
        p.statements[-1] = st.model_copy(update={"transactions": rows})
        extra["editedRow"] = {"date": t.date.isoformat(), "from": t.amount, "to": rows[i].amount}
    elif name == "pdf_created_before_content":
        target = p.statements[-1].id

        def early(doc_id: str, m: Meta) -> Meta:
            if doc_id != target:
                return m
            return Meta(creator=m.creator, producer=m.producer, created=datetime(2026, 3, 20, 3, 0), issuer=m.issuer,
                        title=m.title, author=m.author)
        opts.meta_hook = early
    elif name == "signed_pdf":
        opts.post["employment_letter"] = sign_pdf(datetime.combine(p.as_of - timedelta(days=5), time(10, 45)))
    return p, opts, extra
