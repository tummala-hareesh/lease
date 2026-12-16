# LEASE v2 build order

Follows ADR-001…007 in [DECISIONS.md](DECISIONS.md). Each step is one branch + PR with its own tests; a step is done
when its acceptance check passes. New checks are prototyped in the Python bench, then ported to JS (ADR-001).

| Step | What | Acceptance |
|---|---|---|
| **B0** Housekeeping | Branch `arch/v2`; commit `docs/research` + `docs/architecture`. Triage open PRs: merge #24 (LTB form versions, P1) and #29 (Unicode font, needed by the evidence file); rework #28 (applicant comparison) to show completeness + signals side by side with no ranking (ADR-004); review #26, #27. | PR list clean; docs on GitHub |
| **B1** One-click local Python | `selfhost/` (grown from research 07 reference-service): `lease_pipeline/` package + `api/`; `Dockerfile` (Tesseract, zxing-cpp, OCR models), `docker-compose.yml`, `Makefile` (`make bench`, `make selfhost`, `make test`), `.vscode/tasks.json` buttons. | One click → http://localhost:8000/docs; `make bench` green with no Docker |
| **B2** Compliance fixes in today's app | ADR-005 5a–5c, 5e, 5g: remove outcomes/overrides, credit minimum as fact, income gate, remove rent-to-income, no-fee and no-SIN tests. | `node --test` green incl. new compliance tests; ships to users |
| **B3** Data contract | Pydantic models for ADR-002 → generated JSON Schema in `schema/`; JS validation; contract tests both sides. | Same schema validates JS and Python stage outputs |
| **B4** Fixture generator | reportlab issuer templates, photo degradation, MRZ builder; persona 1 end to end, then 6 personas; tamper + tricky operators. | `make fixtures` regenerates deterministically (fixed seeds) |
| **B5** Stages 0–1 | Admit (sniff, limits, sha256, consent gate) + classify (rules first). | Golden classify results match, JS = Python |
| **B6** Stages 2–3, one document type at a time | Payslip (PDF text) → bank statement → passport MRZ → employment letter → Ontario DL. Spikes in parallel: PP-OCRv5 on onnxruntime-web; zxing-wasm for PDF417. Normalize incl. SIN removal. | Field accuracy table per type in `make bench-report` |
| **B7** Stage 4 resolver | Names, DOB, employers (payroll providers), addresses → `Comparison`s. | Tricky-name variants resolve; no false conflicts |
| **B8** Stages 5–6 signals | ADR-004 catalogue in order of precision; all start in observe mode. | Each rule: fires on its tamper variant only, silent on tricky variants |
| **B9** Stages 7–8 | Assess (bands, family cap, strong-evidence rule), evidence file PDF+JSON, hash-chained audit log, applicant copy, consent form. | Evidence file golden snapshot; audit chain verifies |
| **B10** Policy + retention | Criteria/documents per unit, versioned (5d); 90-day / 1-year deletion with receipts (5h). | Clock-mocked deletion tests |
| **B11** Browser integration | New pipeline replaces `doc-reader`/`risk` paths; Playwright smoke; GitHub Actions CI incl. parity + Docker smoke. | CI green on PR |
| **B12** Self-host wiring | API runs the Python pipeline; browser "use my self-host URL" setting (opt-in). | Same persona gives identical evidence JSON via browser and self-host |

## Status (2026-12-16)

