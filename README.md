# Tenant Screening v4 (Ontario)

Static single-page app plus one small serverless function.

## Code layout
`index.html` holds the markup and styles and loads plain scripts from `js/` in order (no bundler, no build step).
Classic scripts share one global scope, so `tests/split.test.js` fails if a name is declared in two files or an
inline `onclick`/`onchange`/`oninput` calls a function no file defines. `js/main.js` starts the app and loads last.

Every screen has an address (`#/home`, `#/rentals`, `#/applicants/<id>/step/2`, `#/applicants/<id>/report`,
`#/applicants/<id>/lease`, `#/notices/n4`, `#/settings/backup`), so Back, refresh and bookmarks work.
`js/router.js` maps addresses to screen state; buttons still set `ui` and call `render()`, which updates the address. No database. Applicant data stays in the visitor's browser.

## Deploy (Vercel Hobby, free)
1. Push this folder (index.html, js/, vercel.json, api/, README.md) to a GitHub repo.
2. Vercel > Add New > Project > import it. Framework: Other. No build command. Deploy.
   CLI alternative: `npx vercel --prod` inside this folder.

## Optional: employer web search (preliminary employment check)
The preliminary employment check searches the public web for the EMPLOYER NAME only (never the applicant).
Without a search service the app falls back to free open data (Wikidata, OpenStreetMap), which rarely finds small
employers, so the app then sends the user to the email step. To turn on real web search, add ONE of these in
Vercel > Project > Settings > Environment Variables, then redeploy:
- `BRAVE_API_KEY` (Brave Search API), or
- `GOOGLE_CSE_KEY` and `GOOGLE_CSE_CX` (Google Programmable Search)
The function limits each IP to 20 searches an hour and only answers requests from your own site. Search APIs have
their own quotas and prices: check your plan.

## Optional: anonymous usage counts (`/api/pulse`)
Tells the maintainer whether finished reports replace paid screening checks. The app sends only
`{"event": "report_downloaded" | "lease_downloaded" | "notice_downloaded"}`, plus the answer to one optional question
after the first report download of each screening. The function stores monthly counters only: no IP, cookie, id, timestamp
or applicant data. Users can switch it off under Owner profile > Backup > Privacy. To turn it on, add an Upstash Redis
database (Vercel > Storage > Marketplace > Upstash, which sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`) and a long
random `PULSE_READ_KEY`. Read the counts with `curl "https://<your-site>/api/pulse?key=<PULSE_READ_KEY>"`.
Without these variables the function does nothing.

## Third-party loads (no applicant data in any of them)
cdnjs (jsPDF, pdf.js), jsDelivr (tesseract.js OCR, loaded only when a photo or scan is added), Google Fonts,
Ontario Open Data (public LTB catalogue).

## Saved data and rollback
Data lives in this browser's localStorage under `lease:v2`. On first load after the v2 upgrade, the old
`tenantScreening:v1` data is migrated (rental addresses become properties and units, generated leases become
tenancies) and the old key is kept. Every save also writes the old-format fields back to `tenantScreening:v1`, so
redeploying an older version still shows current screenings and owner profiles. Unreadable saved data is never
overwritten: the app goes read-only and offers an export of the data as stored (Owner profile > Backup).

## Tests
The document readers (ID, payslip, bank statement), the LTB notice date and compensation rules (Bill 60) and the usage counter are tested in Node 18+ with no install:
`node --test tests/*.test.js`. The pure modules (`js/extract.js`, `js/notice-rules.js`, `js/pulse-rules.js`)
export themselves to Node through a guard that does nothing in the browser, and run against synthetic fixtures in `tests/fixtures/` (no real applicant data). Tests marked todo are known gaps.

## Notes
- Vercel's Hobby plan is for non-commercial use.
- Rent Roll link removed in this copy. "Download result file" still works.
