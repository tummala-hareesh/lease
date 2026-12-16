# Research context (shared brief for all research topics)

Read this before researching. Saved 2026-12-13.

## Product
LEASE is today a free, browser-only Ontario landlord toolkit (repo root: `index.html`, `js/`). The redesign adds a
paid, hosted **LEASE Intake** service for Ontario realtors, brokerages, property managers and multi-unit landlords:

- Applicant gets a link → gives consent (versioned, per purpose) → uploads a fixed document set (same for every
  applicant of a listing).
- Pipeline: classify documents (Canadian driver's licence, passport, employment letter, payslip, bank statement,
  credit report, notice of assessment / T4) → extract fields (name, DOB, expiry, employer, pay, deposits…) →
  fraud **signals** (per document and across documents) → evidence file + append-only audit log.
- **Role:** show evidence and signals. The customer decides. The product never accepts/rejects applicants.
- Fixed disclaimer: "Automated signals for review. Not a determination of authenticity."

## Hard rules (Ontario)
- No application fee step; no damage deposits.
- No automatic rejection on income ratio or income alone (OHRC; Kearney v. Bramalea). Income may be considered only
  together with credit references, rental history and credit checks (O. Reg. 290/98).
- Same documents and criteria for every applicant, with an audit log.
- Consent before processing; collect only the standard set (PIPEDA).
- Automatic deletion of images and extracted data on a schedule.
- Canadian data residency.
- Bill 60 (2025): N4 window 14 → 7 days; RTA amendments in force Sept 21, 2026 (OIC 618/2026).

## Stack ideas already discussed
PaddleOCR / Tesseract / docTR; PassportEye + `mrz` (Canadian passport MRZ starts `P<CAN`); pdfplumber / PyMuPDF;
OpenCV; Pydantic; FastAPI; vision LLM as fallback extractor. Cloud: Azure Document Intelligence, AWS Textract,
Google Document AI, or vision-LLM APIs, all with Canadian residency. Candidate regions: AWS ca-central-1 / ca-west-1,
Azure Canada Central / East, GCP northamerica-northeast1/2.

## Existing code worth knowing (JavaScript, browser)
- `js/extract.js`: classifier + field extractors (ID incl. MRZ check digits, payslip math, bank statement, letter).
- `js/risk.js`: evidence-linked signals with fixed points → low/medium/high band (never "fraud score").
- `js/doc-authenticity.js`: PDF metadata checks (producer, create/modify dates, incremental updates).
- `tests/fixtures/documents.js`: synthetic fixtures.

## Prior research findings (summary)
- Fraud is common: one Toronto PM flagged 90 of 175 applications in 6 months (falsified pay stubs, fake credit
  reports, invalid IDs). Mississauga case: two Ontario DLs, same name, different DOBs. Organized groups use fake
  tenant applications (32 cases ON/BC, Globe and Mail).
- Income/employment verification is manual (phone the employer).
- US-built tools default to steps illegal in Ontario (fees, ratio auto-rejects, T4-only filters).
- Competitors: RentZoro (free, Express Screen Feb 2026), mipropertyportal, Yardi, SingleKey (SOC 2), FrontLobby,
  Openroom, Certn, LandlordEzy. Competing on screening price is a losing strategy.
- Recommendation: lead with Ontario-compliant intake + fraud signals; evidence file as supporting feature;
  integrate with property-management platforms.

## Output convention (every topic)
`docs/research/<NN-topic-slug>/deep-dive.md` — full findings, sources with URLs and access date, tables, open
questions, confidence levels.
`docs/research/<NN-topic-slug>/summary.md` — at most ~1 page: key findings, recommendation for LEASE, open questions.
Mark anything unverified as such. Not legal advice. Never use real applicant data.
