"""Persona ground truth (persona.json) and the six seed personas (ADR-007 7a).

A persona is written in two steps: a hand-written *spec* (names, employers, bank, dates) and `finalize()`, which
derives everything else deterministically from a seed (passport number + MRZ, Ontario DL number, pay stubs, bank
statements). Variants change a spec or a finalized persona and re-render.

All people, employers, banks, payroll providers, addresses and numbers are fictional. Issuer names are invented
("Maple Payroll Co.", "Testland Savings Bank"); bank institution numbers are in the unassigned 95x range so they
cannot collide with a real institution (B8 D-BANK-02 must treat them as the test institutions they are).
"""
from __future__ import annotations

import random
from datetime import date, timedelta
from typing import Literal

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from . import dl as dlmod
from . import mrz as mrzmod
from . import payroll

IncomeType = Literal["salaried", "hourly", "odsp", "self_employed", "two_employers", "newcomer_thin_file"]
PAYROLL_PROVIDER = "Maple Payroll Co."


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", alias_generator=to_camel, validate_by_name=True,
                              validate_by_alias=True, serialize_by_alias=True)


class Address(Model):
    line1: str
    city: str
    province: str = "ON"
    postal_code: str

    def one_line(self) -> str:
        return f"{self.line1}, {self.city}, {self.province} {self.postal_code}"


class Identity(Model):
    given_names: str
    middle_names: str = ""
    family_name: str
    date_of_birth: date
    sex: Literal["F", "M", "X"]
    native_name: str | None = None          # e.g. the name in its original script
    preferred_name: str | None = None       # nickname used day to day
    name_on_financial_docs: str | None = None  # how employers/banks print it, when not the legal name
    alternate_names: list[str] = []         # other legitimate spellings / transliterations

    @property
    def legal_name(self) -> str:
        return " ".join(x for x in (self.given_names, self.middle_names, self.family_name) if x)

    @property
    def financial_name(self) -> str:
        return self.name_on_financial_docs or self.legal_name


class Passport(Model):
    issuing_state: str  # ICAO code; "UTO" is ICAO's fictional specimen state
    nationality: str
    number: str = ""
    issue_date: date
    expiry_date: date = date(1900, 1, 1)
    mrz: tuple[str, str] = ("", "")
    template: Literal["passport-a", "passport-b"]
    printed_number: str | None = None  # printed number when it differs from the MRZ (tamper variants only)


class DriversLicence(Model):
    number: str = ""
    licence_class: str = "G"
    issue_date: date
    expiry_date: date = date(1900, 1, 1)
    height_cm: int
    template: Literal["dl-a", "dl-b"]
    date_of_birth: date | None = None  # printed DOB when it differs from the identity (tamper variants only)
    surname: str | None = None         # printed name when it differs from the identity (tamper variants only)
    given_names: str | None = None
    barcode: dict[str, str] = {}       # AAMVA elements on the back that differ from the front (variants only, B6d)


class Bonus(Model):
    pay_date: date
    amount: float


class Employer(Model):
    legal_name: str
    trade_name: str
    payroll_provider: str | None = None
    address: Address
    phone: str
    hr_contact: str
    schedule: Literal["weekly", "biweekly", "semimonthly", "monthly"]
    annual_salary: float | None = None
    hourly_rate: float | None = None
    hours: tuple[float, float] | None = None  # per pay period, seeded range
    hours_per_week: float
    start_date: date
    job_title: str
    employment_type: str  # "full-time, permanent" ...
    bonuses: list[Bonus] = []
    payslip_template: Literal["payslip-a", "payslip-b"]
    letter_template: Literal["letter-a", "letter-b", "letter-word"] | None = None
    # Tamper variants only: what a document prints instead of the truth.
    deposit_payer: str | None = None    # payer named by the bank: neither the employer nor a payroll provider
    letter_employer: str | None = None  # the letter names another employer than the payslips
    letter_salary: float | None = None  # annual salary printed on the letter

    @property
    def payer(self) -> str:
        """What the bank prints as the payer of a payroll deposit."""
        payer = self.deposit_payer or self.payroll_provider or self.legal_name
        return payer.upper().replace(".", "").replace(",", "")


