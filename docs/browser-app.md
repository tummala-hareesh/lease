# 🖥️ Browser app

The app is `app.html` (markup and styles) plus plain scripts from `js/`, served at `/app`. No framework, no
bundler, no build step.

## 📜 Script order

`app.html` loads classic scripts **in order**; they share one global scope, so a file can use anything declared by
a file above it. `js/main.js` is last and starts the app.

| Group | Files |
|---|---|
| Libraries (CDN) | jsPDF, pdf.js |
| Core | `config.js` (labels, consent purposes) · `pdf-unicode.js` · `state.js` (ui state, stepper, ids, dates) · `store.js` (saved data) · `audit.js` · `consent.js` · `evaluate.js` |
| Screens and documents | `ui-list.js` · `ui-editor.js` · `stages.js` · `ui-stages.js` (step 3, the five screening stages) · `doc-authenticity.js` · `ltb-data.js` · `report.js` · `extract.js` (legacy readers) · `doc-reader.js` |
| Pipeline (`js/pipeline/`) | `constants` · `classify-rules` · `admit` · `classify` · `layout` · `extract` · `normalize` · `resolve` · `per-doc-signals` · `cross-doc-signals` · `assess` · `report` · `ocr-layer` · `ocr` · `barcode` · `run` · `pdfjs-textlayer` |
| Lease, notices, extras | `employment.js` · `rentroll-link.js` · `lease-form.js` · `unit-info.js` · `agreement.js` (Standard Lease 2229E) · `esign.js` · `ui-esign.js` (e-signing, [E-signing](e-signing.md)) · `notice-rules.js` · `notices.js` · `pulse-rules.js` · `pulse.js` · `backup.js` · `selfhost-client.js` · `ui-selfhost.js` |
| Rentals | `deadlines.js` · `rentals.js` · `policy.js` · `retention.js` · `ledger.js` · `ui-rentals.js` |
| Evidence | `risk.js` · `realtor.js` · `evidence.js` · `ui-risk.js` · `ui-evidence.js` · `ui-pipeline.js` |
| Start | `router.js` · `actions.js` (`data-on*` handlers) · `main.js` |

**Adding a file:** add its `<script>` tag in the right place in `app.html`, keep names unique across files
(`tests/split.test.js` checks), and add a test. Pure logic goes in its own file with the Node export guard (below).

## ▶️ Startup (`js/main.js`)

`load()` saved data → `runRetention()` (before anything is shown) → `queueAuditSeal()` → `applyRoute(location.hash)`
→ Rent Roll hand-off → `render()` → LTB catalogue metadata → startup message → `installActions()` and the other
document listeners. Tests set `window.__TEST__` to skip this.

## 🧭 Routes

Every screen has an address, so Back, refresh and bookmarks work (`js/router.js`, tested in `tests/router.test.js`):

| Address | Screen |
|---|---|
| `#/home` | Home: "n things need you today", summary tiles, quick start |
| `#/rentals` · `#/rentals/<unitId>` | Properties and units · one unit (tenancy, ledger, increases, notices, history) |
| `#/applicants` · `#/applicants/<id>` · `…/step/1-4` | Applicants (in progress / decided, five stage marks each) · one screening: 1 Applicant, 2 Documents, 3 Checks, 4 Decision |
| `#/applicants/<id>/report` · `…/lease` | Evidence file · Standard Lease |
| `#/notices` · `#/notices/<form>` | LTB notices (N4, N5, N7, N8, N12, N13) |
| `#/settings` · `#/settings/edit\|saved\|backup` | You as the landlord, Backup, then "Privacy and advanced" (retention, activity log, usage counts, realtor, self-host) |

```
button sets ui.view/id/step… ─▶ render() ─▶ syncRoute(): formatRoute(routeFromUi(ui)) ─▶ history.pushState
Back / Forward / typed URL   ─▶ popstate / hashchange ─▶ parseRoute ─▶ uiFromRoute ─▶ ui ─▶ render()
```

