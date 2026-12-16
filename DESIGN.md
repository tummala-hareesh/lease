# Design System — LEASE

## Product Context
- **What this is:** Free, private, browser-only Ontario landlord toolkit — screen applicants, generate the Standard Lease (Form 2229E), file LTB notices (N4/N5/N7/N8/N12/N13).
- **Who it's for:** Ontario small landlords (1–5 units). Solo. Often checking their phone after a stressful call from a tenant.
- **Space/industry:** Ontario residential tenancy — legal/compliance tooling for non-professionals.
- **Project type:** Static web app: landing page `index.html` at `/`, app `app.html` at `/app`, plus plain scripts in `js/` (split 2026-11-29). No build step, no accounts. All data in localStorage; `api/` holds two optional serverless helpers (employer search, anonymous usage counts).

## North Star
> "A fellow landlord built this for me — it just gets it."

Warmth alongside authority. Not a government compliance portal. Not a startup SaaS. A trusted colleague's working notebook. Every design decision should serve peer credibility and legal trustworthiness simultaneously.

## Aesthetic Direction
- **Direction:** Swiss grid with warm brick. One system for the app (`app.html`), the guides (`guides/_style.css`) and the landing page (`landing/_style.css`); `tests/design-tokens.test.js` keeps them in step.
- **Decoration level:** Intentional. Heavy tight headlines, IBM Plex Mono labels, 2px ink rules and square corners do the decorative work. The only picture is the brick row houses on the landing page. No blobs, no gradients, no icons-in-circles.
- **Mood:** A clear, modern working tool with the warmth of an Ontario brick street: paper, dark brown ink, one brick accent.
- **Anti-patterns to avoid:** Purple gradients, 3-column feature grids with icons in coloured circles, centered-everything layouts, generic SaaS card patterns, rounded "app" corners, system-ui as body font.

## Typography

- **Display and body:** Inter Tight. Headings weight 800 with negative letter-spacing (-0.02em in the app, down to -0.05em for landing headlines); body and UI 400/500/600.
- **Labels/Codes/Mono:** IBM Plex Mono, the voice of the legal/compliance layer: field and section labels (uppercase, letter-spaced), step numbers, status codes, form identifiers. Weight 400/500.
- **Loading:** Google Fonts CDN, `Inter+Tight:wght@400;500;600;700;800` and `IBM+Plex+Mono:wght@400;500`. CSS variables `--sans` and `--mono`.

### Type scale
| Token | Size | Usage |
|---|---|---|
| --t-xs  | 12px | Mono labels, field labels, chip text, footnotes (the minimum: nothing smaller) |
| --t-sm  | 14px | Hints, secondary text, table cells, small buttons |
| --t-md  | 16px | Body default |
| --t-lg  | 18px | Panel headings (h3) |
| --t-xl  | 22px | Brand name, section headings (h2) |
| --t-2xl | 28px | Display/hero text |

## Color

- **Approach:** Restrained. One accent (brick), for interactive affordances and the single highlighted word or number in a heading.

| Token | Hex | Usage |
|---|---|---|
| --ink | #2b211c | Primary text, rules, primary button fill |
| --paper | #f6f1e8 | Page background, header, footer |
| --raised | #fffaf2 | Panel/card background |
| --tint | #efe6d6 | Alternate band (landing §3) |
| --accent | #b4472c | **The single accent:** button hover, focus rings, active nav and stepper, the LEASE. dot, landing highlights |
| --accent-dark | #9a3a22 | Accent as small text (labels, "Verify" flags) |
| --line | #d9ccb8 | Borders, dividers, inactive states |
| --muted | #5e5048 | Secondary text, labels, hints |
| --green | #2f4a3a | Pass / met / success |
| --red | #9A3324 | Concern / fail / danger / stamp |
| --amber | #B8863F | Review / warning / notice forms |

### Accessibility
- Ink on paper: about 14:1, AAA.
- Brick #b4472c on paper: 4.8:1, AA for text of any size. White on brick: 5.4:1, AA.
- Accent-dark #9a3a22 on paper: 6.2:1; muted #5e5048 on paper: 6.9:1, for small accent text.

### Dark mode
Not implemented. When it is: paper #121212, raised #1b1a19, ink #f2efe9, accent amber #f2b84b (landing direction I).

## Spacing

- **Base unit:** 8px
- **Density:** Comfortable — not compact (data is dense enough), not spacious (users are working, not browsing)

| Token | Value | Usage |
|---|---|---|
| --sp-1 | 4px | Tight gaps (label to value, icon to text) |
| --sp-2 | 8px | Default element gap |
| --sp-3 | 12px | Panel section gap |
| --sp-4 | 16px | Panel padding |
| --sp-5 | 24px | Between major blocks |
| --sp-6 | 32px | Section gap |
| --sp-7 | 48px | Large section separation |
| --sp-8 | 64px | Page-level separation |

**Rule:** All padding and gap values must be multiples of 4px. Panels use 16px padding. Rows use 12px gap. No arbitrary pixel values.

## Layout

- **Approach:** Grid-disciplined — predictable, data-dense, trust-building.
- **Grid:** 290px sidebar + fluid main content, max-width 1200px, 16px outer padding.
- **Mobile (≤820px):** Single column. Sidebar stacks above main. Stepper goes horizontal-scroll. Panels lose 4px padding.
- **Border radius:** square (0) for buttons, fields, panels and cards, as on the landing page. Pills and chips keep round ends.

## Motion