class PayStub(Model):
    employer: str  # legal name
    schedule: str
    period_start: date
    period_end: date
    pay_date: date
    hours: float | None = None
    rate: float | None = None
    regular: float
    bonus: float = 0.0
    gross: float
    cpp: float
    ei: float
    tax: float
    net: float
    ytd_gross: float
    ytd_cpp: float
    ytd_ei: float
    ytd_tax: float
    ytd_net: float
    rendered: bool = False  # a payslip PDF exists for this period
    printed: dict[str, float] = {}  # values printed instead of the true ones (tamper variants only)


class Transaction(Model):
    date: date
    description: str
    amount: float  # credit > 0, debit < 0
    balance: float
    kind: Literal["payroll", "odsp", "self_employed", "transfer_in", "rent", "purchase", "bill", "fee"]
    employer: str | None = None  # legal name, for payroll credits


class Statement(Model):
    id: str
    period_start: date
    period_end: date
    opening_balance: float
    closing_balance: float
    transactions: list[Transaction]


class Bank(Model):
    institution_name: str
    institution_number: str
    transit: str
    account_masked: str
    account_type: str = "Chequing"
    template: Literal["bank-a", "bank-b"]
    months: list[str]  # "2026-01"
    rent: float
    split_amount: float | None = None  # split payroll deposit: this much arrives as a second credit


class OtherIncome(Model):
    kind: Literal["odsp", "self_employed"]
    payer: str
    monthly_amount: float | None = None  # ODSP
    clients: list[str] = []              # self-employed


class T4Slip(Model):
    """B14: last year's T4 from the main employer (boxes 14, 16, 18, 22)."""
    year: int
    employment_income: float  # box 14
    cpp: float                # box 16
    ei: float                 # box 18
    income_tax: float         # box 22
    employer: str = ""        # legal name; finalize() fills it from the first employer


class NoticeOfAssessment(Model):
    """B14: last year's CRA Notice of Assessment (lines 15000, 23600, 26000)."""
    year: int
    assessment_date: date
    total_income: float
    net_income: float
    taxable_income: float
    balance: float = 0.0


class CreditReport(Model):
    """B14: an applicant-supplied consumer credit report (fictional bureau layout, real bureau name)."""
    bureau: Literal["Equifax", "TransUnion"]
    report_date: date
    score: int
    collections: int = 0
    late_payments: int = 0
    inquiries: int = 0
    public_records: int = 0
    bankruptcies: int = 0  # bankruptcies and consumer proposals
    trade_lines: int = 0


class Persona(Model):
    id: str
    label: str
    income_type: IncomeType
    as_of: date  # application date; documents are the latest available on that day
    identity: Identity
    address: Address
    passport: Passport
    drivers_licence: DriversLicence | None = None
    employers: list[Employer] = []
    other_income: list[OtherIncome] = []
    bank: Bank
    payslips_per_employer: int = 2
    pay_stubs: list[PayStub] = []
    statements: list[Statement] = []
    t4: T4Slip | None = None
    notice_of_assessment: NoticeOfAssessment | None = None
    credit_report: CreditReport | None = None
    notes: list[str] = []


# ---------------------------------------------------------------- derivation

def _cents(x: int) -> float:
    return round(x / 100, 2)


def _rng(p: Persona, what: str) -> random.Random:
    return random.Random(f"{p.id}:{what}")


def _passport(p: Persona) -> Passport:
    r = _rng(p, "passport")
    pp = p.passport
    number = pp.number or ("".join(r.choice("ABCDEFGHJKLMNPRSTUVWXYZ") for _ in range(2))
                           + "".join(str(r.randrange(10)) for _ in range(6)))
    expiry = pp.issue_date.replace(year=pp.issue_date.year + 10) - timedelta(days=1)
    i = p.identity
    given = " ".join(x for x in (i.given_names, i.middle_names) if x)
    lines = mrzmod.td3(issuing=pp.issuing_state, surname=i.family_name, given_names=given, number=number,
                       nationality=pp.nationality, dob=i.date_of_birth, sex=i.sex, expiry=expiry)
    return pp.model_copy(update={"number": number, "expiry_date": expiry, "mrz": lines})


def _licence(p: Persona) -> DriversLicence | None:
    d = p.drivers_licence
    if d is None:
        return None
    dob = p.identity.date_of_birth
    number = d.number or dlmod.ontario_dl_number(p.identity.family_name, dob, _rng(p, "dl"))
    expiry = date(d.issue_date.year + 5, dob.month, dob.day)
    return d.model_copy(update={"number": number, "expiry_date": expiry})


