# TODOS

## Applicant comparison per unit
- **What:** Side-by-side table of all applicants for one unit, scored only on the locked criteria plus red flags.
- **Why:** Soft market (rents down 25 months) means 4-6 applicants per vacancy; today you open screenings one by one.
- **Pros:** Faster, fairer, consistent decisions. **Cons:** One more phone layout; must never rank on Human Rights Code grounds.
- **Context:** Deferred in /plan-ceo-review 2026-11-29 (D3.6). Needs `screenings[].unitId` from the v2 model (Phase 1, T3/T6).
- **Effort:** M (human) → S (CC). **Priority:** P2. **Depends on:** Phase 1 v2 model.

## Move to ES modules + strict CSP
- **What:** Replace remaining inline `onclick/onchange/oninput` handlers with `data-action` delegation, switch to `type="module"`, then ship a CSP without `'unsafe-inline'`.
- **Why:** Applicant documents are attacker-controlled text rendered via `innerHTML`; a strict CSP is the backstop if one `esc()` is ever missed.
- **Pros:** No globals, XSS defence in depth. **Cons:** Touches every view; risk of dead buttons without browser tests.
- **Context:** Deferred in /plan-eng-review 2026-11-29 (E-D1). Phase 1 uses classic scripts; new v2 views already use delegation, so this finishes the old views (screening stepper, report, agreement).
- **Effort:** L (human) → M (CC). **Priority:** P3. **Depends on:** Phase 1 complete.

## Raise small text on legacy screens
- **What:** Bring old screens' 12–13px text (100 uses) and 15px body to the new 16px body scale.
- **Why:** Readability on phones; new Phase 1 screens already use 16px, so old screens will look inconsistent.
- **Context:** Deferred in /plan-design-review 2026-11-29. Do it with the ES-modules/CSP pass that touches the same views.
- **Effort:** M → S (CC). **Priority:** P3. **Depends on:** Phase 1.

## LTB name search ignores name suffixes (Jr, Sr, II, III)
- **What:** Decide whether the LTB order search should drop suffixes like "Jr" before matching first/last names.
- **Why:** `js/ltb-data.js` once had its own `nameTokens` that dropped them, but `js/extract.js`'s version always overrode it, so LTB search has always kept suffixes. Found by the duplicate-name test in the file split (2026-11-29).
- **Context:** If wanted, add an `ltbNameTokens` in ltb-data.js with a test for "John Smith Jr" vs an order naming "John Smith".
- **Effort:** S. **Priority:** P3.

## Non-Latin names in PDFs
- **What:** Embed a Unicode font subset so tenant names in Punjabi, Tamil, Chinese and other scripts print in the report, lease, notice and summary PDFs.
- **Why:** `pdfClean` keeps Latin-1 only; other scripts are dropped from PDFs today.
- **Effort:** M → S (CC). **Priority:** P2.

## Verify LTB form versions
- **What:** Confirm on tribunalsontario.ca the current N4/N5/N12/N13/L1 versions and the reported Nov 30, 2026 cutover for old forms; update the notice drafts' wording if needed.
- **Priority:** P1 (do before serving notices).

## Enforce the Content Security Policy
- **What:** After a few weeks of the report-only header showing no violations, switch to an enforced CSP (needs the ES-modules item to drop 'unsafe-inline').
- **Priority:** P3. **Depends on:** Move to ES modules + strict CSP.
