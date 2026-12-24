# ⚖️ Ontario rules in code

LEASE helps Ontario landlords screen applicants **fairly and lawfully**: the Residential Tenancies Act, the Human
Rights Code (receiving public assistance is a protected ground) and PIPEDA consent. These rules are not left to good
intentions: **each one has a test that fails if it regresses** (`tests/compliance.test.js`, and
`selfhost/tests/test_compliance.py` / `test_contract_compliance.py` for the self-host).

> ⚠️ Information, not legal advice. When a change touches any rule below, update this page and its test in the same
> pull request.

## 📜 The rules (ADR-005)

- **5a No outcome.** LEASE never approves, rejects or recommends. It shows an evidence status: "Evidence: n of m
  complete · k signals to review". The landlord may record their own decision and reason, labelled as theirs. Old
  saved override data is ignored.
- **5b Credit minimum is a fact, not a status.** "Score 612 · your stated minimum 650". LEASE never turns it into a
  pass or a fail. The landlord may mark the Credit report and Payslips stages Verified or Issue Found themselves (decided
  2026-12-17, renamed from Pass / Fail 2026-12-24); that mark is theirs, Issue Found needs a reason, and the audit
  log records the stage and the mark only.
  Results LEASE works out itself (document reader, employer check, LTB search) read Pending until the landlord sets them.
  The applicant comparison still shows no pass/fail wording.
- **5c Income only alongside other evidence.** Income is recorded only when the unit's policy also asks for a credit
  check and references / rental history. **No rent-to-income figure** and no "income covers rent" yes/no, anywhere.
- **5d Same rules for every applicant.** The unit's screening policy (required documents, stated credit minimum) is
  fixed before the first applicant; a change makes a new version for new applicants only, and is logged. Each required
  document type counts as one evidence item, complete once a document of that type is read.
- **5e No fees.** No application fee or deposit field anywhere in screening. An informational mention of government
  search fees is allowed (whitelisted in the test).
- **5f Consent first.** A per-purpose consent form for the applicant; the landlord records consent before documents
  of that type can be read. Self-host: a consent screen on the applicant link.
- **5g SIN never stored.** Removed at normalization (stage 3); extractors and the save path drop SIN-shaped numbers
  while keeping phone numbers, amounts and MRZ lines.
- **5h Deletion.** Document images are never persisted. For applicants who were not selected, extracted personal
  data is deleted **90 days** after the decision; a minimal record (date, documents received, signals fired/passed,
  whether a reason was recorded; no names or numbers) is kept **1 year** (the Human Rights Tribunal complaint
  window), then deleted. The selected applicant's file moves to the tenancy record.
- **5i Dated rule packs.** The Ontario ruleset is versioned with effective dates (`ON-2026.12`), and every result
  records which ruleset produced it.

`tests/compliance.test.js` reads the 90-day / 1-year numbers in **5h** above and checks them against
`RETENTION` in `js/retention.js`, so this page and the code cannot drift apart.

## 🚫 Never

| Never | Why | Guarded by |
|---|---|---|
| Approve / reject / decline / pass-fail / "fraud score" wording | LEASE shows evidence; the landlord decides | `compliance.test.js` (screens and banned identifiers in `js/` and `app.html`) |
| Rent-to-income, or any income threshold | Discriminates against protected groups | 5c tests, pipeline "never a signal" list |
| Penalising income source (OW, ODSP, EI, self-employed), a thin or new credit file, a missing NOA | Human Rights Code | Fixtures (`p03--odsp_income`, `p05--two_employers_cpp`, …) must not fire |
| Calling a document "fake" or "suspicious" | Signals are questions to ask, not findings | Fixed disclaimer, applicant copy (6c) |
| Storing a SIN or a document image | Not needed; high harm if leaked | 5g, 5h tests |
| Sending applicant data to a LEASE server | There isn't one | [Data and privacy](data-and-privacy.md#-what-leaves-the-browser) |

## 📅 Dated Ontario rules

| Rule | Where | Upkeep |
|---|---|---|
| Rent-increase guideline by year | `RENT_GUIDELINES` in `js/deadlines.js` | Add next year's each summer |
| N1: 12 months between increases, 90 days' notice, guideline cap or exempt | `js/deadlines.js` | |
| Bill 60: N4 termination after 7 days; N12 compensation | `js/notice-rules.js` (`tests/notice-rules.test.js`), `/guides/n4-7-day-rule` | Re-check when the LTB changes forms |
| LTB form versions | `js/notice-rules.js`, `js/notices.js` | |
| CPP / EI rates and maximums by year (D-PAY-02, X-YTD-04) | `js/pipeline/per-doc-signals.js`, `cross-doc-signals.js` · `selfhost/lease_pipeline/rules/payslip.py`, `ytd.py` | Add each new year |
| Guides' "Last checked" dates | `guides/*.html` (`tests/guides.test.js`) | Re-check when rules change |

## ✍️ Copy

The same words everywhere: evidence, signals to review, points to clarify, the landlord's decision. Plain words for
landlords, information not legal advice, and the fixed disclaimer on every evidence file: *"Automated signals for
review. Not a determination of authenticity."*