def _job(e: Employer) -> payroll.Job:
    return payroll.Job(employer=e.legal_name, schedule=e.schedule, annual_salary=e.annual_salary,
                       hourly_rate=e.hourly_rate, hours=e.hours, start=e.start_date,
                       bonuses={b.pay_date: b.amount for b in e.bonuses})


def _month_bounds(m: str) -> tuple[date, date]:
    y, mo = map(int, m.split("-"))
    start = date(y, mo, 1)
    return start, (date(y + (mo == 12), mo % 12 + 1, 1) - timedelta(days=1))


def _stubs(p: Persona) -> list[PayStub]:
    last_day = _month_bounds(p.bank.months[-1])[1]
    out: list[PayStub] = []
    for e in p.employers:
        sim = payroll.simulate(_job(e), p.as_of.year, through=p.as_of, rng=_rng(p, "hours:" + e.legal_name))
        on_statement = [s for s in sim if s.pay_date <= last_day]
        rendered = {id(s) for s in on_statement[-p.payslips_per_employer:]}
        for s in sim:
            if s.pay_date > last_day:
                continue
            out.append(PayStub(
                employer=e.legal_name, schedule=e.schedule, period_start=s.period.start, period_end=s.period.end,
                pay_date=s.pay_date, hours=s.hours, rate=_cents(s.rate) if s.rate else None,
                regular=_cents(s.regular), bonus=_cents(s.bonus), gross=_cents(s.gross), cpp=_cents(s.cpp),
                ei=_cents(s.ei), tax=_cents(s.tax), net=_cents(s.net), ytd_gross=_cents(s.ytd_gross),
                ytd_cpp=_cents(s.ytd_cpp), ytd_ei=_cents(s.ytd_ei), ytd_tax=_cents(s.ytd_tax),
                ytd_net=_cents(s.ytd_net), rendered=id(s) in rendered))
    return out


MERCHANTS = ["CORNERSTONE GROCERS", "PINEWOOD PHARMACY", "BLUE HERON CAFE", "RIVERBEND HARDWARE",
             "FRESHFIELD MARKET", "LANTERN BOOKS", "QUICKSTOP FUEL", "MAPLEWOOD DELI"]
BILLS = [("BILL PMT NORTHGRID UTILITIES", 60, 140), ("BILL PMT SKYLINE MOBILE", 45, 75),
         ("BILL PMT CITY TRANSIT PASS", 128.75, 128.75)]
FRIENDS = ["E-TRANSFER RECEIVED J. OKONJO", "E-TRANSFER RECEIVED M. LAVOIE"]


def _business_day_before(d: date) -> date:
    while d.weekday() >= 5:
        d -= timedelta(days=1)
    return d


def _ledger(p: Persona) -> list[Transaction]:
    """Every credit/debit over the statement months, without balances (deterministic per persona)."""
    r = _rng(p, "ledger")
    start, end = _month_bounds(p.bank.months[0])[0], _month_bounds(p.bank.months[-1])[1]
    tx: list[tuple[date, int, str, float, str, str | None]] = []  # (date, order, desc, amount, kind, employer)
    employers = {e.legal_name: e for e in p.employers}
    for s in p.pay_stubs:
        if not start <= s.pay_date <= end:
            continue
        e = employers[s.employer]
        split = p.bank.split_amount if (p.bank.split_amount and e is p.employers[0]) else None
        if split:
            tx.append((s.pay_date, 0, f"PAYROLL DEP {e.payer}", round(s.net - split, 2), "payroll", e.legal_name))
            tx.append((s.pay_date, 0, f"PAYROLL DEP {e.payer}", split, "payroll", e.legal_name))
        else:
            tx.append((s.pay_date, 0, f"PAYROLL DEP {e.payer}", s.net, "payroll", e.legal_name))
    for m in p.bank.months:
        ms, me = _month_bounds(m)
        for oi in p.other_income:
            if oi.kind == "odsp":
                # ODSP pays on the last business day of the previous month; show the one paid inside this month.
                tx.append((_business_day_before(me), 0, f"GOVT DEP {oi.payer}", oi.monthly_amount, "odsp", None))
            else:
                for _ in range(r.randint(3, 5)):
                    d = ms + timedelta(days=r.randrange((me - ms).days + 1))
                    amt = round(r.randrange(60000, 360000, 2500) / 100, 2)
                    tx.append((d, 0, f"E-TRANSFER RECEIVED {r.choice(oi.clients)}", amt, "self_employed", None))
        tx.append((ms, 1, "E-TRANSFER SENT RENT", -p.bank.rent, "rent", None))
        for desc, lo, hi in BILLS:
            d = ms + timedelta(days=r.randrange(5, 25))
            tx.append((d, 2, desc, -round(r.uniform(lo, hi), 2), "bill", None))
        for _ in range(r.randint(5, 8)):
            d = ms + timedelta(days=r.randrange((me - ms).days + 1))
            tx.append((d, 3, f"POS PURCHASE {r.choice(MERCHANTS)}", -round(r.uniform(8, 160), 2), "purchase", None))
        if r.random() < 0.5:
            d = ms + timedelta(days=r.randrange(3, 27))
            tx.append((d, 0, r.choice(FRIENDS), round(r.randrange(2000, 12000, 500) / 100, 2), "transfer_in", None))
        tx.append((me, 4, "MONTHLY ACCOUNT FEE", -4.95, "fee", None))
    tx.sort(key=lambda t: (t[0], t[1], t[2], -t[3]))
    # Bank feeds cut descriptors to a fixed width; the ground truth stores what the statement prints.
    return [Transaction(date=d, description=desc[:40].rstrip(), amount=amt, balance=0.0, kind=kind, employer=emp)
            for d, _, desc, amt, kind, emp in tx]


