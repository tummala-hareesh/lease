# 🧪 Testing

**Tests first, always:** add or change a test, see it fail, then change the code. Each suite runs locally with one
command and on every push in CI.

## 🧷 Suites

| Suite | Command | What it covers |
|---|---|---|
| 🟨 Browser app (Node) | `node --test tests/*.test.js` | Pure modules, screens rendered in a Node vm, pipeline stages, compliance rules, landing page, design tokens. No install. |
| 🐍 Pipeline (Python) | `make bench` (pytest in `selfhost/`) | Stages, extractors, rules, API endpoints, JS ↔ Python parity, schema, fixtures tree |
| 🌐 Browser (Playwright) | `make e2e` | Real Chromium, under the production headers and CSP: every route and button, landing page, app smoke test, OCR, licence barcode, pdf.js text layer |
| 🧩 Scripts | `python3 -m unittest discover -s scripts` | The Tally webinar form builder |
| 🐳 Self-host smoke | `make selfhost && make selfhost-smoke` | The Docker image answers `/health` and gives a persona's golden evidence file |

`make test` runs the Node tests, the script tests and `make bench`.

## 🟨 Node tests (`tests/*.test.js`)

- **Loading browser code:** `tests/load-extractors.js` (`loadExtractors()`, `loadModule('router')`) loads one pure
  file; `tests/load-app.js` (`loadApp()`) loads every `js/` file that `app.html` lists into one vm context with a
  small DOM stub, so tests can render screens and check the HTML.
- **Groups:**
  - Core: `store`, `legacy-data`, `backup`, `audit`, `consent`, `policy`, `retention`, `router`, `split`, `rentals`, `deadlines`
  - Ontario rules: `compliance`, `notice-rules`, `ltb-rules`, `ltb-names`
  - Pipeline: `stage-*`, `pipeline-*`, `parity-classify`, `rule-decisions`, `fixtures-*`, `extractors`
  - Evidence and screens: `evidence-*`, `risk`, `realtor`, `ux-*`
  - Site: `landing`, `entry`, `guides`, `design-tokens`, `ci`, `pulse`, `selfhost-client`, `pdf-unicode`
- Tests marked `todo` are known gaps, not failures.

## 🧾 Fixtures and goldens (ADR-007)

No real documents, ever. Everything is synthetic and deterministic:

| Path | What | Regenerate |
|---|---|---|
| `fixtures/personas/p01…p06/` | Six personas with varied names and income types (salaried, hourly, ODSP, self-employed, two employers, newcomer with a thin file): `persona.json`, documents (PDF + photos), text layers, OCR and barcode output, expected fields and signals | `make fixtures` (check: `make fixtures-check`) |
| `fixtures/variants/<persona>--<operator>/` | **Tamper** variants (must fire their signal and nothing else) and **tricky** legitimate ones (signed PDF, Word letter printed to PDF, ADP payer, split deposit, bonus stub, ODSP income, nickname, two employers, re-issued licence: must not fire) | same |
| `fixtures/**/ocr/`, `…/barcode/` | Committed photo-engine output the goldens read | `make ocr-fixtures`, `make barcode-fixtures` |
| `tests/parity/evidence/` | Golden evidence file per fixture folder + the stage 8 snapshot | `make goldens` (check: `make goldens-check`) |
| `tests/parity/*-cases.json` | Shared per-stage cases for Node and Python | by hand |
| `tests/parity/rule-decisions.json` | Each rule: scoring or observed, with a dated reason | by hand |

After `make goldens`, **review the diff**: a changed golden is a changed result for landlords.

## 🌐 Browser tests (`tests/e2e/`)

Playwright + Chromium, served by `tests/e2e/server.js` (a static server that maps clean URLs like Vercel).

| Spec | Checks |
|---|---|
| `landing.spec.js` | No CSP violations under an enforced policy (`script-src 'self'`), no sideways scroll at 390 and 1440 px, buttons ≥ 44 px, closing buttons centred and level, links lead to real app routes, old `/#/…` links forwarded |
| `routes.spec.js` | Every app route under the enforced CSP: clicks each button and link with a handler (skipping deletes, downloads, print, mail and file dialogs), then downloads the evidence-file and lease PDFs; fails on any error, dead handler or CSP violation |
| `lease-form.spec.js` | Two applicants on one official lease: unit answers, long text, a non-Latin name, the file names, then everyone signs; reads the PDFs back |
| `esign.spec.js` | A landlord draws and a tenant types their name; the signed PDF downloads with the signing record and is found again on the unit page (#31) |
| `smoke.spec.js` | Persona p01 uploaded end to end, a tamper variant, data saved by older versions |
| `ocr.spec.js` | The live OCR engine reads fixture photos like the committed output, within a tolerance |
| `barcode.spec.js` | zxing-wasm reads the licence barcodes |
| `textlayer.spec.js` | pdf.js text layer = the committed fixture text layers |

If Chromium cannot start, the suite skips with the reason (`global-setup.js`); CI sets
`LEASE_E2E_REQUIRE_BROWSER=1` so it fails instead.

## 🤖 CI

`.github/workflows/ci.yml` runs on pushes to `main` (and `arch/v2`) and on every pull request:

| Job | Runs |
|---|---|
| Browser app tests (node) | `node --test tests/*.test.js` (Node 22) |
| Browser smoke test (Playwright, Chromium) | `make e2e`; uploads the trace of a failed run |
| Pipeline tests (make bench) + schema check | pytest (Python 3.13), schema files = Pydantic contract, photo engines = committed output |
| Self-host Docker smoke test | Builds the image, waits for `/health`, checks `/docs`, one persona end to end |

Vercel adds its own preview deployment check. `tests/ci.test.js` keeps the workflow file honest (the jobs exist and
run what this page says).
