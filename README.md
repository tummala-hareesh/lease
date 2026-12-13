# LEASE: Ontario landlord toolkit

Free, private, browser-only toolkit for Ontario landlords with a few units. Static app plus two small optional
serverless functions. No account, no database: everything is saved in the visitor's browser, with an encrypted
backup file for moving between devices.

## What it does
- **Home**: what needs attention, with Ontario dates: unpaid rent, N1 rent-increase windows (12 months, 90 days'
  notice, guideline cap or exempt), fixed terms ending (continue month to month), tenancies starting, applicants
  to review, backup age.
- **Rentals**: properties and units; each unit page holds the current tenancy, a rent ledger (paid / partial /
  NSF fees kept apart from rent), recorded rent increases, notices drafted, and history.
- **Applicants**: screening workflow (locked criteria, consents, documents read on the device, checks, PDF
  report). LEASE never decides: it shows an evidence status ("5 of 6 complete · 2 signals to review") and the
  landlord records their own decision and reason. Credit score is shown next to the stated minimum, not as a
  pass/fail; income is recorded only alongside credit, references and rental history, with no rent-to-income ratio
  (ADR-005, `tests/compliance.test.js`). Also a document risk check (evidence-linked signals, low/medium/high,
  never a "fraud" score), a one-page summary for a realtor's landlord client, and the Ontario Standard Lease (2229E).
- **Notices**: LTB notice drafts (N4, N5, N7, N8, N12, N13) with Bill 60 rules (N4 7 days; N12 compensation);
  an N4 can be filled straight from the ledger.
- **Guides**: `/guides/n4-7-day-rule`, `/guides/spot-fake-documents` (static, dated, sourced).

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

Screening criteria and the documents asked of applicants live on each unit as a versioned policy (ADR-005 5d):
a screening started from a unit takes the current version and keeps it; a change makes the next version, for new
applicants only. Screenings not linked to a unit keep their own criteria. Policy changes are logged in
`auditLog` (no personal data).

Retention (ADR-005 5h) runs on load and from Settings > Your data > Run retention now: for an applicant who was not
selected, 90 days after the landlord's recorded decision date the screening is removed and a minimal record
(decision date, document types, signal ids, policy version, whether a reason was recorded) is kept in
`retainedRecords` for 1 year, then removed. Each removal writes a receipt with counts to `auditLog`. Screenings
linked to a tenancy and screenings with no decision are never removed automatically. Retention does not run when
saved data could not be read. Removed data also leaves the `tenantScreening:v1` copy and later backups.

## Tests
The document readers (ID, payslip, bank statement), the LTB notice date and compensation rules (Bill 60) and the usage counter are tested in Node 18+ with no install:
`node --test tests/*.test.js`. The pure modules (`js/extract.js`, `js/notice-rules.js`, `js/pulse-rules.js`)
export themselves to Node through a guard that does nothing in the browser, and run against synthetic fixtures in `tests/fixtures/` (no real applicant data). Tests marked todo are known gaps.

## Yearly upkeep
- Each summer, add the next year's rent-increase guideline to `RENT_GUIDELINES` in `js/deadlines.js`.
- Re-check the guides' "Last checked" dates and the LTB form versions when rules change.
- `vercel.json` sends a report-only Content Security Policy; watch the browser console before enforcing it.

## Notes
- Vercel's Hobby plan is for non-commercial use.
- Rent Roll link removed in this copy. "Download result file" still works.