`parseRoute` marks a bad address `unknown` (shown as Home with a notice). A `#rr=` hash is a Rent Roll hand-off.
Old links to `/#/…` land on the landing page, whose `landing/forward.js` sends them on to `/app#/…`.

## 🎛️ Rendering

- One global `ui` object holds what is on screen; `render()` redraws the main area from `ui` and the saved data.
- Screens are built as HTML strings (`…Html()` functions). **Every value from a document or the user goes through
  `esc()`** before it reaches `innerHTML`: documents are attacker-controlled text.
- Buttons and fields carry **`data-onclick` / `data-onchange` / `data-oninput` / `data-ondrop` / `data-ondragover`**
  attributes, never inline `on…=` handlers (#21). One listener per event on `document` (`installActions()` in
  `js/main.js`) finds the element and hands the attribute to `runAction()` in `js/actions.js`. The attribute holds a
  tiny call language, **parsed, never eval'd**:
  ```html
  <button data-onclick="ui.unitForm='end';render()">End tenancy</button>
  <input data-onchange="setAgreement('rentDay',this.value)">
  <a href="#" data-onclick="resetDocField('d1','net');return false">undo</a>
  ```
  Statements are `fn(args)` for a function on `ACTION_CALLS`, `ui.field=value`, `window.print()`,
  `window.scrollTo(x,y)`, `event.preventDefault()` and `return false`. Values are string, number, `null`/`true`/`false`
  literals, `{key:value}` objects, `this.value`, `this.checked`, `this.files`, `this.files[0]` and `event`. Anything
  else is refused, so a missed `esc()` can at worst call a listed app function, never run script.
  **Adding a handler:** write the attribute, and add the function's name to `ACTION_CALLS` (`tests/actions.test.js`
  fails until you do). Anything longer than a couple of statements belongs in a named function.
- `render()` = `renderNav()` + `renderMain()` + `syncRoute()`.
- The files are still classic scripts sharing one global scope, not `type="module"`. Modules would not change the
  CSP (it already forbids inline script) and would mean rewriting every cross-file reference, so they wait until a
  bundler or a real need arrives.
- Styles live in `app.html`'s `<style>` and use the shared tokens in [DESIGN.md](../DESIGN.md)
  (`tests/design-tokens.test.js` keeps the app, guides and landing page in step).

## 🧪 Pure modules and Node

Logic that needs no DOM lives in its own file and exports itself to Node through a guard that does nothing in the
browser, for example:

```js
if (typeof module !== 'undefined' && module.exports) module.exports = { n4Days, n12Compensation };
```

Tests load them with `tests/load-extractors.js` (`loadModule('router')`) or `tests/load-app.js` (several files in
one shared scope, like the browser). Examples: `extract.js`, `notice-rules.js`, `pulse-rules.js`, `deadlines.js`,
`store.js`, `backup.js`, `audit.js`, `retention.js`, everything in `js/pipeline/`.

## 🗺️ Where things are

| Feature | Files |
|---|---|
| Home "needs attention" (rent due, N1 windows, terms ending, backup age) | `deadlines.js`, `ui-list.js` |
| Rentals, tenancies, rent ledger, increases | `rentals.js`, `ledger.js`, `ui-rentals.js` |
| Screening steps, policy, consent | `state.js`, `ui-editor.js`, `policy.js`, `consent.js` |
| Reading documents (upload, OCR, review fields) | `doc-reader.js`, `ui-pipeline.js`, `js/pipeline/*` |
| Employment check (employer name only) | `employment.js` → `api/employer-search.js` |
| LTB public records | `ltb-data.js` (Ontario Open Data catalogue, cached in IndexedDB) |
| Evidence file, realtor summary, points to clarify | `evidence.js`, `ui-evidence.js`, `realtor.js`, `report.js` |
| Standard Lease (2229E) PDF | `lease-form.js` fills the official form in `templates/` with pdf.js; additional terms, and text too long for its box, go on a second PDF (the attachment). `agreement.js` is the editor, `unit-info.js` the answers kept per unit (`unit.leaseInfo`). One lease can cover several offered applicants (`agreement.coTenants`) |
| LTB notices and Bill 60 dates | `notices.js`, `notice-rules.js` |
| Backup, retention, audit log | `backup.js`, `retention.js`, `audit.js` |
| Self-host connection (opt-in) | `selfhost-client.js`, `ui-selfhost.js` |
| Anonymous usage counts (opt-out) | `pulse.js`, `pulse-rules.js` → `api/pulse.js` |

