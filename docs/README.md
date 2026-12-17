# 📚 LEASE developer documentation

Everything a developer needs to work on LEASE. Start with **Getting started**, then read the page for the part you
are changing. The top-level [README](../README.md) is the short version for visitors.

| Page | What it covers |
|---|---|
| 🚀 [Getting started](getting-started.md) | Tools, first run, `make` targets, branches, commits, pull requests |
| 🏗️ [Architecture](architecture.md) | The pieces (landing page, app, guides, serverless functions, self-host), how they fit, the decisions behind them |
| 🖥️ [Browser app](browser-app.md) | `app.html` and `js/`: script order, router, rendering, screens, adding a screen |
| 🔬 [Document pipeline](pipeline.md) | Stages 0–8, extraction, OCR and barcodes, signals and scoring, JS ↔ Python parity |
| ✍️ [E-signing](e-signing.md) | Signing the Standard Lease on one device: flow, what is kept where, Ontario notes, what is not built |
| 🔐 [Data and privacy](data-and-privacy.md) | Saved data, migration and rollback, backup, consent, audit log, retention, evidence file |
| ⚖️ [Ontario rules in code](compliance.md) | What LEASE must never do, and the test that guards each rule |
| 🧪 [Testing](testing.md) | Test suites, fixtures, goldens, browser tests, CI jobs |
| 🚦 [Deployment](deployment.md) | Vercel, security headers and CSP, serverless functions and their settings, self-host Docker, yearly upkeep |
| 🏠 [Landing page and webinar](landing-and-webinar.md) | The entry page, old-link forwarding, the Tally → Calendly webinar sign-up |
| 🎨 [Design system](../DESIGN.md) | Fonts, colours, spacing, components (shared by the landing page, app and guides) |
| 🐍 [Self-host README](../selfhost/README.md) | Running the optional Python pipeline and API |

**Not in the repo:** research notes and the full decision records live only on the maintainer's machine
(`docs/research/` and `docs/architecture/` are listed in `.gitignore`). The decisions that shape the code are
summarised in [Architecture](architecture.md#-decisions), [Document pipeline](pipeline.md) and
[Ontario rules in code](compliance.md). Code comments cite them as ADR-001 … ADR-007, and cite the steps of the v2 rebuild as B0 … B15 (done
2026-12-16; B15 = shipping `arch/v2` to `main`, #39).

> ⚠️ LEASE gives information, not legal advice. Anything that touches Ontario rules goes through
> [Ontario rules in code](compliance.md) first.
