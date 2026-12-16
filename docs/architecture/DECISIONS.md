# LEASE architecture decisions

Decided one at a time, 2026-12-13 onward. Research behind each: `docs/research/`. LEASE stays a **free public tool**
(not a business for now).

## ADR-001 — Where the document pipeline runs
**Decision:** both. The pipeline runs **in the browser by default** (documents never leave the device), with an
**optional self-hosted Python backend** (FastAPI, grown from `docs/research/07-fastapi-integration-api/reference-service`)
for property managers who want to run it on their own machine or server.

**Why:** free tool, no hosting bill, strongest privacy by default; self-host gives better OCR/PDF tooling to those who
want it without LEASE holding anyone's documents.

**Consequences / guardrails against two implementations drifting:**
1. **One data contract.** Pydantic models are the source of truth; JSON Schema is generated from them and the JS
   pipeline validates against the same schema.
2. **One ruleset identity.** Every signal rule has an id and the ruleset has a version string shared by both sides
   (e.g. `ON-2026.12`). A result always records which ruleset produced it.
3. **Shared golden fixtures.** Synthetic documents + expected extractions + expected signals live in one folder as
   JSON; both `node --test` and `pytest` run them. A disagreement fails CI.
4. **Browser parity is the default bar.** A check ships to users only once it works in the browser; Python-only checks
   are marked `selfHostOnly` and shown as "not run" in the browser, never silently missing.
5. **Self-host does not phone home.** No LEASE-operated server sees documents. Licences must allow redistribution
   (no AGPL/GPL/non-commercial components; see research 02).
6. The browser can be pointed at a self-host URL (opt-in setting); otherwise it runs locally.

**Status:** accepted.

## ADR-002 — Pipeline stages and data model
**Decision:** nine stages, each a pure, versioned JSON-in/JSON-out function:
0 Admit (type sniff, size/page limits, sha256; only after consent) → 1 Classify (rules first; user can override) →
2 Extract (route by source: PDF text layer / MRZ / DL barcode / OCR) → 3 Normalize (typed records; **SIN removed**) →
4 Resolve (applicant entity + cross-doc `Comparison`s) → 5 Per-doc signals → 6 Cross-doc signals →
7 Assess (band + missing; **no outcome field**) → 8 Report (evidence file + audit entries, fixed disclaimer).

**Data model:**
- `Document {id, type, typeConfidence, source: pdf_text|pdf_scan|image, sha256, pages, pdfMeta, typeCues, typeOverriddenByUser}`
  (B5, contract 1.1.0: `typeCues` = classifier cues that matched, for the evidence file; `typeOverriddenByUser` = the
  user set the type and it wins over the classifier)
- `Field {docId, name, value, page, bbox, extractor, confidence, editedByUser, originalValue}`
- `Comparison {field, docA, docB, level: exact|equivalent|compatible|partial|conflict|unknown}`
- `Signal {ruleId, ruleVersion, status: fired|passed|abstained, points, title, evidence[{docId,page,bbox,text}], question, sourceLink, assessability}`
- `Assessment {rulesetVersion, band, missing[], signals[]}`

**Rules:** passed and abstained results are stored as well as fired (proof the same rules ran for everyone);
unreadable fields abstain with 0 points and a reason; every signal carries a question to ask the applicant;
user corrections keep `originalValue`, re-run signals, and are written to the audit log.

**Status:** accepted 2026-12-13.

## ADR-003 — Extraction per document type
**Decision:** cheapest reliable source first: PDF text layer → machine-readable codes (passport MRZ, DL PDF417) → OCR →
user confirms low-confidence fields. **No LLM in v1** (self-hosters may add one later behind the `Extractor`
interface, with their own key and their own residency responsibility).

| Document | First source | Browser | Self-host (Python) |
|---|---|---|---|
| Passport | MRZ (all check digits incl. composite) + printed page compare | JS MRZ parser (extended) | FastMRZ |
| Ontario DL | PDF417 barcode, then OCR front; DL number ↔ DOB (YY/DD only) | zxing-wasm (spike) + OCR | zxing-cpp + RapidOCR |
| Payslip | PDF text, else OCR | pdf.js text with positions | pdfplumber + pikepdf |
| Bank statement | Original PDF requested | pdf.js | pdfplumber (Docling later) |
| Employment letter | PDF text or OCR | pdf.js / OCR | pdfplumber / RapidOCR |
| Credit report, NOA/T4 | PDF text (ported in B14: `extractors/taxcredit.py`); SIN never read | js/pipeline/extract.js | pdfplumber |
| All PDFs | Metadata, revisions, signatures | pdf.js | pikepdf + pyHanko |

