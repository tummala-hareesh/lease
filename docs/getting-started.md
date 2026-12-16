# 🚀 Getting started

## 🧰 Tools

| Tool | For | Needed by |
|---|---|---|
| Node 18+ (CI uses 22) | Browser app tests | `node --test`, `make test`, `make e2e` |
| [uv](https://docs.astral.sh/uv/) + Python 3.11+ (CI uses 3.13) | Self-host pipeline, fixtures, goldens | `make bench` and every Python target |
| Docker with Compose v2 | Self-host API in a container | `make selfhost` |
| Python 3 (standard library) | Webinar form script | `scripts/` |
| Vercel CLI (optional) | Deploying by hand | `npx vercel --prod` |

There is **no build step and no bundler**. The site is static files.

## ▶️ First run

```bash
git clone https://github.com/tummala-hareesh/lease && cd lease
node --test tests/*.test.js          # browser app tests, no install needed
make bench                           # Python pipeline tests (uv creates selfhost/.venv)
make e2e                             # Playwright browser tests (installs Chromium once)
```

To click around, serve the folder with the test server, which maps clean URLs like Vercel does (`/app` → `app.html`):

```bash
node tests/e2e/server.js 4173        # then open http://localhost:4173/ (landing) or /app (the app)
```

Opening `app.html` straight from disk mostly works, but WebCrypto is missing there: encrypted backups and the audit
log's hashing wait until the app is opened from a web address.

## 🛠️ Make targets

| Command | What it does |
|---|---|
| `make test` | Node tests + `scripts/` unittest + `make bench` |
| `make bench` | `uv sync` and run `pytest` in `selfhost/` |
| `make bench-report` | Metrics over the fixtures (classifier accuracy, field accuracy, JS = Python) |
| `make e2e` | Playwright tests in Chromium (landing page, app smoke, OCR, barcode, text layer) |
| `make schema` | Regenerate `schema/*.json` from the Pydantic contract |
| `make fixtures` / `make fixtures-check` | Regenerate the synthetic `fixtures/` tree / fail if it differs |
| `make goldens` / `make goldens-check` | Regenerate the golden evidence files in `tests/parity/` / fail if they differ |
| `make ocr-fixtures` / `make barcode-fixtures` | Re-run the photo engines over the fixture photos (only when photos, models or engines change) |
| `make selfhost` / `make selfhost-down` | Start / stop the self-host API in Docker (http://localhost:8000/docs) |
| `make selfhost-smoke` | POST one persona to the running self-host and compare with its golden |

VS Code users get the main ones as **Run Task** buttons ("LEASE: bench", "LEASE: start self-host", …).

## 🗂️ Repository map

```
index.html            🏠 landing page (/)            landing/   its CSS + forward.js
app.html              🖥️ the app (/app)              js/        the app's scripts (+ js/pipeline/)
guides/               📖 static guides (/guides/…)   api/       Vercel serverless functions
selfhost/             🐍 optional Python pipeline + FastAPI    schema/    JSON Schema (generated)
fixtures/             🧾 synthetic personas + variants          models/    OCR models served to the browser
tests/                🧪 node tests, parity goldens, e2e        scripts/   maintenance scripts (Tally form)
spikes/               🔬 measured experiments (OCR, PDF417)     docs/      this documentation
vercel.json           🚦 headers, CSP, redirects                DESIGN.md  🎨 design system
```

## 🌿 Branches and pull requests

- `main` is production: every push deploys to https://lease-ontario.vercel.app.
- Work on a short branch (`feat/…`, `fix/…`, `docs/…`, `chore/…`) and open a pull request into `main`.
  Long pieces of work may use an integration branch (the v2 rebuild used `arch/v2`).
- CI must be green before merging (see [Testing](testing.md#-ci)). Every pull request also gets a Vercel preview
  (sign-in required).
- Larger work is tracked as GitHub issues; the `megastar:*` labels come from the maintainer's project pipeline.

## ✍️ Conventions

- **Tests first.** Add or change a test, watch it fail, then change the code. The app stays usable after every step.
- **Python first** for new tooling; browser code stays plain JavaScript (classic scripts, no framework).
- **Commits:** short imperative subject with a type prefix (`feat(landing): …`, `fix: …`, `docs: …`, `chore: …`).
  The repo's commit hook sets the author identity.
- **No real applicant documents** anywhere in the repo. Fixtures are synthetic (`make fixtures`).
  `.private-corpus/` is ignored for local-only testing.
- **Copy:** plain words for landlords; information, not legal advice. Check [Ontario rules in code](compliance.md)
  before writing anything that sounds like a decision about an applicant.