## ✅ Step 3 · Checks: five stages

The checks a small landlord needs, one card each, one open at a time (`js/stages.js` is pure, `js/ui-stages.js`
draws it):

| Stage | Facts shown (read from the documents) | Online check |
|---|---|---|
| Identity | Licence authenticity, name, expiry | Opens ServiceOntario's licence page |
| Credit report | Name, bureau, date pulled, score | None exists; the PDF is checked on the device |
| Employment | Employer, online search, bank deposits | Copy the search text, or open web, maps or LinkedIn search |
| Payslips | Name, pay period, monthly pay | None needed |
| Emergency contacts | Name, relationship, phone (format checked on the device) | Call or text links |

Each stage has a **Verified | Issue Found** switch on its header (Issue Found needs a reason); **Apply to all** sets the same mark on
every stage that can be marked and names the ones that cannot yet (credit without consent). The mark is stored as the check's
result (`s.checks[dim]` with `mark`, `reason`, `date`) and overrides LEASE's own signals for that stage. Results
recorded before stages existed (clear / concern) count as Verified / Issue Found. Until it is marked, a stage reads **Not Yet Started** (nothing on file) or **Pending** (something
to review); both are worked out by `stageStatus()`, never stored. A result LEASE worked out itself (`auto: true` on the check) also
reads Pending, but an automatic concern is still counted under "to review". Marks are still stored as `pass` / `fail`. References, LTB, courts, bankruptcy and police
are under one collapsed **More checks**. The stepper is the only way between steps; the footer only offers
"Next". Tests: `tests/stages.test.js`, `tests/ux-stages.test.js`.

## 🎨 Page layouts (redesign, 2026-12-18)

The approved design canvas ("LEASE app redesign: every page") set one layout per page; the classes live in `app.html`:

| Page | Layout | Code |
|---|---|---|
| Home | Kicker date, headline counting today's items, a ruled to-do list (`.todos`), three tiles, quick start | `homePageHtml` |
| Applicants | In progress / Decided (`.seg`), a table with five stage squares (`.sq`) and the next step | `applicantsPageHtml`, `nextStepOf` |
| Rentals · unit | Cards with a status top edge (`.rcard`); unit page with a late-rent banner, unit details folded at the end | `rentalsPageHtml`, `unitPageHtml` |
| Step 1 | Applicant and rental (pick one of your rentals), what every applicant is asked for, consent (one line once recorded) | `rentalPickerHtml`, `consentSummaryHtml` |
| Step 2 | One drop zone (files are sorted by type), a slot per document, values read folded below | `docsPanelHtml` |
| Step 4 | Five stage tiles, then Offer / Don't offer / Wait with your reason; the lease follows an offer | `evidenceStatusHtml` |
| Lease | One summary line per 2229E section with Edit (`.lsec`); signing in a side panel | `leaseLayout`, `leaseSummaries` |
| Notices | "What's happening?" in a two-column grid, drafts listed below | `noticeWizardHtml`, `noticeDraftsHtml` |

The decision is stored as `s.decision.choice` (`offer` · `decline` · `wait`) with `text` and `date`; the report
shows it as the landlord's own ("Not offered: …"). Tests: `tests/ux-redesign.test.js`.