- (a) **OCR:** PP-OCRv5 ONNX models on onnxruntime-web in the browser = same models as RapidOCR in Python (parity).
  Spike first (≈15 MB download, phone speed); tesseract.js stays as fallback. Replaces `@paddlejs-models/ocr`.
  *Spike result (2026-12-14, research 08):* adopt. On photos CER 19 % vs tesseract 44 %, key fields 86 % vs 48 %;
  browser = Python RapidOCR (text similarity 0.96). Cost 27.7 MB and ~20 s per photo on a phone-speed CPU, so
  lazy-load it. OCR'd MRZ lines are exact only ~50 %: MRZ repair first (B6c), and D-MRZ-01/02 judge an OCR'd MRZ only
  as far as the check digits and the printed page back it (abstain otherwise).
- (b) **First release:** passport, Ontario DL, payslip, bank statement, employment letter.
- (c) Photos/screenshots of bank statements, credit reports, NOAs → "unassessable for file checks: ask for the
  original PDF", never "suspicious".

**Local Python ecosystem, one click (requirement):** `make selfhost` (Docker Compose: FastAPI service with Tesseract,
zxing-cpp and OCR models baked in, at http://localhost:8000/docs) and `make bench` (uv venv + pytest + golden fixtures,
no Docker). Both also exposed as VS Code tasks so they are a button in the editor. First item of the build phase.

**Status:** accepted 2026-12-13.

## ADR-004 — Signals catalogue v1
**Per document:** D-MRZ-01 MRZ check digits incl. composite (5, H) · D-MRZ-02 MRZ ↔ printed page (4, H) ·
D-DL-01 Ontario DL number ↔ surname initial + YY/DD, month excluded (4, H) · D-DL-02 DL barcode ↔ front (zxing-wasm
spike works: 30/35 photos with a rotation sweep, 0 misreads; research 08; built in B6d: number, DOB and names only, so a
re-issued card passes) (5, H) · D-PAY-01 payslip arithmetic (3/line, cap 6, H) · D-PAY-02 CPP/EI rate by year incl.
2027 (1 each, M) · D-BANK-01 running balance (4, H) · D-BANK-02 institution/transit validity (2, M) ·
D-PDF-01 edited after creation, signed PDFs exempt (5/2, M) · D-PDF-02 content date after PDF creation (3, H).

**Cross-document:** X-ID-01 name conflict between IDs (4, M) · X-ID-02 DOB differs between IDs (5, H) ·
X-ID-04 ID name ↔ financial docs (3 conflict / 1 partial, M) · X-PAY-01 net pay not in bank credits (±$1, ±3 business
days, splits) (3, M) · X-PAY-02 deposit payer ↔ employer, payroll providers abstain (2, M) · X-YTD-01 YTD gross
progression (4, H) · X-YTD-04 YTD CPP/EI over max / not progressing (2, H) · X-INC-01 letter salary vs payslip
annualised >20% (2, M) · X-EMP-01 employer name conflict (3, M) · X-META-01 same editing tool ≤24 h across issuers
(3, M–H) · X-META-02 identical font subsets across issuers (3, H) · X-DATE-03 overlapping statements, different
balances (5, H). Definitions and false-positive notes: research 04 §catalogue, research 01 §catalogue.

**Info only (0 points):** credit file newer than claimed history; income far above assessed income; free-mail
employer contact; all documents screenshots/print-to-PDF.
**Deferred (v2):** X-ADDR-*, X-DUP-* (needs consent wording), X-YTD-03, X-INC-02/04 (need NOA/T4 port), pixel forensics.
**Never:** rent-to-income or any income threshold; penalties for income source (OW, ODSP, EI, self-employed), thin or
new credit file, missing NOA.

**Scoring:** bands <3 low / 3–7 medium / ≥8 high; cap 10 per family; **high also needs** ≥1 high-precision signal
fired or 2 medium signals from different families; expired ID → completeness item (0 points); new rules start in
observe mode (0 points) until they pass golden fixtures with acceptable false positives.
*B13 (2026-12-15):* scoring D-PAY-01, D-BANK-01, D-PDF-02, X-YTD-01, X-YTD-04, X-META-02, X-DATE-03 (high precision,
text-layer PDF inputs); every other rule stays observed until real documents are measured. One dated decision and
reason per rule: `tests/parity/rule-decisions.json`.
*Families (B9, stage 7):* the middle part of the rule id: MRZ, DL, ID, PAY (D-PAY and X-PAY), BANK, PDF (D-PDF and
X-META: how a file was produced), YTD, INC, EMP, DATE; a new middle part is its own family. X-META-01 (M–H) counts as
medium for the high-band rule. A rule with no precision entry never opens the high band.

**Status:** accepted 2026-12-13.

