# 🔬 Document pipeline

The pipeline turns an applicant's documents into an **evidence file**: the fields it read, how the documents
agree or disagree, and signals for the landlord to look into. It **never decides** (see
[Ontario rules in code](compliance.md)).

It exists twice, and both copies must give **the same JSON for the same input**:

| | Browser (default) | Self-host (optional) |
|---|---|---|
| Code | `js/pipeline/*.js` | `selfhost/lease_pipeline/` |
| Runner | `js/pipeline/run.js` → `LEASE_PIPELINE.run(files, opts)` | `pipeline.py` |
| PDF text | pdf.js (`pdfjs-textlayer.js`) | pdfplumber / pikepdf (`textlayer.py`) |
| Photos (OCR) | PP-OCRv5 on onnxruntime-web, tesseract.js fallback (`ocr.js`) | RapidOCR, same model files (`ocr.py`) |
| Licence barcode | zxing-wasm (`barcode.js`) | zxing-cpp (`barcode.py`) |

## 🪜 Stages

Each stage is a pure, versioned, JSON-in/JSON-out function (ADR-002). The version of every stage goes into the
evidence file.

| # | Stage | Browser · Python | Does |
|---|---|---|---|
| 0 | **Admit** | `admit.js` · `stages/admit.py` | Only after consent for the document's purpose. Sniffs the type, checks size and page limits, hashes (sha256). |
| 1 | **Classify** | `classify.js`, `classify-rules.js` · `stages/classify.py` | Rules first; the type the landlord gave wins (`typeOverriddenByUser`). Keeps the matching cues. |
| 2 | **Extract** | `extract.js`, `layout.js` · `extractors/*` | Cheapest reliable source first: PDF text layer → MRZ / PDF417 → OCR. Every `Field` keeps page, box, extractor and confidence. |
| 3 | **Normalize** | `normalize.js` · `stages/normalize.py` | Typed values (dates, money, names). **The SIN is removed here** and never stored. |
| 4 | **Resolve** | `resolve.js` · `stages/resolve.py` | One applicant across documents; `Comparison`s (exact, equivalent, compatible, partial, conflict, unknown). |
| 5 | **Per-document signals** | `per-doc-signals.js` · `rules/*` | `D-…` rules on one document. |
| 6 | **Cross-document signals** | `cross-doc-signals.js` · `rules/*` | `X-…` rules across documents. |
| 7 | **Assess** | `assess.js` · `stages/assess.py` | Band and what is missing. **No outcome field.** |
| 8 | **Report** | `report.js` · `stages/report.py` | The evidence file, audit entries and the fixed disclaimer. |

### 📐 Data model (`schema/`, generated from Pydantic: `make schema`)

- `Document {id, type, typeConfidence, source: pdf_text|pdf_scan|image, sha256, pages, pdfMeta, typeCues, typeOverriddenByUser}`
- `Field {docId, name, value, page, bbox, extractor, confidence, editedByUser, originalValue}`
- `Comparison {field, docA, docB, level}`
- `Signal {ruleId, ruleVersion, status: fired|passed|abstained, points, title, evidence[], question, sourceLink, assessability}`
- `Assessment {rulesetVersion, band, missing[], signals[]}`

Passed and abstained results are stored as well as fired ones: proof that the same rules ran for every applicant.
An unreadable field **abstains** with 0 points and a reason. A landlord's correction keeps `originalValue`,
re-runs the signals and writes a `field corrected` audit event (field name only).

## 📄 Documents and extraction (ADR-003)

| Document | First source | Notes |
|---|---|---|
| Passport | MRZ (all check digits, incl. composite) + printed page | OCR'd MRZ lines are repaired by position (`mrz_repair.py` = `extract.js` MRZ_REPAIR) |
| Ontario driver's licence | PDF417 barcode on the back, then OCR of the front | Barcode read with a rotation sweep (±2…±20°) for tilted photos |
| Payslip | PDF text, else OCR | |
| Bank statement | Original PDF | A photo or screenshot is "unassessable for file checks: ask for the original PDF", never "suspicious" |
| Employment letter | PDF text or OCR | |
| Credit report, NOA, T4 | PDF text (`extractors/taxcredit.py`) | SIN never read |

**No LLM.** OCR models are served by the site (`models/ocr/`, sha256-checked, about 28 MB, loaded on the first
photo). Nothing leaves the device. Scanned PDFs without a text layer are not OCR'd yet; only photos are.

## 🚨 Signals and scoring (ADR-004)

Rule ids are `D-<FAMILY>-nn` (one document) or `X-<FAMILY>-nn` (across documents). Each has points and a precision
(H high, M medium).

| Family | Rules |
|---|---|
| MRZ | D-MRZ-01 check digits · D-MRZ-02 MRZ ↔ printed page |
| DL | D-DL-01 licence number ↔ surname initial and birth date · D-DL-02 barcode ↔ front |
| ID | X-ID-01 name conflict between IDs · X-ID-02 birth date differs · X-ID-04 ID name ↔ financial documents |
| PAY | D-PAY-01 payslip arithmetic · D-PAY-02 CPP/EI rates by year · X-PAY-01 net pay not in bank credits · X-PAY-02 deposit payer ↔ employer |
| BANK | D-BANK-01 running balance · D-BANK-02 institution / transit number |
| PDF | D-PDF-01 edited after creation (signed PDFs exempt) · D-PDF-02 content dated after the file was made · X-META-01 same editing tool across issuers · X-META-02 identical font subsets across issuers |
| YTD | X-YTD-01 year-to-date gross progression · X-YTD-04 CPP/EI over the maximum or not progressing |
| INC / EMP / DATE | X-INC-01 letter salary vs payslips · X-EMP-01 employer name conflict · X-DATE-03 overlapping statements with different balances |

**Bands:** under 3 points low · 3–7 medium · 8+ high. Points are capped at 10 per family, and **high also needs**
one high-precision signal fired, or two medium ones from different families.

**Observe mode:** a new rule scores 0 points until it passes the golden fixtures with acceptable false positives.
Since B13 (2026-12-15) seven rules score: D-PAY-01, D-BANK-01, D-PDF-02, X-YTD-01, X-YTD-04, X-META-02, X-DATE-03.
The rest are observed until real documents are measured. Each rule's dated decision and reason:
`tests/parity/rule-decisions.json` (checked by both test suites).

**Never a signal:** rent-to-income or any income threshold; income source (OW, ODSP, EI, self-employed); a thin
or new credit file; a missing NOA.

### ➕ Adding or changing a rule

1. Write it in **both** `js/pipeline/{per-doc,cross-doc}-signals.js` and `selfhost/lease_pipeline/rules/*.py`,
   with the same id, version, points and question for the applicant.
2. Add a tamper variant that must fire it (and nothing else) and, if it can misfire, a tricky variant that must not
   (`make fixtures`).
3. Give it a decision in `tests/parity/rule-decisions.json` (observe until measured).
4. `make goldens`, review the diff, then `make test`. CI fails if JS and Python disagree.

## ⚖️ Parity

- `selfhost/tests/test_pipeline_parity.py` runs both pipelines over every fixture folder and compares the evidence
  files; the goldens live in `tests/parity/evidence/`.
- Photos: the goldens read the committed OCR output (`fixtures/**/ocr/`, `make ocr-fixtures`) so JS = Python stays
  exact; the live engines are held to that output within a tolerance (`tests/e2e/ocr.spec.js`, CI's photo-engine step).
- Per-stage parity tests: `test_*_parity.py` in `selfhost/tests/`, `tests/parity/*-cases.json` shared with Node.
