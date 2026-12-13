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