## ADR-005 — Ontario rules enforced in code
Each rule has a test that fails if it regresses (same style as `tests/split.test.js`).
- **5a No outcome.** Remove `met`/`not_met`/`review` and overrides from `evaluate.js` and the realtor PDF "Outcome"
  line. Show "Evidence: n of m complete · k signals to review". The landlord may record their own decision and reason,
  labelled as theirs.
- **5b Credit minimum is a fact, not a status.** "Score 612 · your stated minimum 650", no colour/pass-fail.
- **5c Income gate.** Income fields locked until criteria include credit check, references and rental history.
  Remove the rent-to-income figure entirely and the "income covers rent" yes/no.
- **5d Same rules for every applicant.** Criteria + required documents live on the unit/listing, locked before the
  first applicant; changes create a new version for new applicants only, and are logged. Each required document
  type counts as one evidence item, complete once a document of that type is read (decided 2026-12-13).
- **5e No fees.** No fee/deposit field anywhere (test). Informational mention of government search fees is allowed.
- **5f Consent first.** Browser: LEASE generates a per-purpose consent form for the applicant to sign; the landlord
  records it before documents of that type can be read. Self-host: consent screen on the applicant link.
- **5g SIN never stored.** Removed at normalization; test feeds a T4/NOA and asserts no SIN-shaped value is stored.
- **5h Deletion (option A).** Images never persisted (test). Non-selected applicants: extracted personal data deleted
  **90 days** after the decision; a minimal record (date, documents received, signals fired/passed, landlord's
  reason; no names or numbers) kept **1 year** (HRTO complaint window), then deleted. Selected applicant's file moves
  to the tenancy record.
- **5i Dated rule packs.** Ontario ruleset versioned with effective dates (e.g. `ON-2026.12`).

**Status:** accepted 2026-12-13.

## ADR-006 — Evidence file and audit log
- **6a Audit log:** append-only, hash-chained (`sha256(prev + event)`), described as **tamper-evident, not
  tamper-proof** (in a browser the landlord controls the data). Stored in browser storage and included in the
  encrypted backup; on self-host, server-side with export. Events: consent recorded, policy locked/versioned, document
  admitted (hash + type), stage run (version), field corrected (field name only), signals run (ruleset version +
  fired/passed/abstained ids), evidence exported, landlord decision recorded, deletion executed (receipt).
  **No personal data in the log**, so it serves as the 1-year minimal record (ADR-005 5h).
- **6b Evidence file (PDF + JSON):** header (unit, policy version, ruleset version, generated at); fixed disclaimer
  "Automated signals for review. Not a determination of authenticity."; completeness; fired signals with evidence
  (document, page, text read, source link) and a question each; one-line passed/abstained summary; "Landlord's
  decision and reason" section labelled as theirs; audit head hash in the footer. Image crops only when generated in
  the same session (images are never stored). Replaces the screening report and realtor summary (realtor variant =
  shorter, no outcome). Non-Latin names depend on PR #29.
- **6c Applicant copy:** neutral list of points to clarify, no points or bands; supports the applicant's chance to
  respond and PIPEDA access.

**Status:** accepted 2026-12-13.

## ADR-007 — Test strategy
- **7a Shared fixtures** in `fixtures/` (read by `node --test` and `pytest`): `personas/<id>/` (persona.json ground
  truth, generated docs as PDF + photo variants, expected fields and signals) and `variants/<id>--<operator>/`.
  Python generator in the bench: reportlab (BSD) PDFs from several issuer templates; Pillow/OpenCV photo degradation;
  MRZ with correct check digits. Seed: 6 personas with diverse names and income types (salaried, hourly, ODSP,
  self-employed, two employers, newcomer with thin file).
- **7b Variants:** tamper operators must fire their expected signal and nothing else; legitimate-but-tricky variants
  (signed PDF, Word letter printed to PDF, ADP payer, split deposits, bonus stub, benefits income, nickname /
  transliteration, two employers) must not fire or must abstain.
- **7c Levels:** rule unit tests (JS + Python) · stage contract tests (shared JSON Schema) · golden end-to-end per
  persona in both implementations · JS↔Python parity (exact for PDF text path, field-accuracy tolerance for OCR) ·
  ADR-005 compliance tests · Playwright browser smoke test.
- **7d Metrics:** `make bench-report`: per-rule precision/recall, OCR field accuracy per doc type, false-positive parity
  across persona groups; rules leave observe mode only when they pass.
- **7e CI:** GitHub Actions: node tests, pytest, parity, self-host Docker smoke (health + one persona end to end).
- **7f** No real documents in the repo. Local private testing decided later.

**Status:** accepted 2026-12-13.