def statements_from(p: Persona, ledger: list[Transaction], opening: float) -> list[Statement]:
    """Monthly statements with a running balance (cents-exact)."""
    out: list[Statement] = []
    bal = round(opening * 100)
    for m in p.bank.months:
        ms, me = _month_bounds(m)
        open_c, rows = bal, []
        for t in ledger:
            if ms <= t.date <= me:
                bal += round(t.amount * 100)
                rows.append(t.model_copy(update={"balance": _cents(bal)}))
        out.append(Statement(id=f"bank_statement-{m}", period_start=ms, period_end=me,
                             opening_balance=_cents(open_c), closing_balance=_cents(bal), transactions=rows))
    return out


def _statements(p: Persona) -> list[Statement]:
    ledger = _ledger(p)
    r = _rng(p, "opening")
    opening = round(r.randrange(150000, 450000) / 100, 2)
    low, bal = 0, round(opening * 100)
    for t in ledger:
        bal += round(t.amount * 100)
        low = min(low, bal)
    if low < 25000:  # keep the account comfortably positive
        opening = round(opening + (25000 - low) / 100, 2)
    return statements_from(p, ledger, opening)


def finalize(p: Persona) -> Persona:
    p = p.model_copy(deep=True)
    p.passport = _passport(p)
    p.drivers_licence = _licence(p)
    p.pay_stubs = _stubs(p)
    p.statements = _statements(p)
    if p.t4 and not p.t4.employer:
        p.t4.employer = p.employers[0].legal_name
    return p


# ---------------------------------------------------------------- seed personas

APRIL = date(2026, 4, 15)
NOVEMBER = date(2026, 11, 20)

_BELLWOOD = dict(legal_name="Bellwood Analytics Inc.", trade_name="Bellwood Analytics",
                 address=Address(line1="200 Quarry Lane, Suite 410", city="Ottawa", postal_code="K2P 0Z1"),
                 phone="613-555-0142", hr_contact="Nadia Ferreira, People Operations")
_BRAMBLETON = dict(legal_name="Brambleton Logistics Ltd.", trade_name="Brambleton Freight",
                   address=Address(line1="88 Kestrel Road", city="Mississauga", postal_code="L5T 0Z4"),
                   phone="905-555-0177", hr_contact="Gordon Achterberg, Human Resources")
_ORCHARD = dict(legal_name="Orchard Lane Dental Studio Professional Corporation", trade_name="Orchard Lane Dental",
                address=Address(line1="14 Orchard Lane", city="Toronto", postal_code="M4C 0Z6"),
                phone="416-555-0119", hr_contact="Dr. Helen Marchetti, Owner")
_COPPERKETTLE = dict(legal_name="Copperkettle Bakery Co-operative Inc.", trade_name="Copperkettle Bakery",
                     address=Address(line1="3 Millstone Street", city="Toronto", postal_code="M6H 0Z2"),
                     phone="416-555-0163", hr_contact="Priyanka Dass, Shop Manager")
