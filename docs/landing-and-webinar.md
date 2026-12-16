# 🏠 Landing page and webinar

## 🧭 Entry and routing

| Address | Serves |
|---|---|
| `/` | Landing page: `index.html` + `/landing/_style.css` + `/landing/forward.js` |
| `/app` | The app (`app.html`, through `cleanUrls`) |
| `/guides/<name>` | Guides |
| `/landing`, `/landing/` | Permanent redirect to `/` |

**Old links keep working.** Before the landing page existed, the app lived at `/` with hash routes. The landing
page's only script, `landing/forward.js`, sends them on:

```js
// /#/applicants/abc  ─▶ /app#/applicants/abc        /#rr=…  (Rent Roll hand-off) ─▶ /app#rr=…
if (/^#\//.test(h) || /[#&]rr=/.test(h)) location.replace('/app' + (location.search || '') + h);
```

The app's footer links back with "About LEASE" → `/`. Tests: `tests/entry.test.js`, `tests/e2e/landing.spec.js`.

## 🧱 The page

Sections in order: hero ("Collect the documents. **LEASE** handles the rest.") · §1 Screen / Sign / Manage ·
§2 Screening · §3 Signing (e-signing marked **planned**, issue #31) · §4 Always current (guides) · §5 Privacy ·
the closing pair (webinar beside "Free for every Ontario landlord.") · footer.

**Rules the tests hold it to** (`tests/landing.test.js`):

- 🛡️ **CSP-ready:** no inline `style` or `<script>`; the one script is `/landing/forward.js`. Absolute paths
  (`/landing/_style.css`) so the CSS loads from `/` and from any redirect.
- 🔗 **Real links:** every `/app#/…` link is a route the app's router knows. **No link repeats inside `<main>`**
  (the header button is navigation, outside `<main>`).
- ✍️ **Honest copy:** an avoided-words list ("fraud score", "risk score", approve, reject, "recommended action",
  "verified income", "fake", "guarantee", "criteria", "rent-to-income");
  e-signing stays marked planned until #31 ships; "Information, not legal advice" in the footer.
- 📱 **Phones:** no sideways scroll at 390 px, buttons at least 44 px tall (browser test).
- 🎨 **Design system:** tokens shared with the app and guides ([DESIGN.md](../DESIGN.md), `tests/design-tokens.test.js`).

The closing pair uses CSS subgrid: both panes share the rows (eyebrow, title, text, button, fine print), so the two
buttons sit on one line and are centred in their panes on desktop; under 900 px the panes stack.

## 🎓 Free webinar sign-up (Tally → Calendly)

```
landing "I'd like to learn more about LEASE →"
   └─▶ https://tally.so/r/Kpol6V   (new tab, rel="noopener")   Tally counts and keeps sign-ups
          └─ on submit, redirect ─▶ https://calendly.com/hareesht/lease-webinar-free   (30-minute slot)
```

**LEASE stores nothing:** a plain link, no form, no script, no API call (a test fails if a `<form>` appears).

The Tally form asks: first name, email, role (landlord 1–2 units / 3+ units / leasing agent or property manager /
something else), optional topics, and two **unticked** consent boxes for Canada's anti-spam law (CASL): webinar
emails (required) and occasional LEASE news (optional, separate).

### 🛠️ `scripts/tally_webinar_form.py`

Builds the form through the Tally API (standard library only; tests in `scripts/test_tally_webinar_form.py`).
The API key is read from `TALLY_API_KEY`, else `~/.config/tally/api_key`.

```bash
# new draft form (check it in Tally's editor, then Publish)
TALLY_API_KEY=$(pass show api/tally) python3 scripts/tally_webinar_form.py [--calendly <url>] [--dry-run]
# change only the redirect of an existing form (edits made in Tally's editor are kept)
TALLY_API_KEY=$(pass show api/tally) python3 scripts/tally_webinar_form.py --update <form id> --calendly <url>
```

To switch forms, change the one `tally.so/r/<id>` link in `index.html`; the test checks its shape.