B0–B12 are done on `arch/v2`. Every scored rule fires on its own tamper variant only, and nothing fires on clean
personas or tricky variants. JS and Python give the same evidence file for all 35 fixture folders, and the browser app
runs the v2 pipeline (Playwright smoke test). B0: PRs #24, #26, #27 and #29 merged to `main`, #30 to `arch/v2`, #28
closed (superseded by #30). Since B13 (2026-12-15) seven rules score; the rest stay in **observe mode** (0 points).

B6b done (2026-12-15): photos are read with OCR in the browser (PP-OCRv5 on onnxruntime-web, models served by the
site, tesseract.js fallback) and on the self-host (RapidOCR, same models; in the Docker image). OCR lines become the
shared text layer (detector padding removed, page deskewed, watermarks dropped), then the usual extractors plus a
pattern pass for ID photos whose labels are unreadable. Printed fields on the fixture photos: 75–98 % exact, no field
ever gets another field's value; MRZ 16 % until B6c (the MRZ rules abstain on photos). No band, point or fired rule
changed on any fixture folder; the only new conflicts from photos are in the name/DOB-change tamper variants. Goldens
read the committed OCR layers (`fixtures/**/ocr/`, `make ocr-fixtures`), so JS = Python stays exact; the live
engines are held to them within a tolerance (`tests/e2e/ocr.spec.js`, `selfhost-smoke`). One OCR pass per photo:
the legacy reader reads the same text.

B6c done (2026-12-15): OCR'd MRZ lines are repaired by position (`extractors/mrz_repair.py` = `extract.js`
MRZ_REPAIR): look-alikes become letters in names and nationality and digits in dates and check digits, and a filler
run one `<` short or long is fixed. Line 2 of every fixture passport photo now matches its PDF exactly; MRZ fields
are 87 % exact on photos (`make bench-report`; it was 16 %), the rest being names left unread on purpose.
D-MRZ-01 (v3) fires on an OCR'd MRZ only when nothing the failing digit covers was repaired and its data matches the
printed page; otherwise it abstains. D-MRZ-02 (v2) compares only MRZ fields whose check digit adds up, and names only
when line 1 needed no repair (no check digit covers them: EMILIE read as EM1L1|E would repair to EMILIIE). Fixtures:
the photos of `mrz_digit_break` fire D-MRZ-01 and those of `passport_printed_number_edit` fire D-MRZ-02, exactly as
their PDFs do; no clean photo fires. A misread check digit itself (3 read as 8) on otherwise clean data still fires:
nothing tells it from a changed one, so a fire on a photo asks for the original.

B6d done (2026-12-15): the back of an Ontario licence is read from its PDF417 barcode. Browser: zxing-wasm 3.1.9
from jsDelivr, loaded on the first licence photo (`js/pipeline/barcode.js`); self-host: zxing-cpp 3.2.2 (the barcode
extra, in the Docker image). Both retry a miss rotated by ±2…±20° (the detector tolerates about 2° of skew). The AAMVA
payload becomes `barcode*` Fields (`extractors/aamva.py` = `extract.js` AAMVA). D-DL-02 runs on the back and compares
it with every licence front in the file on what a re-issued card keeps (number, date of birth, names), up to OCR slips
when the front is a photo. Fixtures: every licence now has a back photo and a tilted one (pdf417gen; decoded payloads
committed under `fixtures/**/barcode/`, `make barcode-fixtures`); `make bench-report`: 10/10 backs decoded, 5 only
with the sweep, 80/80 fields exact. `dl_number_day_edit` now also fires D-DL-02 (its back keeps the real number); the
new tricky variant `dl_reissued_back` (the back of the previous card) fires nothing. Decoding takes under 1 s per
photo on the self-host, even on a front, where the whole sweep finds nothing. Whether real Ontario licences carry a full
AAMVA payload is still UNVERIFIED (research 02): D-DL-02 starts in observe mode.

B14 done (2026-12-15): the T4, Notice of Assessment and credit report are read by the pipeline
(`extractors/taxcredit.py` = `js/pipeline/extract.js` TAXCREDIT; extract 0.4.0, normalize 0.4.0), with the legacy
reader's facts plus what stage 4 compares: T4 taxYear, employer, employee, box 14, box 22; NOA taxYear, assessmentDate,
taxpayerName, address, lines 15000 and 23600; credit report bureau, fullName, dateOfBirth, address, reportDate, score,
collections, latePayments, inquiries, publicRecords, bankruptcies. New fixtures (one fictional layout each, labelled
synthetic): p01 T4 2025 + Equifax-named report, p04 NOA 2025 + TransUnion-named report; no rule fires on them (no
ADR-004 rule reads these types yet). In the app, their document cards (`d.f`) and the ID card's name and expiry come
from the v2 fields (`pipelineApplyFields`), which retires the legacy OCR name guess; `js/extract.js` reads them only
when the current rules cannot run (LEASE not opened from its web address). A guessed ID name no longer fills in the
applicant's name.