_HALLOWAY = dict(legal_name="Halloway Home Care Services Inc.", trade_name="Halloway Home Care",
                 address=Address(line1="51 Wren Court", city="Hamilton", postal_code="L8P 0Z3"),
                 phone="905-555-0130", hr_contact="Marcus Lindqvist, Human Resources")

TESTLAND = dict(institution_name="Testland Savings Bank", institution_number="951", template="bank-a")
FERNHOLLOW = dict(institution_name="Fernhollow Credit Union", institution_number="952", template="bank-b")


def seed_specs() -> list[Persona]:
    return [
        Persona(
            id="p01", label="French accented name, salaried (bi-weekly)", income_type="salaried", as_of=APRIL,
            identity=Identity(given_names="Émilie", middle_names="Josée", family_name="Bélanger",
                              date_of_birth=date(1991, 6, 23), sex="F"),
            address=Address(line1="57 Juniper Hollow Crescent", city="Ottawa", postal_code="K1V 0Z9"),
            passport=Passport(issuing_state="CAN", nationality="CAN", issue_date=date(2019, 5, 2),
                              template="passport-a"),
            drivers_licence=DriversLicence(issue_date=date(2022, 6, 1), height_cm=165, template="dl-a"),
            employers=[Employer(**_BELLWOOD, schedule="biweekly", annual_salary=62400.0, hours_per_week=37.5,
                                start_date=date(2022, 9, 12), job_title="Data Analyst",
                                employment_type="full-time, permanent", payslip_template="payslip-a",
                                letter_template="letter-a")],
            bank=Bank(**TESTLAND, transit="10482", account_masked="XXXXXX4821", months=["2026-01", "2026-02",
                                                                                       "2026-03"], rent=1650.0),
            t4=T4Slip(year=2025, employment_income=62400.0, cpp=3507.75, ei=1022.58, income_tax=9184.32),
            credit_report=CreditReport(bureau="Equifax", report_date=date(2026, 4, 10), score=742, late_payments=1,
                                       inquiries=2, trade_lines=6)),
        Persona(
            id="p02", label="Hyphenated surname, hourly (weekly), paid through a payroll provider",
            income_type="hourly", as_of=APRIL,
            identity=Identity(given_names="Kwame", middle_names="Adjei", family_name="Okafor-Mensah",
                              date_of_birth=date(1985, 11, 4), sex="M"),
            address=Address(line1="1209 Heron Bay Road, Unit 6", city="Mississauga", postal_code="L5B 0Z8"),
            passport=Passport(issuing_state="CAN", nationality="CAN", issue_date=date(2018, 9, 20),
                              template="passport-b"),
            drivers_licence=DriversLicence(issue_date=date(2023, 11, 4), height_cm=181, template="dl-b"),
            employers=[Employer(**_BRAMBLETON, payroll_provider=PAYROLL_PROVIDER, schedule="weekly",
                                hourly_rate=24.5, hours=(32, 44), hours_per_week=40, start_date=date(2021, 3, 1),
                                job_title="Warehouse Associate", employment_type="full-time, permanent",
                                payslip_template="payslip-b", letter_template="letter-b")],
            bank=Bank(**FERNHOLLOW, transit="20915", account_masked="XXXXXXX7730", months=["2026-02", "2026-03"],
                      rent=1875.0)),
        Persona(
            id="p03", label="Non-Latin name with transliteration, ODSP income", income_type="odsp", as_of=APRIL,
            identity=Identity(given_names="Weilin", family_name="Zhang", native_name="张伟林",
                              date_of_birth=date(1979, 3, 17), sex="X",
                              alternate_names=["Wei-Lin Zhang", "Wei Lin Zhang"]),
            address=Address(line1="402 Larkspur Avenue, Apt 1104", city="Toronto", postal_code="M2N 0Z5"),
            passport=Passport(issuing_state="CAN", nationality="CAN", issue_date=date(2021, 2, 11),
                              template="passport-a"),
            drivers_licence=DriversLicence(issue_date=date(2024, 3, 17), height_cm=170, template="dl-b"),
            other_income=[OtherIncome(kind="odsp", payer="ONT ODSP", monthly_amount=1408.0)],
            bank=Bank(**FERNHOLLOW, transit="20915", account_masked="XXXXXXX1094", months=["2026-01", "2026-02",
                                                                                         "2026-03"], rent=985.0)),
        Persona(
            id="p04", label="Nickname vs legal name, self-employed", income_type="self_employed", as_of=APRIL,
            identity=Identity(given_names="Robert", middle_names="James", family_name="MacPherson",
                              date_of_birth=date(1972, 1, 30), sex="M", preferred_name="Bob",
                              name_on_financial_docs="Bob MacPherson", alternate_names=["Bob MacPherson"]),
            address=Address(line1="16 Thistledown Road", city="Kingston", postal_code="K7L 0Z2"),
            passport=Passport(issuing_state="CAN", nationality="CAN", issue_date=date(2017, 7, 14),
                              template="passport-b"),
            drivers_licence=DriversLicence(issue_date=date(2022, 1, 30), height_cm=178, template="dl-a"),
            other_income=[OtherIncome(kind="self_employed", payer="MacPherson Renovations (sole proprietor)",
                                      clients=["GREYSTONE PROPERTY MGMT", "HARBOURVIEW CONDO CORP",
                                               "A. NAKAMURA", "T. OYELARAN"])],
            bank=Bank(**TESTLAND, transit="10733", account_masked="XXXXXX0457", months=["2026-01", "2026-02",
                                                                                       "2026-03"], rent=1720.0),
            notice_of_assessment=NoticeOfAssessment(year=2025, assessment_date=date(2026, 3, 24),
                                                    total_income=71250.0, net_income=64980.5, taxable_income=64980.5),
            credit_report=CreditReport(bureau="TransUnion", report_date=date(2026, 4, 8), score=688, collections=1,
                                       late_payments=3, inquiries=4, trade_lines=9)),
        Persona(
            id="p05", label="Initials on financial documents, two employers", income_type="two_employers",
            as_of=APRIL,
            identity=Identity(given_names="Anjali", middle_names="Rao", family_name="Venkataraman",
                              date_of_birth=date(1994, 9, 2), sex="F",
                              name_on_financial_docs="A. R. Venkataraman", alternate_names=["A. R. Venkataraman"]),
            address=Address(line1="77 Bramble Gate, Unit 3", city="Toronto", postal_code="M4K 0Z7"),
            passport=Passport(issuing_state="CAN", nationality="CAN", issue_date=date(2020, 10, 8),
                              template="passport-b"),
            drivers_licence=DriversLicence(issue_date=date(2021, 9, 2), height_cm=160, template="dl-a"),
            employers=[
                Employer(**_ORCHARD, schedule="semimonthly", annual_salary=72000.0, hours_per_week=37.5,
                         start_date=date(2020, 2, 3), job_title="Dental Office Coordinator",
                         employment_type="full-time, permanent", payslip_template="payslip-a",
                         letter_template="letter-b"),
                Employer(**_COPPERKETTLE, payroll_provider=PAYROLL_PROVIDER, schedule="weekly", hourly_rate=19.5,
                         hours=(20, 28), hours_per_week=24, start_date=date(2023, 5, 6), job_title="Baker",
                         employment_type="part-time, permanent", payslip_template="payslip-b")],
            bank=Bank(**FERNHOLLOW, transit="20488", account_masked="XXXXXXX5512", months=["2026-02", "2026-03"],
                      rent=2100.0)),
        Persona(
            id="p06", label="Newcomer with a thin file, salaried (monthly) since August", as_of=NOVEMBER,
            income_type="newcomer_thin_file",
            identity=Identity(given_names="Joana", middle_names="Beatriz", family_name="Gonçalves",
                              date_of_birth=date(1998, 5, 11), sex="F"),
            address=Address(line1="9 Sparrowfield Drive, Apt 207", city="Hamilton", postal_code="L8S 0Z1"),
            passport=Passport(issuing_state="UTO", nationality="UTO", issue_date=date(2023, 1, 16),
                              template="passport-a"),
            employers=[Employer(**_HALLOWAY, schedule="monthly", annual_salary=48000.0, hours_per_week=37.5,
                                start_date=date(2026, 8, 4), job_title="Personal Support Worker",
                                employment_type="full-time, permanent", payslip_template="payslip-a",
                                letter_template="letter-a")],
            bank=Bank(**TESTLAND, transit="10291", account_masked="XXXXXX9036", months=["2026-09", "2026-10"],
                      rent=1450.0),
            notes=["Passport issued by ICAO's fictional specimen state UTO; no Ontario licence yet."]),
    ]


def seed_personas() -> list[Persona]:
    return [finalize(p) for p in seed_specs()]
