"""ADR-001 item 3 / ADR-007 7c: stage 6 JS = Python, exactly, on every Signal (status, points, evidence text, bbox,
reasons). Both sides get the same Documents, Python-normalized Fields and Python stage 4 Comparisons (extraction and
resolve parity are tested on their own), so a difference here is a difference in the rules.
js/pipeline/cross-doc-signals.js runs in node through tests/pipeline-cross-signals-cli.js.
"""
from __future__ import annotations

import re

import pytest

from lease_pipeline import bench_extract
from lease_pipeline import bench_signals as bs
from lease_pipeline.stages import cross_doc_signals

from . import test_rules_cross_doc as u

pytestmark = pytest.mark.skipif(bench_extract.node() is None, reason="node not installed (CI node job runs JS side)")


def _synthetic() -> dict:
    """The unit tests' edge cases: every rule fired, passed and abstained, through the whole stage."""
    pp, dl, ps, st, lt, d = u.passport, u.licence, u.payslip, u.statement, u.letter, u.doc
    march, feb, B, A = u.bs_march, u.FEB, u.SLIP_B, u.SLIP_A
    feb_st = st("feb", "2026-02-01", "2026-02-28", feb, opening=3000.0)
    mid = feb[1:] + u.MARCH[:3]
    split = u.MARCH[:3] + [("2026-03-27", "PAYROLL DEP BELLWOOD ANALYTICS INC", 1459.13),
                           ("2026-03-27", "PAYROLL DEP BELLWOOD ANALYTICS INC", 400.0)] + u.MARCH[4:]
    late = sorted([r for r in u.MARCH if r[0] != "2026-03-13"] + [("2026-03-18", "PAYROLL DEP BELLWOOD", 1859.13)])
    later = sorted([r for r in u.MARCH if r[0] != "2026-03-13"] + [("2026-03-19", "PAYROLL DEP BELLWOOD", 1859.13)])
    other_payer = [(x, desc.replace("BELLWOOD ANALYTICS INC", "QUILLFEATHER HOLDINGS LTD"), a) for x, desc, a in u.MARCH]
    provider = [(x, desc.replace("BELLWOOD ANALYTICS INC", "MAPLE PAYROLL CO"), a) for x, desc, a in u.MARCH]
    two_jobs = dict(B, employer="Copperkettle Bakery Co-operative Inc.")
    gap = dict(B, payDate="2026-04-10", payPeriodStart="2026-03-22", payPeriodEnd="2026-04-04", ytdGross=15000.0)
    jan = dict(A, payDate="2027-01-08", payPeriodStart="2026-12-20", payPeriodEnd="2027-01-02", ytdGross=2400.0)
    hourly = lt(annualSalary=None, hourlyRate=24.5, employer="Brambleton Logistics Ltd.")
    stub = dict(A, employer="Brambleton Logistics Ltd.", frequency="weekly", rate=24.5, hours=32.0, regular=784.0,
                gross=784.0)
    nov_a = dict(A, payDate="2026-11-13", ytdGross=60000.0, ytdCpp=3300.0, ytdEi=978.0)
    nov_b = dict(A, employer="Copperkettle Bakery Co-operative Inc.", payDate="2026-11-13", ytdGross=20000.0,
                 ytdCpp=1000.0, ytdEi=326.0)
    editor, chrome = u.EDITOR, {"creator": "Mozilla/5.0 Chrome/131.0", "producer": "Skia/PDF m131",
                                "creationDate": "2026-04-14T21:00:00-04:00", "modDate": "2026-04-14T21:00:00-04:00"}
    word = {"creator": "Microsoft Word", "producer": "Microsoft: Print To PDF",
            "creationDate": "2026-04-14T21:00:00-04:00", "modDate": "2026-04-14T21:00:00-04:00"}
    edited_later = dict(editor, creationDate="2026-04-14T21:42:00-04:00", modDate="2026-04-15T08:00:00-04:00")
    vera = "AAAAAA+BitstreamVeraSans-Roman AAAAAB+BitstreamVeraSans-Bold AAAAAC+Mono AAAAAD+Serif"
    photo = lambda t, i: (d(t, i, source="image"), [])  # noqa: E731
    cases = {
        "clean": u.CLEAN,
        "broken": [pp(), dl(name="Chantal Tremblay", dateOfBirth="1991-06-24"), ps("ps1", meta=editor),
                   ps("ps2", B, ytdGross=1.0, ytdCpp=1.0, net=1.0),
                   march(meta=dict(editor, fontSubsets="AAAAAA+X"), holder="Gerald Thornbury"),
                   lt(annualSalary=99999.0, employer="Ashgrove Ltd", contactDomain="gmail.com")],
        "one-id": [pp()],
        "dob-diff": [pp(), dl(dateOfBirth="1991-06-24")],
        "dob-swap": [pp(dateOfBirth="1991-03-04"), dl(dateOfBirth="1991-04-03")],
        "dob-two-people": [pp(), dl(name="Chantal Marie Tremblay", dateOfBirth="1980-01-01")],
        "dob-unread": [pp(), dl(dateOfBirth="23/06/1991")],
        "id-photo": [pp(), photo("drivers_licence", "dl")],
        "name-partial": [pp(), dl(name="Émilie Josée Tremblay")],
        "name-middle": [pp(), dl(name="Emilie Belanger")],
        "fin-nick": [pp(givenNames="Robert James", surname="MacPherson"), march(holder="Bob MacPherson")],
        "fin-conflict": [pp(), march(holder="Gerald Thornbury")],
        "fin-partial": [pp(), march(holder="Émilie Tremblay")],
        "fin-joint": [pp(), march(holder="Émilie Bélanger and Daniel Okoro")],
        "fin-other-id": [pp(), dl(name="Chantal Marie Tremblay"), ps("ps1")],
        "fin-unread": [pp(), photo("bank_statement", "bs")],
        "ytd-fired": [ps("ps1"), ps("ps2", B, ytdGross=19200.0)],
        "ytd-reverse": [ps("ps2", B), ps("ps1")],
        "ytd-gap-ok": [ps("ps1"), ps("ps3", dict(gap, ytdGross=19200.0))],
        "ytd-gap-low": [ps("ps1"), ps("ps3", gap)],
        "ytd-two-jobs": [ps("ps1"), ps("ps9", dict(two_jobs, ytdGross=5000.0))],
        "ytd-new-year": [ps("ps0", dict(A, payDate="2026-12-25")), ps("ps1", jan)],
        "ytd-no-period": [ps("ps1", dict(A, payPeriodStart=None, payPeriodEnd=None)),
                          ps("ps2", dict(B, payPeriodStart=None, payPeriodEnd=None, ytdGross=16900.0))],
        "ytd-unread": [ps("ps1", ytdGross="1,4OO.00"), ps("ps2", B)],
        "cpp-stall": [ps("ps1"), ps("ps2", B, ytdCpp=808.74)],
        "ei-over": [ps("ps1", ytdEi=1200.0)],
        "cpp-over-ympe": [ps("ps1", ytdGross=80000.0, ytdCpp=4500.0)],
        "cpp-two-employers": [ps("ps1", nov_a), ps("ps9", nov_b)],
        "cpp-2031": [ps("ps1", payDate="2031-01-09")],
        "stmt-apart": [feb_st, st("mar", "2026-03-01", "2026-03-31", u.MARCH, opening=5026.26)],
        "stmt-same": [feb_st, st("mid", "2026-02-10", "2026-03-14", mid, opening=1350.0)],
        "stmt-pumped": [feb_st, st("mid", "2026-02-10", "2026-03-14", mid, opening=2850.0),
                        st("mar", "2026-03-01", "2026-03-31", u.MARCH, opening=5026.26)],
        "stmt-pending": [feb_st, st("x", "2026-02-10", "2026-02-28",
                                    [("2026-02-11", "POS PURCHASE PENDING", -10.0)] + feb[1:], opening=1360.0)],
        "stmt-other-account": [feb_st, st("sav", "2026-02-01", "2026-02-28", [("2026-02-13", "TRANSFER IN", 100.0)],
                                          opening=9000.0, accountLast4="9999")],
        "stmt-photo": [feb_st, photo("bank_statement", "photo")],
        "net-missing": [ps("ps1"), ps("ps2", B, net=2009.13), march()],
        "net-removed": [ps("ps1"), ps("ps2", B), march([r for r in u.MARCH if r[0] != "2026-03-27"])],
        "net-split": [ps("ps1"), ps("ps2", B), march(split)],
        "net-late": [ps("ps1"), march(late)],
        "net-too-late": [ps("ps1"), march(later)],
        "net-dollar": [ps("ps1", net=1860.0), march()],
        "net-one-credit": [ps("ps1"), ps("ps2", dict(B, payDate="2026-03-13")), march()],
        "net-outside": [ps("ps1"), st("bs", "2026-02-01", "2026-02-28", feb)],
        "net-unread": [ps("ps1", net=None), march()],
        "net-row-unread": [ps("ps1"), march(**{"transactions[1]__amount": None})],
        "payer-other": [ps("ps1"), march(other_payer)],
        "payer-provider": [ps("ps1"), march(provider)],
        "payer-old-job": [ps("ps1"), st("old", "2026-02-01", "2026-02-28",
                                        [("2026-02-13", "PAYROLL DEP OLDCO STAFFING", 900.0)]), march()],
        "salary-high": [lt(annualSalary=81120.0), ps("ps1"), ps("ps2", B)],
        "salary-bonus": [lt(), ps("ps2", B, bonus=1500.0, gross=3900.0)],
        "salary-edge": [lt(annualSalary=74880.0), ps("ps1")],
        "salary-edge-over": [lt(annualSalary=74881.0), ps("ps1")],
        "hourly-ok": [hourly, ps("ps1", stub)],
        "hourly-off": [hourly, ps("ps1", stub, rate=19.5)],
        "letter-other-employer": [lt(employer="Ashgrove Distribution Ltd."), ps("ps1"), ps("ps2", B)],
        "letter-no-pay": [lt(annualSalary=None), ps("ps1")],
        "letter-two-jobs": [lt(), ps("ps1"), ps("ps9", two_jobs)],
        "letter-operating-name": [lt(employer="Bellwood Analytics"), ps("ps1")],
        "employer-unread": [ps("ps1", employer=None), lt(employer=None)],
        "one-payslip": [ps("ps1")],
        "tool-editor": [ps("ps1", meta=editor), march(meta=dict(editor, creationDate="2026-04-14T21:42:00-04:00",
                                                                 modDate="2026-04-14T21:42:00-04:00"))],
        "tool-modified": [ps("ps1", meta=editor), march(meta=edited_later)],
        "tool-apart": [ps("ps1", meta=editor), march(meta=dict(editor, creationDate="2026-04-16T21:00:01-04:00",
                                                                modDate="2026-04-16T21:00:01-04:00"))],
        "tool-same-issuer": [ps("ps1", meta=editor), lt(meta=editor)],
        "tool-chrome": [ps("ps1", meta=chrome), march(meta=chrome)],
        "tool-word-letter": [ps("ps1", meta=word), lt(meta=word, employer="Ashgrove Distribution Ltd.")],
        "tool-word-bank": [ps("ps1", meta=word), march(meta=word)],
        "fonts-shared": [ps("ps1", meta={"fontSubsets": vera}), march(meta={"producer": "Bank engine 7",
                                                                            "fontSubsets": vera})],
        "fonts-other": [ps("ps1", meta={"fontSubsets": vera}),
                        march(meta={"producer": "Bank engine 7", "fontSubsets": "QWERTY+ArialMT"})],
        "fonts-same-tool": [ps("ps1", meta={"fontSubsets": vera}), march(meta={"fontSubsets": vera})],
        "copies": [ps("ps1", meta={"creator": "Mozilla/5.0 Chrome/131.0", "producer": "Skia/PDF m131"}),
                   photo("bank_statement", "bs")],
        "copies-scan": [(d("payslip", "ps1", source="pdf_scan"), [])],
        "freemail": [lt(contactEmail="hr.bellwood@gmail.com", contactDomain="gmail.com")],
        "company-mail": [lt(contactEmail="hr@bellwood.example", contactDomain="bellwood.example")],
        "letter-photo": [photo("employment_letter", "lt")],
        "odsp": [pp(), dl(), st("bs", "2026-03-01", "2026-03-31", sorted([("2026-03-31", "GOVT DEP ONT ODSP", 1408.0),
                                                                          ("2026-03-01", "E-TRANSFER SENT RENT",
                                                                           -985.0)]))],
        "nothing": [],
    }
    return {k: u.case(*parts) for k, parts in cases.items()}


