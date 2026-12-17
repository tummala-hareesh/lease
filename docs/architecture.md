# 🏗️ Architecture

LEASE is a **static website** with an optional Python backend that people can run themselves. There is no LEASE
server holding anyone's documents, no account and no database: the landlord's data lives in their own browser.

## 🧩 The pieces

```
                         ┌────────────────────── Vercel (static, project lease-ontario) ──────────────────────┐
  visitor ──▶ /          │ index.html  🏠 landing page  (landing/_style.css, landing/forward.js)               │
          ──▶ /app       │ app.html    🖥️ the app       (js/*.js, js/pipeline/*.js, models/ocr/*)              │
          ──▶ /guides/…  │ guides/     📖 static guides (guides/_style.css)                                    │
                         │ api/        ⚡ two optional serverless functions                                    │
                         │               employer-search.js (employer name only)   pulse.js (monthly counts)  │
                         └─────────────────────────────────────────────────────────────────────────────────────┘
  app ──(opt-in)──▶ 🐍 self-host on the landlord's own machine: selfhost/ (FastAPI + the same pipeline in Python)
  app ──▶ third parties, never with applicant data: cdnjs (jsPDF, pdf.js) · jsDelivr (OCR libraries) ·
          Google Fonts · Ontario Open Data (public LTB catalogue) · Wikidata / OpenStreetMap (employer lookup)
```

| Piece | Where | Notes |
|---|---|---|
| Landing page | `index.html`, `landing/` | Entry at `/`. No inline style or script (works under a strict CSP). See [Landing page and webinar](landing-and-webinar.md). |
| App | `app.html`, `js/` | Classic scripts in a fixed order, hash routes (`/app#/applicants/…`). See [Browser app](browser-app.md). |
| Document pipeline | `js/pipeline/` (browser), `selfhost/lease_pipeline/` (Python) | Same stages, same output for the same input. See [Document pipeline](pipeline.md). |
| Guides | `guides/*.html` | Static, dated, sourced pages (`/guides/n4-7-day-rule`, `/guides/spot-fake-documents`). |
| Serverless functions | `api/` | Both optional and off unless configured. See [Deployment](deployment.md#-serverless-functions). |
| Self-host | `selfhost/` | FastAPI app + pipeline in Docker, published on `127.0.0.1` only. See [selfhost/README.md](../selfhost/README.md). |
| Data contract | `schema/*.json` | Generated from the Pydantic models (`make schema`). Both pipelines produce documents that match it. |
| Fixtures | `fixtures/` | Synthetic personas and tamper/tricky variants shared by Node and Python tests. |

## 🔄 How a screening flows

```
landlord adds a unit ──▶ screening policy for the unit (required documents; versioned, fixed before applicant 1)
        │
applicant ──▶ consent form per purpose ──▶ landlord records consent ──▶ documents can be read
        │
documents (PDF / photo) ──▶ pipeline in the browser (or the self-host) ──▶ evidence file
        │                     stages 0–8: admit → classify → extract → normalize → resolve
        │                                → per-doc signals → cross-doc signals → assess → report
        ▼
evidence: "5 of 6 complete · 2 signals to review" ──▶ landlord records THEIR decision and reason
        │                                                   (LEASE never decides)
        ├──▶ Standard Lease (2229E) PDF ──▶ tenancy: rent ledger, increases, LTB notices (N4, N5, …)
        └──▶ not selected: personal data removed after 90 days, minimal record kept 1 year
```

Every step writes an event to the **audit log** (hash-chained, no personal data). See [Data and privacy](data-and-privacy.md).

## 🧭 Decisions

The full decision records are kept outside the repo; code comments cite them by number. The short version:

| ADR | Decision | Where it shows |
|---|---|---|
| **001** Where the pipeline runs | **In the browser by default** (documents never leave the device); an **optional self-host** in Python for people who want it. Guardrails: one data contract (Pydantic → JSON Schema), one ruleset id (`ON-2026.12`), shared golden fixtures, browser parity is the bar, self-host never phones home. | `js/pipeline/`, `selfhost/`, `schema/`, `tests/parity/` |
| **002** Pipeline stages and data model | Nine pure, versioned JSON-in/JSON-out stages; `Document`, `Field`, `Comparison`, `Signal`, `Assessment`. Passed and abstained results are kept, not only fired ones. | [Document pipeline](pipeline.md) |
| **003** Extraction per document type | Cheapest reliable source first: PDF text layer → machine-readable codes (passport MRZ, licence PDF417) → OCR → the landlord confirms low-confidence fields. **No LLM.** | `js/pipeline/extract.js`, `selfhost/lease_pipeline/extractors/` |
| **004** Signals catalogue v1 | Named rules (`D-…` per document, `X-…` across documents) with points and precision; bands low / medium / high; new rules start in observe mode (0 points). | [Signals and scoring](pipeline.md#-signals-and-scoring) |
| **005** Ontario rules enforced in code | No outcome, no rent-to-income, consent first, SIN never stored, 90-day / 1-year retention, no fees, same policy for every applicant, dated rule packs. Each has a test. | [Ontario rules in code](compliance.md) |
| **006** Evidence file and audit log | Hash-chained audit log, **tamper-evident, not tamper-proof**; evidence file with a fixed disclaimer; a neutral "points to clarify" copy for the applicant. | [Data and privacy](data-and-privacy.md) |
| **007** Test strategy | Shared synthetic fixtures, tamper and tricky variants, JS ↔ Python parity, compliance tests, browser smoke test, CI on every push. | [Testing](testing.md) |

## 🧱 Constraints worth knowing

- **Static only.** Anything new must work as plain files on Vercel's free (Hobby, non-commercial) plan.
- **Privacy by default.** No applicant data leaves the browser unless the landlord points the app at their own
  self-host. The two serverless functions never receive applicant data.
- **Classic scripts share one global scope.** `tests/split.test.js` fails if two files declare the same name, or a
  `data-on*` handler calls a function no file defines.
- **No inline script, enforced CSP.** Handlers are `data-onclick` / `data-onchange` / … attributes run by
  `js/actions.js` (#21), so `vercel.json` enforces a policy whose `script-src` has no `'unsafe-inline'` or
  `'unsafe-eval'` (#22). See [Browser app](browser-app.md) and [Deployment](deployment.md).
- **Phones matter.** Landlords use LEASE on a phone after a stressful call: 44 px touch targets, 16 px body text,
  OCR models lazy-loaded.