B13 done (2026-12-15): a dated decision for each of the 22 rules (`tests/parity/rule-decisions.json`, checked against
both runtimes). Every rule passes the golden fixtures (it fires on its own tamper variant only), so two more conditions
decided: ADR-004 precision high, and the usual real-world input a text-layer PDF. **Scoring now:** D-PAY-01, D-BANK-01,
D-PDF-02, X-YTD-01, X-YTD-04, X-META-02, X-DATE-03. **Still observed:** the ID rules (D-MRZ-01/02, D-DL-01/02, X-ID-02:
high precision, but they judge phone photos read by OCR, whose real-phone accuracy is not measured yet), the
medium-precision rules (D-PAY-02, D-BANK-02, D-PDF-01, X-ID-01, X-ID-04, X-PAY-01, X-PAY-02, X-INC-01, X-EMP-01,
X-META-01: legitimate causes the synthetic fixtures cannot measure), and the info-only X-META-03 and X-EMP-02. Effect on
the fixtures: clean personas and tricky variants stay low (0 points); six tamper variants move to medium (3–5
points), `ytd_cpp_stall` gets 2 points and stays low; nothing reaches high. Review with real-document results (B15 and after).

Landing page and entry point (2026-12-16, on `arch/v2`): the landing page is the entry at `/` and the app moved
to `/app`, with old `/#/...` links forwarded (#32, #34). The app and guides share the landing page's design system
(#33, via #34; see DESIGN.md). E-signing for the Standard Lease is shown as planned (issue #31, `megastar:backlog`).
A free 30-minute webinar sign-up (Tally form → Calendly event; LEASE stores nothing) sits beside "Explore LEASE
yourself" at the end of the page (#36–#38). Shipped to production with B15 (#39).

Backlog (2026-12-15): issues #19 (applicant comparison per unit), #21 (ES modules + data-action delegation) and #22
(enforce the CSP) are researched and labelled `megastar:backlog`; none is picked for a build yet.

## Next (unblocked by B6–B12)

| Step | What | Acceptance |
|---|---|---|
| ~~**B6b** OCR engine~~ | Done 2026-12-15 (see Status). | `make bench-report` "Photos (B6b)"; `tests/e2e/ocr.spec.js` |
| ~~**B6c** MRZ repair~~ | Done 2026-12-15 (see Status). | `tests/parity/mrz-ocr-cases.json`, `mrz-repair-cases.json` |
| ~~**B6d** D-DL-02~~ | Done 2026-12-15 (see Status). | `tests/parity/dl-barcode-cases.json`; `tests/e2e/barcode.spec.js` |
| ~~**B13** Rules leave observe mode~~ | Done 2026-12-15 (see Status). | `tests/parity/rule-decisions.json` |
| ~~**B14** Port credit report, NOA, T4~~ | Done 2026-12-15 (see Status). | `test_extract_fixtures.py` (B14 cases); `tests/e2e/smoke.spec.js` |
| ~~**B15** Ship v2~~ | Done 2026-12-16: `arch/v2` merged into `main` (#39), production on the Vercel project `lease-ontario`. Real-phone OCR timing (research 08 limitation) is still to be measured on the live site. | CI green; old saved data loads (tests/legacy-data.test.js) |

Open notes: when the CSP is enforced, a self-host server at a non-localhost https address needs `connect-src`; the
`/v1/evidence-file` request field is capped at 4 MB, including the audit log.
B6b–B6d notes: scanned PDFs (no text layer) are not OCR'd, nor their barcodes read, by the v2 pipeline yet, only photos (render the page with pdf.js
/ pypdfium2, then the same path). The legacy ID reader's name guess on OCR text is poor (it read "On Kiv Ottawa" as
the name on a licence photo and flags a name mismatch the v2 fields do not show): retired in B14. A CSP that is
enforced needs `'wasm-unsafe-eval'` in `script-src` for onnxruntime-web.