- **Approach:** Minimal-functional. Animation aids comprehension, never decorates.
- **The one expressive moment:** The ink-stamp rotation animation on criteria lock. Keep it. It earns its place as the product's single personality beat.
- **Everything else:** 150ms ease-out only. No bouncing, no sliding panels, no scroll-driven animation.

| Duration | Value | Usage |
|---|---|---|
| micro | 50–100ms | Focus rings, hover border changes |
| short | 150ms | Button states, panel transitions |
| medium | 250ms | Toast notifications, modal appear |

## Components

### Buttons
- **Primary:** `background: --ink; color: --paper`
  - Hover: `background: --accent; color: #fff; border-color: --accent`
- **Ghost:** `background: transparent; color: --ink; border: 1px solid --line`
  - Hover: `border-color: --ink`
- **Danger:** `background: transparent; color: --red; border: 1px solid --red`

### Form fields
- Border: `1px solid --line`; focus: `1px solid --accent; box-shadow: 0 0 0 2px rgba(180,71,44,.18)`
- Labels: IBM Plex Mono, --t-xs, uppercase, letter-spacing .06em, color --muted
- Disabled: `background: #ece8de; color: --muted`

### Chips
Font: IBM Plex Mono, --t-xs, weight 600, letter-spacing .04em, border-radius --radius-pill, color #fff.
- Pass: `background: --green`
- Fail/Concern: `background: --red`
- Review: `background: --amber`
- Incomplete/Pending: `background: #8a8576`

### Outcome bars
Left border accent (5px), background --raised, --radius-sm. Border colours map to chip colours.

### Stamps
IBM Plex Mono, --t-xs, border 2px solid (--red for locked/concern, --green for approved), `transform: rotate(-2deg)`, letter-spacing .08em.

### Stepper steps
Active step: `border-bottom-color: --accent` (not --ink). Done step: `border-bottom-color: --green`. The accent border is the visual signal that "this is where you are."

### Section labels (sec-no)
IBM Plex Mono, --t-xs, uppercase, letter-spacing .08em, color --muted.

### Header and footer
- **Header:** paper background, 2px ink rule below, wordmark `LEASE.` in Inter Tight 800 with a brick dot, mono tagline in --muted.
- **Footer:** paper background, 2px ink rule above, mono 12px. Claims only what the landing page claims: documents read in your browser, no account, free, information not legal advice.

## Decisions Log

| Date | Decision | Rationale |
|---|---|---|
| 2026-12-16 | Landing page ends with two panes side by side: dark "Free 30-minute webinar" (Tally sign-up) and light "Free for every Ontario landlord." (Explore LEASE yourself); stacked under 900px. No link repeats in the page body; "Explore LEASE" replaces "Open LEASE" | One closing choice, two ways in (be shown, or try it); repeated buttons read as noise |
| 2026-12-16 | App and guides take the landing page's system: Inter Tight + IBM Plex Mono, paper/ink/brick palette, light header with ink rule, square corners; gold and Source Serif retired | One look from the landing page into the app (landing direction J); brick passes AA as text, gold did not |
| 2026-12-16 | Footer drops "never leaves your browser", "No server" and "PIPEDA-compliant by design" | Not true in every case (employer search, self-host), and the landing page doesn't claim them |
| 2026-11-30 | Text minimum 12px, body 16px; every button, field and pill at least 44px tall | Phone users after a stressful tenant call (design review F8) |
| 2026-11-30 | Line SVG icons (stroke, currentColor) instead of emoji; Notices options show their form codes | Emoji clashed with the ink-and-paper direction; form numbers help landlords who already know them |
| 2026-11-30 | Settings opens with "Your data" (backup stamp, export, import); realtor block folded | Data lives only in the browser, so backup is the one thing that must be findable |
| 2026-11-30 | Every screening step shows the applicant's name, address and rent; one primary button per screen | Several applicants per unit: never act on the wrong one; the next step is never ambiguous |
| 2026-11-30 | Full privacy explanation only on Documents (where files are added); one line elsewhere | Says it once, at the moment it matters |
| 2026-11-30 | Footer text #A9B6C2 on ink (≈7:1); headings focused by route changes draw no outline | AA contrast for the trust line; no "broken box" on every tab change |
| 2026-11-29 | Document risk check shows a band (low/medium/high) with points and evidence, worded "things to verify", never a fraud score | Honest about what software can tell; same rules for every applicant |
| 2026-11-29 | Unit page = current tenancy, rent ledger, notices, history fold on one scroll | Monthly rent check in one tap from Rentals |
| 2026-11-29 | Navigation: desktop sidebar Home · Rentals · Applicants · Notices · Settings; phone bottom tabs Home · Rentals · Applicants · Notices · More; `+ New` in the header | Notices one tap away in a stressful moment; Settings (owner profile, backup, privacy, support) moved out of the sidebar accordion |
| 2026-11-29 | Rentals is a flat list of units grouped under property headings | 1–4 unit owners: property is a heading, not a destination |
| 2026-11-29 | Form fields 16px | iPhone Safari zooms into any field under 16px |
| 2026-10-21 | Instrument Sans replaces IBM Plex Sans as body font | Warmer than IBM Plex Sans; reinforces 'peer-built' north star without sacrificing structure |
| 2026-10-21 | Gold (#D9B77A) established as the single interactive accent | Creates a recognisable visual language unique to LEASE; gold is restricted to interactive elements only (accessibility) |
| 2026-10-21 | Industrial/Utilitarian with warm humanity aesthetic chosen | Matches 'serious legal tool built by a real landlord' — not a government portal, not a startup SaaS |
| 2026-10-21 | Initial design system created | Created by /design-consultation based on office-hours output, existing codebase analysis, and north-star conversation |