def _flat(s: dict) -> list:
    return [s[k] if k != "evidence" else [[e[x] for x in ("docId", "page", "bbox", "text")] for e in s[k]]
            for k in ("ruleId", "ruleVersion", "status", "points", "title", "evidence", "question", "sourceLink",
                      "assessability")]


def _compare(py, js) -> list[str]:
    rows = [s.model_dump(mode="json", by_alias=True) for s in py]
    out = [] if len(rows) == len(js) else [f"signal count: python {len(rows)}, js {len(js)}"]
    for p, j in zip(rows, js):
        if not bench_extract._same(_flat(p), _flat(j)) or set(p) != set(j) or list(p) != list(j):
            out.append(f"{p['ruleId']}: python {p}, js {j}")
    return out


def _problems(jobs: dict) -> tuple[dict, dict]:
    js = bs.run_cross_js(jobs)
    py = {k: cross_doc_signals.run(*job) for k, job in jobs.items()}
    return {k: d for k in jobs if (d := _compare(py[k], js[k]))}, js


def test_stage_version_catalogue_and_observe_sets_are_the_same_on_both_sides():
    js = (bench_extract.REPO / "js" / "pipeline" / "cross-doc-signals.js").read_text(encoding="utf-8")
    assert re.search(r"STAGE_VERSION = '([^']+)'", js).group(1) == cross_doc_signals.STAGE_VERSION
    import json
    import subprocess
    probe = ("const S = require(process.argv[1]); process.stdout.write(JSON.stringify({rules: S.RULES.map((r) => "
             "[r.ruleId, r.ruleVersion, r.points, r.precision, r.info]), observe: [...S.OBSERVE].sort(), "
             "info: [...S.INFO].sort()}))")
    r = subprocess.run([bench_extract.node(), "-e", probe, str(bench_extract.REPO / "js" / "pipeline" /
                                                                "cross-doc-signals.js")],
                       capture_output=True, text=True, check=True, encoding="utf-8")
    got = json.loads(r.stdout)
    assert got["rules"] == [[x.rule_id, x.rule_version, x.points, x.precision, x.info]
                            for x in cross_doc_signals.DEFAULT_RULES]
    assert got["observe"] == sorted(cross_doc_signals.OBSERVE)
    assert got["info"] == sorted(cross_doc_signals.INFO)


def test_js_and_python_signals_identical_on_every_fixture():
    problems, js = _problems({b.parent.name + "/" + b.name: bs.cross_inputs(b) for b in bs.all_bases()})
    assert problems == {}
    assert sum(len(v) for v in js.values()) > 300


def test_js_and_python_signals_identical_on_edge_cases():
    problems, js = _problems(_synthetic())
    assert problems == {}
    statuses = {(s["ruleId"], s["status"]) for v in js.values() for s in v}
    for r in cross_doc_signals.DEFAULT_RULES:
        for status in ("fired", "passed", "abstained"):
            if (r.rule_id, status) not in statuses:
                assert r.info and status == "abstained" and r.rule_id == "X-META-03", (r.rule_id, status)
