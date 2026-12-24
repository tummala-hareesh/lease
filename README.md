# 🏠 LEASE: Ontario landlord toolkit

**Collect the documents. LEASE handles the rest.** A free, private, browser-only toolkit for Ontario landlords with
a few units: screen applicants from their documents, prepare the Standard Lease, track rent and send the right LTB
notice. It keeps up with Ontario rules.

🌐 **Live:** https://lease-ontario.vercel.app · 🎓 **Free 30-minute webinar:** [sign up](https://tally.so/r/Kpol6V)

## ✨ What it does

- 🧾 **Screening, in 4 steps:** drop the applicant's files in once; LEASE reads them on your device (PDFs and photos,
  with OCR). You check five things (ID, credit report, employment, payslips, emergency contacts) and mark each Verified or
  Issue Found, then record your own decision: offer, don't offer, or wait. LEASE never decides for you.
- 📝 **Standard Lease (2229E):** the official Ontario form, filled in from the unit and one or more screened applicants, then signed by everyone on one device (draw or type).
  The signed PDF stays with the tenancy.
- 🏘️ **Rentals:** units, tenancies, rent ledger, rent increases with Ontario dates.
- 📮 **LTB notices:** N4, N5, N7, N8, N12, N13 with Bill 60 rules; an N4 straight from the ledger.
- 📖 **Guides:** [the N4 7-day rule](https://lease-ontario.vercel.app/guides/n4-7-day-rule),
  [spotting fake documents](https://lease-ontario.vercel.app/guides/spot-fake-documents).

## 🔐 Private by design

No account, no database, no LEASE server holding documents. Your data stays in your browser, with an encrypted
backup file for moving between devices. Consent first, no SIN stored, applicants not selected are removed after 90
days. Details: [Data and privacy](docs/data-and-privacy.md) · [Ontario rules in code](docs/compliance.md).

## 🚀 Quick start (developers)

```bash
node --test tests/*.test.js     # browser app tests, no install
make test                       # + Python pipeline tests (needs uv)
make e2e                        # browser tests in Chromium
node tests/e2e/server.js 4173   # run it: http://localhost:4173/ and /app
```

No build step: static files on Vercel, plus an optional self-hosted Python pipeline (`selfhost/`).

## 📚 Documentation

| | |
|---|---|
| 🚀 [Getting started](docs/getting-started.md) | Tools, make targets, branches, conventions |
| 🏗️ [Architecture](docs/architecture.md) | The pieces and the decisions behind them |
| 🖥️ [Browser app](docs/browser-app.md) | Scripts, routes, rendering |
| 🔬 [Document pipeline](docs/pipeline.md) | Stages, OCR, signals and scoring, JS ↔ Python parity |
| 🧪 [Testing](docs/testing.md) · 🚦 [Deployment](docs/deployment.md) | Suites, fixtures, CI · Vercel, functions, self-host |
| 🏠 [Landing page and webinar](docs/landing-and-webinar.md) · 🎨 [Design](DESIGN.md) | Entry page, sign-up · design system |

## ⚖️ Notes

Information, not legal advice. Check current forms at the Landlord and Tenant Board. Hosted on Vercel's Hobby plan
(non-commercial).
