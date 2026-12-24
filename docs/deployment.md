# 🚦 Deployment

## ▲ Vercel (production)

| | |
|---|---|
| Live site | https://lease-ontario.vercel.app |
| Vercel project | `lease-ontario` (formerly `tenant-screening`) |
| Production branch | `main`: every push deploys |
| Previews | Every pull request and branch (sign-in required) |
| Plan | Hobby (free; non-commercial use) |
| Build | None. Framework preset "Other", no build command, output = the repo root |

**Set up from scratch:** Vercel > Add New > Project > import the GitHub repo > Framework: Other > Deploy. Or run
`npx vercel --prod` in the repo. `.vercelignore` keeps `tests/` out of the upload.

**Rollback:** promote an earlier deployment in the Vercel dashboard. Saved data stays readable because every save
also writes the old v1 format (see [Data and privacy](data-and-privacy.md#-saved-data-jsstorejs)).

## ⚙️ `vercel.json`

- **`cleanUrls: true`:** `/app` serves `app.html`, `/guides/n4-7-day-rule` serves the `.html` file.
- **Redirects:** `/landing` and `/landing/` → `/` (permanent).
- **Security headers on every path:** `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- **Content Security Policy, enforced (#22).**
  - `script-src 'self' 'wasm-unsafe-eval'` plus cdnjs (pdf.js, jsPDF) and jsDelivr (OCR, barcode). No
    `'unsafe-inline'`, no `'unsafe-eval'`: handlers are `data-on*` attributes (#21), and pdf.js is called with
    `isEvalSupported:false`. `'wasm-unsafe-eval'` lets onnxruntime-web, Tesseract and zxing-wasm compile WebAssembly.
  - `connect-src` allows cdnjs (pdf.js fetches its worker), jsDelivr, Ontario Open Data, Wikidata, OpenStreetMap
    and `localhost` (self-host). A self-host at another https address needs its origin added here.
  - `style-src` keeps `'unsafe-inline'`: the views use `style="…"` attributes. Styles cannot run script.
  - `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'`.
  - `tests/e2e/server.js` sends these same headers, so every browser test runs under the real policy and fails on
    any violation. **Changing the policy:** edit `vercel.json`, then run `make e2e`.

## ⚡ Serverless functions

Both are optional: without their settings they do nothing, and the app works without them.

### 🔎 `api/employer-search.js`

The preliminary employment check searches the public web for the **employer name only**, never the applicant.
Add **one** of these in Vercel > Project > Settings > Environment Variables, then redeploy:

| Variable | Service |
|---|---|
| `BRAVE_API_KEY` | Brave Search API |
| `GOOGLE_CSE_KEY` + `GOOGLE_CSE_CX` | Google Programmable Search |

Without a key it answers `501` and the app falls back to free open data (Wikidata, OpenStreetMap), then to the email
step. It accepts only `POST` from the site's own origin and allows 20 searches per IP per hour (per instance,
best effort). Search APIs have their own quotas and prices.

### 📊 `api/pulse.js` (anonymous usage counts)

Tells the maintainer whether finished reports replace paid screening checks. The app sends only
`{"event": "report_downloaded" | "lease_downloaded" | "notice_downloaded"}`, plus the answer to one optional question
after the first report download of each screening. The function keeps **monthly counters only**: no IP, cookie, id,
timestamp or applicant data. Landlords can switch it off under Settings > Backup > Privacy.

| Variable | Where from |
|---|---|
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Vercel > Storage > Marketplace > Upstash Redis (set automatically) |
| `PULSE_READ_KEY` | A long random string you choose |

Read the counts: `curl "https://lease-ontario.vercel.app/api/pulse?key=<PULSE_READ_KEY>"`.

## 🐍 Self-host (optional)

For landlords and property managers who want the pipeline on their own machine. Docker publishes it on
`127.0.0.1` only, and it never phones home.

```bash
make selfhost          # build + start, waits for /health, then http://localhost:8000/docs
make selfhost-smoke    # one persona end to end against the running server
make selfhost-down
make fraud-check       # the same server, with OCRia-nano reading the photos
```

| Variable | Default | Meaning |
|---|---|---|
| `LEASE_SELFHOST_TOKEN` | unset (open) | Require `Authorization: Bearer <token>`; set it before exposing the server beyond `127.0.0.1` |
| `LEASE_ALLOWED_ORIGINS` | `https://lease-ontario.vercel.app`, the old `https://tenant-screening-rose.vercel.app` during the switch, and `localhost` / `127.0.0.1` on any port | Browser origins allowed by CORS; replaces the default; no wildcards |

**Local fraud check ON | OFF** (Documents step and Settings) sends documents to this server. OCRia-nano only reads text;
the fraud signals are LEASE's own rules, and passport MRZ lines are still read by RapidOCR. On the synthetic photos the
pair reads 334 of 388 fields exactly, RapidOCR alone 340. The OCRia weights are pulled at build time under LlamaIndex's
licence (free under US$2M revenue and funding, not for a competing document-parsing service): do not publish that image.
`make selfhost-smoke` compares with RapidOCR's output, engine name and box positions included, so it reports a photo
mismatch against this image; run it on `make selfhost`.

In the app: Settings, self-host connection (URL and token; off by default, `js/ui-selfhost.js`). Full details: [selfhost/README.md](../selfhost/README.md).

## 📦 Third-party loads

No applicant data in any of them: cdnjs (jsPDF, pdf.js), jsDelivr (onnxruntime-web, tesseract.js, zxing-wasm;
loaded only when a photo is added), Google Fonts, Ontario Open Data (the public LTB catalogue). OCR models are served
by the site itself (`models/ocr/`).

## 🗓️ Yearly upkeep

- 📈 Each summer, add next year's rent-increase guideline to `RENT_GUIDELINES` in `js/deadlines.js`.
- 💵 Add each new year's CPP / EI rates and maximums in both pipelines (`js/pipeline/per-doc-signals.js`, `cross-doc-signals.js` · `selfhost/lease_pipeline/rules/payslip.py`, `ytd.py`).
- 📖 Re-check the guides' "Last checked" dates and the LTB form versions when rules change.
- 🛡️ Adding a new CDN, API or self-host address? Add it to the CSP in `vercel.json` and run `make e2e`.
