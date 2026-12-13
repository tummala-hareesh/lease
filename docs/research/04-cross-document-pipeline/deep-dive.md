# 04 — Cross-document fraud detection pipeline (deep dive)

Research date / access date for all sources: **2026-12-13**. Not legal advice. No real applicant data used.
Confidence tags: **[H]** high (primary source or settled practice), **[M]** medium (vendor/secondary source or
reasoned design), **[L]** low / **UNVERIFIED** (needs confirmation before relying on it).

Scope: one LEASE Intake application package — Canadian passport and/or driver's licence, 2+ payslips, employment
letter, 1–3 months of bank statements, Equifax/TransUnion Canada credit report, CRA Notice of Assessment (NOA) and/or
T4, previous lease. The question: how to turn per-document extractions into **cross-document consistency signals**
that a human reviewer can act on, without auto-decisions and without proxies for Ontario Human Rights Code grounds.

---

## 1. Why cross-document checks matter (and what vendors actually do)

| Finding | Source | Conf. |
|---|---|---|
| Snappt reports 5.1% of 1.46M applicant submissions in 2025 contained edited documents (6.4% in 2024); paystubs and bank statements had the highest rates; AI-generated document fraud rising sharply in 2025. US multifamily data, measured on Snappt's own platform. | Business Wire, Snappt 2026 Multifamily Fraud Report, https://www.businesswire.com/news/home/20260203801107/en ; Multifamily Executive, https://www.multifamilyexecutive.com/technology/fraud-persists-across-multifamily-ai-fueled-schemes-evolve | M (vendor) |
| Ocrolus Detect checks math (balances, totals, dates), metadata, AI-generated content, screenshots on bank statements/paystubs/W-2s, and verifies **addresses captured across bank statements, paystubs and W-2s** to catch generated templates. Ocrolus says flagged items must be manually reviewed. | https://docs.ocrolus.com/docs/detect ; https://www.ocrolus.com/how-to-spot-fraud-comprehensive-guide | M |
| Inscribe markets **applicant-level cross-document context** (e.g., paystub amounts vs bank deposit patterns), **template matching** against a network of known-good/known-bad documents, and **document reuse across applications**. | https://www.inscribe.ai/solution-explorer/paystub-checker ; https://www.inscribe.ai/fraud-detection/inscribe-vs-ocrolus | M (marketing) |
| Plaid Document Income: >30 per-document fraud signals and a risk score; Plaid's own position is that document upload is the weakest channel and stated income should be validated against actual deposits. | https://plaid.com/docs/income/document-income ; https://plaid.com/blog/income-automation-anti-fraud/ | M |
| Snappt's manual-review advice: compare paystub salary with bank deposits; the deposit should show the paying company's name. | https://snappt.com/blog/income-verification/ ; https://snappt.com/income-verification | M |
| Argyle/Truework-style direct-source payroll connections are the strongest alternative to documents but coverage is incomplete (employer/payroll provider not connected) — so a document path is always needed. Little public detail on deposit-vs-paystub logic. | https://www.argyle.com/blog/verification-waterfalls-for-tenant-screening | M |
| Freddie Mac "Suspiciously similar paystubs": paystubs for borrowers at **different employers in different cities shared the exact same font and format**; payroll-vendor logo on a stub from an employer that runs its own payroll; identical handwriting on VOEs across borrowers; job title on letter contradicted by employer. → cross-applicant template reuse is a real, documented pattern. | https://sf.freddiemac.com/articles/news/true-lies-suspiciously-similar-paystubs | H |
| Fannie Mae red flags: abnormal paycheck numbering, handwritten paystubs/VOE, rounded income, income out of line with job title, employer that can't be located, employment timeline that doesn't make sense, documentation showing a different employer/income than the application. Fannie Mae stresses **a red flag is not proof of fraudulent intent**. | https://singlefamily.fanniemae.com/mortgage-fraud-prevention ; https://selling-guide.fanniemae.com/sel/a3-4-03/preventing-detecting-and-reporting-mortgage-fraud ; https://singlefamily.fanniemae.com/media/23906/display | H |
| Canadian regulators: FSRA's mortgage-fraud guidance defines "fraud for shelter" as false employment/income documents to qualify; expects verification where something looks off. OSFI B-20 expects "rigorous" income verification partly to detect/deter fraud and misrepresentation. | https://www.fsrao.ca/industry/mortgage-brokering/regulatory-framework/guidance-mortgage-brokering/final-guidance-detecting-and-preventing-mortgage-fraud ; https://www.osfi-bsif.gc.ca/en/guidance/guidance-library/residential-mortgage-underwriting-practices-procedures-guideline-2017 | H |

**Takeaway [H]:** every serious vendor layers (1) per-document forensics, (2) per-document internal math, and (3)
cross-document/applicant-level consistency, then hands flagged items to a human. Single-document checks miss
"well-made" fakes whose only tell is that they disagree with the applicant's *other* documents. LEASE already has
(1) and (2) in `js/doc-authenticity.js` and `js/extract.js`, and a first handful of (3) in `js/risk.js`
(`employer_mismatch`, `net_not_deposited`, `salary_gap`). This deep dive generalises (3).

**CMHC:** no specific CMHC document-fraud red-flag list was found in this pass (UNVERIFIED that one exists publicly);
FSRA, OSFI, Fannie Mae and Freddie Mac cover the same ground.

---

## 2. Canonical applicant profile and entity resolution

### 2.1 The idea
Every extracted field becomes an **observation** with provenance (doc, page, bbox, extractor, confidence). The
resolver clusters observations into **attributes of one canonical applicant** (name, DOB, addresses over time,
employers, income streams, accounts). Cross-doc signals are then *disagreements inside a cluster* or *observations
that fail to join the cluster*. This is the record-linkage framing (Fellegi–Sunter): compare field pairs, produce
agreement levels, combine as evidence. Splink (UK MoJ) is the reference open-source implementation and adds
**term-frequency adjustments** (agreeing on "Smith" is weaker evidence than agreeing on "Wojciechowski").
Source: https://moj-analytical-services.github.io/splink/topic_guides/comparisons/term-frequency.html [H].

For a single application (≈8–15 documents) we do **not** need probabilistic EM training — deterministic comparators
with explicit agreement *levels* are enough and more explainable. Splink-style probabilistic linkage becomes useful
only for the cross-application duplicate checks (§3.10).

### 2.2 Names
Production screening engines combine several comparators plus rules for nicknames, initials, name order and
cultural conventions; edit distance alone is not enough, and cross-script transliteration is the dominant error
source (https://www.opensanctions.org/articles/2025-06-24-name-matching ; Oracle matching guide
https://docs.oracle.com/en/industries/financial-services/ofs-analytical-applications/customer-screening-cloud/25.11.01/csmat/matching-guide.pdf) [M].

Normalisation pipeline (each step recorded so the evidence can show *why* two names matched):

1. Unicode NFKC → casefold → strip diacritics (`Hélène` → `helene`) **but keep the original** for display.
2. Split on whitespace, hyphen, apostrophe; keep hyphenated surnames as both joined and split tokens
   (`Garcia-Lopez` ↔ `Garcia Lopez` ↔ `Garcia`).
3. Handle order: IDs print `SURNAME, GIVEN` (Ontario DL) or MRZ `SURNAME<<GIVEN<MIDDLE`; payslips print
   `Given Surname`. Compare as **token sets**, not sequences.
4. Middle names/initials: `Jean P. Tremblay` ↔ `Jean-Pierre Tremblay` ↔ `Jean Tremblay` = *compatible*, not mismatch.
5. Nicknames: lookup table (e.g., `carltonnorthern/nicknames`, hand-curated English given-name ↔ nickname CSV,
   https://github.com/carltonnorthern/nicknames) [M]. English-centric — add French-Canadian forms
   (e.g., Jean-François ↔ J-F) and do **not** penalise if no table entry exists.
6. Non-Latin / transliterated names: passport MRZ is the canonical Latin form (ICAO 9303 transliteration);
   other docs may use a different romanisation (Mohammed/Muhammad/Mohamed; Zhang Wei vs Wei Zhang). Use a
   phonetic/transliteration-aware comparator (Jaro-Winkler on a skeleton key, Double Metaphone) and cap the outcome
   at "partial" — never "mismatch" — when tokens are transliteration-variant.
7. MRZ truncation: TD3 name field is 39 chars; long names are truncated. Treat MRZ prefix match as agreement.
8. Legal name changes (marriage, etc.): a surname difference with given-name + DOB agreement is *expected*
   for some applicants → evidence text says "possible name change: ask", low points.

Agreement levels: `exact` > `equivalent` (after normalisation/order/diacritics) > `compatible` (initials,
nickname, middle-name omission, truncation, transliteration) > `partial` (one token agrees) > `conflict` (no token
agrees) > `unknown` (missing/low confidence). Only `conflict` produces a meaningful signal; `partial` a weak one.

Existing `nameMatch()` in `js/extract.js` already does diacritic stripping + token prefix matching →
match/partial/mismatch. The upgrade is: order/initial/nickname/transliteration levels and confidence-aware abstain.

### 2.3 Date of birth
- Sources: passport MRZ (check-digited, strongest), Ontario DL (printed DOB and encoded in licence number),
  credit report identification block, sometimes previous lease. Payslips/bank statements normally have none.
- **Ontario DL number:** first letter = first letter of surname; per AGCO the trailing digits encode birth year and
  day (https://www.agco.ca/en/alcohol/tips-checking-id) [H for year/day]. Full layout `A####-#####-YYMMDD` with
  month field is from secondary sources (https://www.sonnet.ca/faqs/quoting/correct-way-to-enter-drivers-licence-information);
  the month encoding (e.g., offset for sex on older licences) is **UNVERIFIED** — implement year/day checks only
  until confirmed with MTO.
- Comparator: exact; allow DD/MM swap only when both ≤12 and flag as "ambiguous format", not mismatch.
- The **Mississauga pattern** (two Ontario DLs, same name, different DOB — CONTEXT.md) is caught by X-ID-02 below.

### 2.4 Addresses (Canadian)
- Parse to components (unit, civic number, street name, street type, direction, municipality, province, postal).
  `libpostal`/`pypostal` is the usual open-source parser [M]; Canada Post's Addressing Guidelines define the
  canonical form.
- Postal code: format `ANA NAN`; first letter K, L, M, N, P = Ontario; FSA = first 3 characters
  (https://www.canadapost-postescanada.ca/cpc/en/support/articles/addressing-guidelines/postal-codes.page ;
  https://www150.statcan.gc.ca/n1/pub/92-195-x/2011001/other-autre/pc-cp/pc-cp-eng.htm) [H]. StatCan notes a small
  number of codes cross provincial lines — never treat first-letter/province disagreement as more than "check".
- Comparator levels: full match (normalised) > same civic+street+postal (unit missing) > same postal code > same FSA
  > same municipality > different. Normalise `Street/St/Rue`, `Apt/Unit/#/Suite`, `123-45 Main` (unit-civic).
- Addresses are **time-stamped observations** (as-of = document date). A person legitimately has several. The
  profile holds an *address timeline*; signals are about impossibilities (§3.3), not mere differences.

### 2.5 Employer names
- Legal vs trade name ("2345678 Ontario Inc. o/a Joe's Pizza"; "Loblaws Inc." vs "Loblaw Companies Limited" vs
  "Shoppers Drug Mart"), payroll-provider names on stubs (ADP, Ceridian/Dayforce, Payworks, Wagepoint, Rise) and
  truncated bank descriptors ("PAYROLL DEP LOBLAW CO", "ABC LTD PAY").
- Normalise: casefold, strip legal suffixes (Inc, Ltd, Limited, Corp, Ltée, Inc., S.E.N.C.), strip punctuation,
  remove "o/a", "operating as", numbered-company prefix kept separately.
- Comparator levels: exact > token-set ≥ 0.8 > one distinctive token shared (current `orgSame`) > known alias
  (customer-confirmed or registry: Ontario Business Registry / Corporations Canada lookup — optional, manual) >
  no overlap. Bank descriptors are short: use **prefix/containment** on the first 10–20 chars.
- Never penalise a payroll-provider name appearing in a deposit descriptor instead of the employer
  (ADP/Ceridian deposits are common) — map known providers to "payroll provider, employer unknown" = `unknown`.
- Fannie Mae flags a business name containing the applicant's own name (undisclosed self-employment) — record as an
  *informational* observation, not a points signal (self-employment is legitimate income).

### 2.6 Account numbers (masked)
Bank statements show transit/institution/account partially (`****1234`); void cheques/PAD forms show full numbers;
payslips sometimes show "deposited to ****1234". Comparator: last-4 equality + institution number (CIBC 010, RBC
003, TD 004, etc.; https://www.manulife.ca/personal/support/group-plans/group-benefits/direct-deposit.html) [M].
Store only the masked form (PIPEDA data minimisation).

### 2.7 Entity resolver — Python sketch

```python
from __future__ import annotations
import unicodedata, re
from dataclasses import dataclass
from enum import IntEnum
from jellyfish import jaro_winkler_similarity, metaphone   # or rapidfuzz

class Agree(IntEnum):
    UNKNOWN = -1      # abstain: missing or low-confidence input
    CONFLICT = 0
    PARTIAL = 1
    COMPATIBLE = 2    # nickname, initial, middle omitted, truncation, transliteration
    EQUIVALENT = 3    # same after normalisation / reordering
    EXACT = 4

LEGAL_SUFFIX = re.compile(r"\b(inc|ltd|limited|corp|corporation|co|company|ltee|llc|lp|llp)\b\.?")
MIN_CONF = 0.80

def norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).casefold()
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z\s'-]", " ", s).strip()

def name_tokens(s: str) -> list[str]:
    toks = re.split(r"[\s'\-]+", norm(s))
    return [t for t in toks if t]

@dataclass(frozen=True)
class NameCmp:
    level: Agree
    reasons: tuple[str, ...]

def compare_names(a: str, b: str, conf_a: float, conf_b: float,
                  nicknames: dict[str, set[str]]) -> NameCmp:
    if not a or not b or min(conf_a, conf_b) < MIN_CONF:
        return NameCmp(Agree.UNKNOWN, ("missing or low-confidence name",))
    A, B = name_tokens(a), name_tokens(b)
    if norm(a) == norm(b):
        return NameCmp(Agree.EXACT, ())
    if sorted(A) == sorted(B):
        return NameCmp(Agree.EQUIVALENT, ("token order differs",))
    small, large = (A, B) if len(A) <= len(B) else (B, A)
    reasons, hits = [], 0
    for t in small:
        if t in large:
            hits += 1; continue
        if len(t) == 1 and any(u.startswith(t) for u in large):
            hits += 1; reasons.append(f"initial '{t}'"); continue
        if any(u in nicknames.get(t, ()) or t in nicknames.get(u, ()) for u in large):
            hits += 1; reasons.append(f"nickname '{t}'"); continue
        if any(len(t) >= 4 and (u.startswith(t) or t.startswith(u)) for u in large):
            hits += 1; reasons.append(f"truncation '{t}'"); continue
        if any(jaro_winkler_similarity(t, u) >= 0.92 or metaphone(t) == metaphone(u) for u in large):
            hits += 1; reasons.append(f"spelling/transliteration '{t}'"); continue
    if hits == len(small) and len(small) >= 2:
        return NameCmp(Agree.COMPATIBLE, tuple(reasons) or ("middle name omitted",))
    if hits >= 1:
        return NameCmp(Agree.PARTIAL, tuple(reasons))
    return NameCmp(Agree.CONFLICT, ())

def norm_org(s: str) -> set[str]:
    s = LEGAL_SUFFIX.sub(" ", norm(s.replace("o/a", " ")))
    return {t for t in s.split() if len(t) >= 3 and t not in {"the", "and", "canada", "of"}}

PAYROLL_PROVIDERS = {"adp", "ceridian", "dayforce", "payworks", "wagepoint", "rise", "nethris", "payevo"}

def compare_orgs(a: str, b: str, aliases: set[frozenset[str]] = frozenset()) -> Agree:
    A, B = norm_org(a), norm_org(b)
    if not A or not B:
        return Agree.UNKNOWN
    if A & PAYROLL_PROVIDERS or B & PAYROLL_PROVIDERS:
        return Agree.UNKNOWN                         # provider name, not the employer
    if A == B:
        return Agree.EQUIVALENT
    if frozenset({a.casefold(), b.casefold()}) in aliases:
        return Agree.COMPATIBLE
    jacc = len(A & B) / len(A | B)
    return Agree.COMPATIBLE if jacc >= 0.6 else Agree.PARTIAL if A & B else Agree.CONFLICT

def build_profile(observations: list["ExtractedField"]) -> "ApplicantProfile":
    """Cluster observations per attribute. The anchor for identity is, in order:
    passport MRZ (check digits valid) > DL > credit report > application form.
    Every other observation is compared to the anchor AND pairwise among IDs."""
    ...
```

---

## 3. Cross-document consistency checks (narrative)

### 3.1 Identity: name / DOB across IDs and the credit report
- Passport MRZ name/DOB ↔ DL printed name/DOB ↔ DL number-encoded surname initial/YY/DD ↔ credit report
  identification block ↔ application form.
- Strongest single signal: **two government IDs, compatible names, different DOB** (Mississauga case).
  Second: DL licence-number encoding disagrees with printed DOB/surname on the same DL (a single-doc check, but it
  joins the cross-doc catalogue because it's typically where a template-edited DL fails).

### 3.2 Name on financial docs
Payslip employee name, bank statement account holder, NOA/T4 name, employment letter addressee, lease tenant name
↔ canonical name. Joint bank accounts (two holders) and spouses' NOAs are common → "compatible if applicant is one
of the holders".

### 3.3 Address history
- Bank statement mailing address (as of statement date), payslip address, NOA address (as of assessment date),
  credit report current/previous addresses, DL address, previous lease rental unit, application form.
- Signals are about **impossibility/inconsistency in time**, e.g.: previous lease says applicant lived at X from
  2023-09 to 2026-08, but all three months of bank statements in 2026-06..08 are mailed to a different address in
  another city, *and* the credit report has never seen X. Each part alone is normal (people don't update banks).
  Hence: the signal fires only on **≥2 independent sources disagreeing with the lease address for the same period**,
  low points, with the explanation "people often don't update addresses".
- Previous lease landlord ↔ public property owner: out of scope for automation (MPAC/land registry lookups are paid,
  manual) — show as a reviewer task.

### 3.4 Payslip net pay ↔ bank deposits (the highest-value check)
See algorithm §5.2. Considerations:
- **Amount:** net pay should appear as a credit within a small tolerance (exact to the cent is typical for direct
  deposit; allow ±$1 for rounding/OCR, and a split-deposit case where net = sum of 2 same-day credits).
- **Date:** deposit on pay date, or up to ±3 business days (holidays/weekends; some banks post a day early).
- **Cadence:** pay frequency on the stub (weekly/biweekly/semi-monthly/monthly) should match the spacing of
  recurring credits from the same payer (biweekly = 14 ± 2 days; semi-monthly ≈ 15th/last).
- **Payer descriptor:** compare employer name to the deposit descriptor (§2.5 prefix matching); payroll providers →
  unknown, not conflict.
- **Coverage:** only check payslips whose pay date falls *inside* the statement period. Out-of-window payslips →
  abstain, not penalise.
- **Legitimate misses:** pay to a different account (very common), cash/cheque pay, split deposits, a second
  bank. The signal text must say so.

### 3.5 YTD gross progression across consecutive payslips
For consecutive stubs from one employer in the same calendar year: `YTD_n ≈ YTD_{n-1} + gross_n` (±$1, or ±1% when
retro/bonus lines exist); period end dates step by the frequency; cheque/advice numbers increase (Fannie Mae:
"abnormal paycheck numbering"). YTD CPP/EI also progress and cap at the annual maximums (link to CRA rate pages
already used in `risk.js`). Strong signal because template kits rarely keep YTD coherent across stubs [M — reasoned,
consistent with Fannie Mae red flags].

Also: **identical stubs** (same gross, net, deductions to the cent across different periods for an hourly worker;
or two stubs whose pixel content differs only in the date) → "suspiciously similar" (Freddie Mac).

### 3.6 Salary triangulation: letter ↔ payslip annualised ↔ NOA/T4
- Letter states annual salary or hourly rate × hours.
- Payslip annualised = gross × periods/year (52/26/24/12), or YTD / elapsed fraction of year.
- T4 box 14 = employment income from that employer for the tax year; NOA line 10100 = sum of all T4 box 14;
  NOA line 15000 = **total income from all sources** (employment + benefits + investment + other)
  (CRA guide: https://www.canada.ca/en/revenue-agency/services/forms-publications/tax-packages-years/archived-general-income-tax-benefit-package-2021/5000-g/income-tax-benefit-guide-total-income.html) [H].
- Correct comparisons: letter vs payslip-annualised (same year, tight-ish, ±20% as in current `salary_gap`);
  payslip YTD vs prior-year T4 box 14 is **not** a contradiction (raises, job changes, partial year).
  The only robust prior-year check: **T4 box 14 ≤ NOA line 10100 ≤ NOA line 15000** for the same tax year and the
  same person (if a T4 box 14 exceeds the NOA's 10100 for the same year, one is wrong) [H for the arithmetic].
- Never compare NOA 15000 to current salary as a pass/fail — new job, raise, leave, newcomers with no NOA. At most an
  informational "current income is X× last assessed income" with low points only when **>3× and no explanation
  documents** — and that rule is even questionable; recommended as informational only (fairness, §7).

### 3.7 Employer identity: letter ↔ payslip ↔ deposit descriptor ↔ T4 ↔ credit report
- Name comparison (§2.5) across all five.
- **Letter signer and domain:** email/website domain in the letterhead vs employer name (e.g., letter from
  "Maple Logistics Inc." with contact `hr.maplelogistics@gmail.com` or a domain registered last month). Free-mail
  domain = informational; domain–name mismatch = low points; WHOIS age lookups are optional (external call, privacy).
- Phone number on letter: reverse lookup is out of scope; show as a reviewer task ("call the number from the
  employer's public website, not the letter" — standard industry advice, already in `employment.js` flow).
- Freddie Mac case: payroll-vendor logo on a stub from an employer that doesn't use that vendor → only detectable
  via customer knowledge; capture as a reviewer note.

### 3.8 Credit report ↔ application
Equifax Canada consumer file contains identification (incl. "date file established"), current address, an
Employment section, inquiries, public records, banking
(https://assets.equifax.com/assets/canada/english/consumer_credit_report_user_guide.pdf) [M]. Whether previous
addresses and employer "since" dates are populated varies (fields "may not be populated if the information is not
supplied") — **UNVERIFIED** for TransUnion Canada.
- Checks: report name/DOB vs IDs (§3.1); report addresses vs address timeline; report employer vs letter/payslip
  (credit-bureau employer data is often stale → informational only); **"file established" date much later than the
  claimed rental/employment history** (possible synthetic identity) — informational only, because newcomers
  legitimately have thin/new files (§7).
- Report date freshness (current `credit_old`, 30 days).

### 3.9 Document date freshness windows
| Doc | Window (default, customer-configurable per listing, same for every applicant) |
|---|---|
| Payslips | most recent pay date ≤ 45 days before submission; ≥2 consecutive |
| Bank statements | latest statement end ≤ 45 days; covering ≥1 full month |
| Employment letter | dated ≤ 60 days |
| Credit report | ≤ 30 days (existing rule) |
| NOA / T4 | most recent tax year available (NOA for year N typically available from spring N+1) |
| ID | not expired at submission |
Freshness failures are *completeness* items ("ask for a newer document"), not fraud signals — keep them out of the
points total or give 0–1 points.

Internal date coherence across docs: letter dated **before** the start date it confirms; payslip pay dates in the
future relative to PDF creation date; bank statement period overlaps where the same transaction shows different
balances (two versions of the same statement) → high-value signals.

### 3.10 Metadata fingerprints across documents
- Same producer/creator tool and near-identical creation timestamps on documents that should come from
  **different issuers** (bank PDF and employer payslip both "Microsoft Word 16 / created 3 minutes apart") →
  "documents look like they were produced together" — the template-kit tell.
- Same embedded font subset names (e.g., identical subset prefix `ABCDEF+Arial`), same XMP DocumentID/InstanceID
  family, same PDF object layout across issuers.
- Caveat: applicants legitimately "print to PDF" everything from one browser (Chrome/Skia, Quartz) — then all docs
  share a producer. Rule: fire only when the shared producer is an **editing/design tool** (re-use
  `EDIT_TOOLS`/`DESIGN_TOOLS` in `doc-authenticity.js`) *and* issuers differ; print-to-PDF sharing = informational.

### 3.11 Duplicate / near-duplicate documents across applicants
- Freddie Mac and Inscribe both describe template reuse/document reuse across different applicants as a key fraud
  ring signal. Graph-based fraud detection literature formalises this as linking applications through **shared hard
  attributes** (same account number, same phone, same document hash) and soft attributes (similar)
  (e.g., https://arxiv.org/html/2512.19061v1 ; Neo4j synthetic identity guide
  https://neo4j.com/developer/industry-use-cases/finserv/retail-banking/synthetic-identity-fraud/) [M].
- Techniques: exact SHA-256 of file bytes; text-layer hash after normalising variable fields; page-render
  perceptual hash (pHash/PDQ, https://arxiv.org/abs/1912.07745). Perceptual hashes are weak for **templates** (filled
  content changes the hash); a 2026 audit of RVL-CDIP used a cheap candidate pass + keypoint matcher instead
  (https://arxiv.org/pdf/2610.32126 — UNVERIFIED preprint) [L/M]. Practical LEASE approach: **layout fingerprint** =
  hash of (page size, sorted text-box positions rounded to a grid, font names, label strings with values masked).
- **Privacy limits [H for principle, M for application]:** comparing a document from applicant A with documents of
  applicant B is a *use* of B's personal information. Under PIPEDA purposes must be identified and consented to; the
  OPC/BC OIPC are actively investigating tenant-screening firms (Certn joint investigation, 2024;
  https://www.priv.gc.ca/en/privacy-topics/landlords-and-tenants/privacy-in-the-landlord-and-tenant-relationship/).
  Recommendation:
  1. Scope = **within one customer organisation** only (the controller who already holds both files), never across
     customers.
  2. Store only **one-way fingerprints** (hashes), not images, in the dedupe index; fingerprints expire with the
     retention schedule.
  3. Name the purpose in the consent text ("to detect re-used or copied documents across applications to this
     landlord").
  4. A hit shows "this document matches a document in another application received by your organisation on
     <date>" — not the other applicant's identity — and asks the reviewer to contact LEASE support for a
     controlled review. Cross-customer consortium matching (Inscribe-style network) is a later, legal-reviewed
     decision.

---

## 4. Full cross-document signal catalogue

Points are proposed defaults on the existing scale (band: <3 low, 3–7 medium, ≥8 high). "Precision" is an
**expected** qualitative estimate (H/M/L) of P(real problem | signal fired) on genuine Ontario application traffic —
**UNVERIFIED; must be measured** (§6.6). Every signal abstains when any required field is missing or below the
confidence threshold.

| ID | Docs involved | Logic | Tolerance | Pts | Exp. precision | False-positive risks |
|---|---|---|---|---|---|---|
| X-ID-01 | Passport, DL, credit report, application | Name agreement between IDs | CONFLICT only; COMPATIBLE (initials, nickname, order, transliteration, MRZ truncation) passes | 4 | M | Legal name change, transliteration, OCR on low-res photo |
| X-ID-02 | Passport, DL, credit report | DOB disagreement with compatible names | exact; DD/MM-swap ambiguous → 1 pt "check" | 5 | H | OCR digit errors (mitigate: MRZ check digit anchors); bureau data entry errors |
| X-ID-03 | DL (number vs printed fields) | Surname initial and YY/DD in Ontario licence number vs printed surname/DOB | exact; month part UNVERIFIED → excluded | 4 | H | Name change after issue (initial differs); non-Ontario DL → abstain |
| X-ID-04 | Passport/DL ↔ every financial doc | Holder name on payslip, bank, NOA, T4, letter, lease | CONFLICT 3 pts, PARTIAL 1 pt | 3/1 | M | Joint accounts, spouse's NOA submitted by mistake, preferred names |
| X-ID-05 | Credit report ↔ IDs | Bureau "file established" year vs claimed history (lease/employment start) | file newer than claimed history by >2 y | 0 (info) | L | Newcomers, young applicants, bureau mixed files — **informational only** |
| X-ADDR-01 | Previous lease, bank, NOA, payslip, credit, DL | During lease term, ≥2 independent sources show a different address in a different FSA, and none show the lease address | different FSA; ≥2 sources | 2 | L–M | People don't update banks/CRA; mail to parents; student housing |
| X-ADDR-02 | Application ↔ DL/bank/credit current address | Current address on application absent from all docs dated in last 90 days | none matches at postal-code level | 1 | L | Recent move; address changes reach DL cards, banks and bureaus at different times |
| X-ADDR-03 | Any doc | Postal code invalid format or FSA letter ≠ stated province | regex `^[ABCEGHJ-NPRSTVXY]\d[A-Z] ?\d[A-Z]\d$`; province map | 1 | M | Known cross-border exceptions (StatCan); OCR |
| X-PAY-01 | Payslips ↔ bank statements | In-window payslip net not found among credits (amount ±$1, date −3/+3 business days, incl. 2-credit split) | see §5.2 | 3 | M | Pay to another account; cash/cheque; second bank; employer rounding |
| X-PAY-02 | Payslips ↔ bank | Matched deposits' descriptor conflicts with employer name | `compare_orgs`=CONFLICT; providers→abstain | 2 | M | Parent company / payroll processor names; truncated descriptors |
| X-PAY-03 | Payslips ↔ bank | Recurring payroll-like credits spacing ≠ stub frequency | biweekly 14±2 d; weekly 7±1; semi-monthly 13–18; monthly 28–33 | 1 | L–M | Job change mid-period; holiday shifts; two jobs interleaved |
| X-PAY-04 | Bank only (applicant-level) | Payroll-like deposits exist, but none matches any payslip *and* deposit amounts are stable | ≥2 stable credits, 0 matches | +1 on top of X-PAY-01 (cap) | M | Second job not documented |
| X-YTD-01 | ≥2 payslips same employer/year | `YTD_n − YTD_{n−1}` vs `gross_n` | ±$1 or ±1% if bonus/retro lines | 4 | H | Retro pay, corrections, missing intermediate stub (then check `≥`, not `=`) |
| X-YTD-02 | ≥2 payslips | Period dates don't step by frequency; cheque/advice numbers non-increasing | exact; gaps allowed if stubs not consecutive | 2 | M | Off-cycle bonus stubs; provider switch |
| X-YTD-03 | ≥2 payslips | Pixel/text near-identical except dates (hourly pay identical to the cent, identical layout offsets) | text diff only in date fields; hourly worker | 3 | M | Salaried employees legitimately have identical stubs → only for hourly/variable pay |
| X-YTD-04 | Payslips | YTD CPP/EI exceed annual maximum or fail to progress | CRA annual max | 2 | H | Multiple employers (each deducts separately — allowed) |
| X-INC-01 | Letter ↔ payslips | Letter annual vs payslip annualised (gross × periods) | >20% (existing `salary_gap`) | 2 | M | Raises, overtime, part-time hours, commissions |
| X-INC-02 | T4 ↔ NOA same year | T4 box 14 > NOA line 10100, or 10100 > 15000 | ±$1 | 4 | H | Multiple T4s (sum them); amended assessments; wrong year paired → abstain if years differ |
| X-INC-03 | NOA/T4 ↔ letter/payslips | Current annualised income vs last assessed employment income | >3× | 0 (info) | L | New grads, newcomers, promotions — **informational only** |
| X-INC-04 | Letter ↔ payslip ↔ T4 | Employment start date on letter after first T4/payslip from same employer, or letter says "since 2019" but no 2024 T4 from that employer while NOA exists | date logic | 2 | M | Rehire, corporate rename/acquisition |
| X-EMP-01 | Letter ↔ payslip ↔ T4 ↔ credit | Employer name conflict among letter, payslips, T4 (credit employer = info) | `compare_orgs` CONFLICT | 3 | M | Legal vs trade name, parent/subsidiary; numbered companies |
| X-EMP-02 | Letter | Letterhead domain/email ≠ employer name; free-mail contact | domain token ∉ employer tokens | 1 (free-mail 0) | L–M | Small businesses legitimately use Gmail |
| X-EMP-03 | Letter ↔ payslip | Job title / hours / pay type conflict (letter "full-time salaried", stubs hourly 18 h) | categorical | 1 | L | HR letters use generic wording |
| X-DATE-01 | All | Freshness window failures (§3.9) | per-listing config | 0–1 (completeness) | n/a | Not fraud; ask for newer doc |
| X-DATE-02 | All PDFs | Document content date later than PDF CreationDate (payslip dated after the file was made), or letter dated before its own referenced events | >1 day | 3 | H | Time-zone; regenerated statements (creation=download date is normal; content later than creation is not) |
| X-DATE-03 | Bank statements | Overlapping periods with different balances for same transaction/day | exact | 5 | H | Pending vs posted views of online banking exports |
| X-META-01 | Docs from different issuers | Same edit/design-tool producer + creation within N minutes | same producer ∈ EDIT/DESIGN set, Δt ≤ 24 h, issuers differ | 3 | M–H | Applicant re-saving all files in one editor (still worth asking for originals) |
| X-META-02 | Docs from different issuers | Identical embedded font subset prefixes / XMP DocumentID family | exact | 3 | H | Rare legit cause (same scanning app) → require ≥2 docs, non-scanner producer |
| X-META-03 | Docs from different issuers | All docs print-to-PDF/screenshots from one device | — | 0 (info) | n/a | Normal behaviour; prompts "request originals or direct download" |
| X-DUP-01 | Doc ↔ other applications in same org | Exact file hash or normalised text hash match | exact | 5 | H | Same applicant re-applying to another listing (resolve by profile match → suppress) |
| X-DUP-02 | Doc ↔ other applications in same org | Layout fingerprint match on an issuer-specific document (payslip/letter) with different names/amounts | Hamming/structural threshold calibrated | 3 | M | Big employers / payroll providers share legit templates (ADP stub layout) → only fire on non-provider templates, or when ≥3 distinct applicants match in 30 days |
| X-DUP-03 | Application ↔ other applications in same org | Shared hard attribute: masked account last-4 + institution, employer phone on letter, or signer email across different applicant identities | exact | 3 | M | Roommates/couples applying separately; shared HR contact at large employers |

Points cap: max 10 from any single family (ID, PAY, YTD, INC, EMP, META, DUP) so one noisy family cannot push a
file into "high" alone; the existing `risk.js` already caps payslip-math points at 6.

---

## 5. Pipeline design

### 5.1 Stages
1. **Ingest** — consent check (versioned per purpose), virus scan, store original bytes (Canadian region),
   SHA-256, audit event.
2. **Classify** — doc type + issuer family (bank name, payroll provider) with confidence.
3. **Extract** — fields with provenance (page, bbox, extractor, confidence). Deterministic parsers first
   (MRZ, pdfplumber text layer, CSV), OCR next, vision-LLM fallback marked `extractor="llm:<model>@<ver>"`.
4. **Per-document checks** — math (payslip, bank running balance), metadata forensics, MRZ/licence encoding.
5. **Resolve** — build canonical `ApplicantProfile` (§2) and comparison matrix.
6. **Cross-doc checks** — rule functions (§4) → `Signal` objects with evidence refs.
7. **Org-scope dedupe** — fingerprints vs org index (§3.11), consent-gated.
8. **Aggregate** — points → band, family caps, abstentions listed (§5.4).
9. **Present** — evidence file: each signal shows both sides, page crops (bbox), rule text, rule version, and
   "what to ask the applicant". Fixed disclaimer.
10. **Review feedback** — reviewer marks each signal "explained / confirmed issue / extraction error" (§6.6).
11. **Retention** — scheduled deletion of images and extracted data; keep only the audit log + rule version +
    signal IDs (no PII) for compliance and metrics.

### 5.2 Deposit-matching algorithm (sketch)

```python
from datetime import date, timedelta
from decimal import Decimal
from itertools import combinations

AMT_TOL = Decimal("1.00")
DATE_BEFORE, DATE_AFTER = 3, 3          # business days

def bdays_between(a: date, b: date) -> int:
    """Signed business-day distance (holidays from an Ontario/federal calendar)."""
    ...

def candidate_credits(txns, pay_date):
    return [t for t in txns if t.direction == "credit"
            and -DATE_BEFORE <= bdays_between(pay_date, t.posted) <= DATE_AFTER]

def match_payslip(stub, txns, statement_period, employer_aliases):
    # 1. Abstain if the pay date is outside the statement window or inputs are weak.
    if stub.net is None or stub.pay_date is None or min(stub.net.conf, stub.pay_date.conf) < MIN_CONF:
        return MatchResult("abstain", reason="net pay or pay date not read reliably")
    if not (statement_period.start <= stub.pay_date.value <= statement_period.end):
        return MatchResult("abstain", reason="pay date outside the statement period")

    cands = candidate_credits(txns, stub.pay_date.value)
    # 2. Single-credit match, best by (amount diff, date distance, descriptor agreement).
    singles = [(abs(t.amount - stub.net.value), abs(bdays_between(stub.pay_date.value, t.posted)), t)
               for t in cands if abs(t.amount - stub.net.value) <= AMT_TOL]
    if singles:
        _, _, t = min(singles, key=lambda x: (x[0], x[1]))
        return MatchResult("matched", txns=[t],
                           descriptor=compare_orgs(stub.employer.value, t.descriptor, employer_aliases))
    # 3. Split deposit: two credits on the same day summing to net.
    for a, b in combinations(cands, 2):
        if a.posted == b.posted and abs(a.amount + b.amount - stub.net.value) <= AMT_TOL:
            return MatchResult("matched_split", txns=[a, b],
                               descriptor=compare_orgs(stub.employer.value, a.descriptor, employer_aliases))
    # 4. No match: report nearest credits as evidence, never conclude.
    nearest = sorted(cands, key=lambda t: abs(t.amount - stub.net.value))[:3]
    return MatchResult("not_found", nearest=nearest)

def cadence_ok(credits, freq):
    """credits: matched or payroll-like credits from one payer, sorted by date."""
    gaps = [(b.posted - a.posted).days for a, b in zip(credits, credits[1:])]
    lo, hi = {"weekly": (6, 8), "biweekly": (12, 16), "semimonthly": (13, 18), "monthly": (28, 33)}[freq]
    return all(lo <= g <= hi for g in gaps) if gaps else None   # None = abstain

def deposit_signals(stubs, statements, aliases):
    results = [match_payslip(s, st.txns, st.period, aliases) for s in stubs for st in statements
               if st.covers(s.pay_date)]
    in_window = [r for r in results if r.status != "abstain"]
    if not in_window:
        return []                                                   # nothing comparable: no signal
    out = []
    missing = [r for r in in_window if r.status == "not_found"]
    if missing and len(missing) == len(in_window):
        out.append(Signal.make("X-PAY-01", points=3, evidence=missing))
    conflicts = [r for r in in_window if r.status.startswith("matched") and r.descriptor == Agree.CONFLICT]
    if conflicts:
        out.append(Signal.make("X-PAY-02", points=2, evidence=conflicts))
    return out
```

Design notes: firing X-PAY-01 only when **all** in-window stubs are unmatched (as `risk.js` does today with
`!nets.some(...)`) trades recall for precision — a deliberate choice for a no-auto-decision product. A partial-miss
variant can be informational. Use `Decimal` for money. Holiday calendar: federal + Ontario statutory holidays.

### 5.3 Data model (Pydantic v2 sketch)

```python
from datetime import date, datetime
from decimal import Decimal
from enum import Enum
from typing import Literal
from pydantic import BaseModel, Field

class DocType(str, Enum):
    passport = "passport"; dl = "dl"; payslip = "payslip"; letter = "letter"; bank = "bank"
    credit = "credit"; noa = "noa"; t4 = "t4"; lease = "lease"; other = "other"

class BBox(BaseModel):
    page: int; x0: float; y0: float; x1: float; y1: float      # PDF points or normalised 0..1

class Provenance(BaseModel):
    document_id: str
    bbox: BBox | None = None
    extractor: str                       # "mrz@1.2", "pdfplumber@0.11+rules@2026-12", "llm:<model>@<date>"
    raw_text: str | None = None          # exact source span, for display
    confidence: float = Field(ge=0, le=1)

class ExtractedField(BaseModel):
    name: str                            # "net_pay", "dob", "employer_name", ...
    value: str | Decimal | date | None
    normalized: str | None = None
    provenance: Provenance

class Document(BaseModel):
    id: str
    application_id: str
    type: DocType
    type_confidence: float
    issuer: str | None = None            # "RBC", "ADP", "CRA", ...
    sha256: str
    pdf_meta: dict[str, str] = {}        # producer, creator, dates, font subsets, xmp ids
    period_start: date | None = None
    period_end: date | None = None
    fields: list[ExtractedField] = []
    received_at: datetime

class Observation(BaseModel):            # one attribute value seen in one place
    attribute: Literal["name", "dob", "address", "employer", "account", "income", "phone", "email"]
    field: ExtractedField
    as_of: date | None = None

class Entity(BaseModel):                 # canonical applicant (or employer) after resolution
    id: str
    kind: Literal["applicant", "employer", "account"]
    canonical: dict[str, str]            # display values chosen from anchor docs
    observations: list[Observation]
    comparisons: list["Comparison"] = []

class Comparison(BaseModel):
    attribute: str
    left: ExtractedField
    right: ExtractedField
    level: int                           # Agree enum value
    reasons: list[str] = []

class EvidenceRef(BaseModel):
    document_id: str
    field_name: str | None = None
    bbox: BBox | None = None
    excerpt: str | None = None

class Signal(BaseModel):
    id: str                              # "X-PAY-01"
    family: Literal["ID", "ADDR", "PAY", "YTD", "INC", "EMP", "DATE", "META", "DUP", "DOC"]
    rule_version: str                    # "X-PAY-01@2026-12.1"
    status: Literal["fired", "abstained", "passed"]
    points: int
    title: str                           # plain-language, "things to verify"
    explanation: str
    ask_applicant: str                   # suggested question for the reviewer
    evidence: list[EvidenceRef]
    abstain_reason: str | None = None

class Assessment(BaseModel):
    application_id: str
    ruleset_version: str                 # e.g. "2026-12.1", pinned per application
    extractor_versions: dict[str, str]
    signals: list[Signal]
    score: int
    band: Literal["none", "low", "medium", "high"]
    disclaimer: str = "Automated signals for review. Not a determination of authenticity."
    created_at: datetime
```

Recording `passed` and `abstained` signals (not only `fired`) is what makes the evidence file defensible: the
reviewer (and an auditor) can see that the same checks ran for every applicant, and which could not run and why.

### 5.4 Rule engine vs ML vs LLM-as-judge

| Approach | Role in LEASE | Why |
|---|---|---|
| **Deterministic rules** (pure functions, versioned) | **Produce every signal and every point** | Reproducible (same input + ruleset version = same output), explainable to the applicant and the LTB/HRTO, testable with fixtures, same for every applicant (Ontario hard rule). Mirrors current `risk.js` design. |
| **ML models** (classifiers, layout embeddings, tamper localisation like DocTamper-trained models) | Inputs to rules: doc type, field extraction, tamper heatmap → a per-doc signal with a calibrated threshold | Useful for perception; not for the decision layer. Must be versioned like rules. DocTamper (CVPR 2023, https://openaccess.thecvf.com/content/CVPR2023/html/Qu_Towards_Robust_Tampered_Text_Detection_in_Document_Image_New_Dataset_CVPR_2023_paper.html) is a public tamper-localisation benchmark [H]. |
| **LLM** (vision or text) | (a) fallback extractor with provenance flagged; (b) *explanation drafting* from already-computed signals; (c) offline QA of rules | LLMs are non-deterministic, prompt-sensitive, and can hallucinate a "mismatch". Research finds multimodal LLMs unreliable at detecting document manipulation (https://arxiv.org/html/2508.11021v1) [M]. An LLM must never assign points or decide "fraud"; if used to normalise employer aliases, cache its output as data (versioned alias table) reviewed by a human. |

### 5.5 Missing / low-confidence fields: abstain, don't penalise
- Every rule declares required inputs and a minimum confidence. If unmet → `status="abstained"`, `points=0`, and an
  abstain reason ("NOA not provided", "net pay unreadable on page 1").
- Missing *documents* are a completeness issue handled by the fixed document checklist, not by fraud points
  (otherwise applicants without a T4 — self-employed, benefit recipients, newcomers — get penalised; see §7).
- Two-stage threshold: extraction confidence < 0.5 → abstain; 0.5–0.8 → rule may fire but evidence is labelled
  "low-confidence read: check the image" and points are halved (round down); ≥0.8 → normal.
- Reviewer can correct an extracted value → rules re-run → new assessment version (old one kept in audit log).

### 5.6 Aggregation into bands (no auto-decision)

```python
FAMILY_CAP = 10
BANDS = [(8, "high"), (3, "medium"), (0, "low")]      # same thresholds as js/risk.js bandFor()

def aggregate(signals: list[Signal], ruleset_version: str) -> Assessment:
    fired = [s for s in signals if s.status == "fired"]
    by_family: dict[str, int] = {}
    for s in fired:
        by_family[s.family] = by_family.get(s.family, 0) + s.points
    score = sum(min(v, FAMILY_CAP) for v in by_family.values())
    assessed = any(s.status != "abstained" for s in signals)
    band = "none" if not assessed else next(b for t, b in BANDS if score >= t)
    return Assessment(
        application_id=..., ruleset_version=ruleset_version, extractor_versions=...,
        signals=sorted(signals, key=lambda s: (s.status != "fired", -s.points)),
        score=score, band=band, created_at=...)
```

- Points are additive and fixed per rule (no learned weights) → the band can be explained by listing signals.
- Band words: "low / medium / high — signals to verify", never "fraud score", "pass/fail", or "recommend reject".
- UI never sorts or filters a listing's applicants by band (prevents de facto auto-decisions); customer sees band
  inside each file.
- Optional later: likelihood-ratio weights per signal estimated from reviewer outcomes (§6.6) — still fixed per
  ruleset version, published, and reviewed for disparate impact before release.

### 5.7 Versioning and reproducibility
- `ruleset_version` (date-based, e.g., `2026-12.1`) + per-rule semantic versions; stored on every assessment.
- Rules as pure functions over the immutable `Document`/`ExtractedField` set; tolerances in a versioned config file.
- Golden fixture suite (synthetic packages) with expected signal sets; CI fails if a rule change alters outputs
  without a version bump. The repo already does this for `risk.js` (`tests/risk.test.js`, `RISK_VERSION`).
- Re-assessment of an old application uses its pinned ruleset unless the customer explicitly re-runs.

### 5.8 Explainability (evidence file)
Each fired signal shows: title in plain language; the two (or more) conflicting values side by side with page crops;
the rule in one sentence with its tolerance ("we look for the payslip's net pay within $1 and 3 business days in the
bank statement"); common innocent explanations; a suggested question for the applicant; rule version; official
source link where one exists (CRA rate pages, ICAO 9303). Applicant-facing: under PIPEDA access rights the applicant
may request their information — the same explanations work for them.

---

## 6. Evaluation methodology

1. **Synthetic genuine packages** — generator producing consistent persona packages (ID, 2–6 stubs with coherent
   YTD/CPP/EI, letter, bank statements with matching deposits + noise transactions, NOA/T4 with correct line
   arithmetic, lease, credit report). Vary: name forms (nicknames, accents, hyphens, transliterations, order),
   pay frequency, split deposits, payroll-provider descriptors, joint accounts, address moves, newcomers (no NOA,
   new bureau file), benefit income (ODSP/OW/CCB/EI deposits), self-employment, multiple jobs. This set measures
   **false-positive rate per signal and per subgroup**.
2. **Tamper operators** applied to genuine packages, each labelled with the signal(s) that *should* fire:
   edit net pay on one stub; change employer name on letter; swap DOB on DL; increment YTD incorrectly; copy stub
   and change dates only; produce bank statement in Word; re-use one payslip template across 5 personas; change
   address on lease; mismatched T4/NOA year. Measures **recall per signal**.
3. **Public datasets** for the per-doc forensic layer: DocTamper (170k images), Find it again (988 receipts),
   newer AI-inpainting benchmarks (AIForge-Doc, reported in 2026 preprints — UNVERIFIED) [M]. Note a 2026 benchmark
   finding that synthetic *tabular* generators fail to preserve multi-account/shared-attribute patterns
   (https://arxiv.org/pdf/2604.13125) → generate cross-application fraud rings explicitly, not by sampling marginals.
4. **Metrics:** per-signal precision/recall/abstain-rate; band-level confusion vs ground truth; reviewer time; and
   **subgroup FPR parity** (newcomers, benefit recipients, self-employed, non-Latin names, French names) —
   any signal with materially higher FPR in a subgroup is fixed or downgraded to informational.
5. **Shadow mode** on real (consented) traffic before points count: compute signals, show nothing, collect
   reviewer outcomes.
6. **Human review feedback loop:** reviewer labels per fired signal — `explained (innocent)`, `confirmed issue`,
   `extraction error`, `not checked`. Weekly dashboard of empirical precision per rule version; rules below a
   precision floor (e.g., 50% "confirmed" among resolved) get tolerance changes or demotion to informational in the
   next ruleset version. Labels are aggregates without PII, retained beyond document deletion.
7. **Adversarial review:** fraud kits adapt (Snappt's AI-generated document growth). Quarterly red-team package
   set; track which tamper operators no signal catches.

---

## 7. Fairness and compliance guardrails

| Risk | Guardrail | Source | Conf. |
|---|---|---|---|
| Income source as a proxy for "receipt of public assistance" (Code ground in housing: OW, ODSP, OAS, EI, OSAP…) | Deposits from government programs are **income streams like any other**: never a signal, never lower points, never "unverified income". Deposit matching only checks *documented* streams against *documented* deposits. | OHRC, https://www.ohrc.on.ca/en/your-rights/code-grounds/receipt-public-assistance | H |
| Non-T4 income (self-employed, gig, contract, pension, support payments, student funding) | No signal for "no payslip/T4". Missing T4/NOA = completeness, not fraud. Self-employed business name containing applicant's name = info only. | OHRC rental housing policy, https://www.ohrc.on.ca/en/policy-human-rights-and-rental-housing | H |
| Newcomers / no Canadian credit or rental history | Thin/new bureau file, no NOA, foreign IDs, foreign employment letters → abstain or info only. OHRC tenant guidance: lack of rental/credit history should not count against you. | https://www3.ohrc.on.ca/sites/default/files/Human%20rights%20for%20TENANTS_English_accessible_1.pdf ; HRLSC FAQ https://hrlsc.on.ca/faq/housing/ | H |
| Income ratio / income alone | No signal compares income to rent. Income-related signals are about **consistency between documents**, not amount. O. Reg. 290/98: income info only together with credit references, rental history, credit checks; Kearney v. Bramalea: minimum income/ratio criteria discriminatory. | OHRC policy §IV, https://www.ohrc.on.ca/en/policy-human-rights-and-rental-housing/iv-social-and-economic-status | H |
| Name-based disparate impact (non-Latin, transliterated, multi-part, French names) | Transliteration/order/nickname-aware comparator; cap at PARTIAL; subgroup FPR testing; never use name origin as a feature. | Name-matching literature (§2.2) | M |
| Address/FSA as a proxy (neighbourhood → race/income) | Addresses used only for *consistency between the applicant's own documents*, never as features of risk. No geodemographic enrichment. | Reasoned from Code grounds | M |
| Age (young applicants have short histories), family status (spouse's documents) | Short histories → abstain; joint accounts/spouse docs → compatible. | Reasoned | M |
| Same rules for everyone | One ruleset per listing, pinned version, all applicants; audit log records version and which rules ran/abstained. | CONTEXT.md hard rules | H |
| Privacy: cross-applicant matching | Org-scope only, hashes only, consent purpose named, expiry with retention; no cross-customer network without legal review. OPC/BC OIPC joint investigation into a tenant-screening company (2024). | https://www.priv.gc.ca/en/privacy-topics/landlords-and-tenants/privacy-in-the-landlord-and-tenant-relationship/ | M |
| Automated decisions | No accept/reject; bands are "signals to verify"; fixed disclaimer; reviewer must record a reason for any decision outside the tool. | CONTEXT.md | H |

---

## 8. Mapping to existing LEASE code

| Today (`js/risk.js`, `js/extract.js`) | Upgrade path |
|---|---|
| `nameMatch` (token prefix, match/partial/mismatch) vs application name per doc | Anchor-based resolver with 6 agreement levels; ID-vs-ID comparisons (X-ID-01..03) |
| `orgSame` (one shared distinctive token) letter vs first paystub | `compare_orgs` with suffix stripping, payroll-provider abstain, alias table; all employer-bearing docs (X-EMP-01) |
| `net_not_deposited` (±3% amount, no date window) | Date-windowed, ±$1, split deposits, statement-window abstain, descriptor check (X-PAY-01/02/03) |
| `salary_gap` (>20%) | Keep as X-INC-01; add X-INC-02 T4↔NOA arithmetic |
| `credit_old` | Move to completeness (X-DATE-01) |
| Per-doc metadata tiers | Add cross-doc producer/font fingerprints (X-META-01/02) |
| — | YTD progression (X-YTD-*), date coherence (X-DATE-02/03), org-scope dedupe (X-DUP-*) |
| `RISK_VERSION`, fixed points, band thresholds | Keep; add per-rule versions, family caps, explicit `abstained`/`passed` records |

---

## 9. Open questions

1. Ontario DL number month-field encoding — confirm with MTO/ServiceOntario before X-ID-03 uses it. (UNVERIFIED)
2. Does TransUnion Canada's consumer disclosure include previous addresses and employer "since" dates in a
   parseable layout? Equifax guide says fields may be unpopulated.
3. Legal review: is org-scope document fingerprint matching across applicants covered by the consent wording,
   and what retention applies to hashes? Cross-customer network: likely needs a separate PIA.
4. Should LEASE offer a direct-source path (bank-data aggregator in Canada, e.g., Flinks/Inverite; payroll
   connections) as an applicant *option*? Must stay optional and not disadvantage those who decline (same
   criteria rule).
5. Tolerances (±$1, ±3 business days, 20%) need calibration on real Canadian bank exports; statement formats of
   the Big Five + Desjardins + Tangerine/Simplii/EQ descriptor conventions were **not** found publicly.
6. Holiday calendar source and handling of bank posting cut-offs.
7. Precision floors and the governance process for demoting rules — who signs off a ruleset release?

## 10. Sources (accessed 2026-12-13)
- Snappt 2026 Multifamily Fraud Report (press): https://www.businesswire.com/news/home/20260203801107/en
- Multifamily Executive: https://www.multifamilyexecutive.com/technology/fraud-persists-across-multifamily-ai-fueled-schemes-evolve
- Snappt income verification: https://snappt.com/income-verification ; https://snappt.com/blog/income-verification/
- Ocrolus Detect docs: https://docs.ocrolus.com/docs/detect ; guide: https://www.ocrolus.com/how-to-spot-fraud-comprehensive-guide
- Inscribe: https://www.inscribe.ai/solution-explorer/paystub-checker ; https://www.inscribe.ai/fraud-detection/inscribe-vs-ocrolus
- Plaid Document Income: https://plaid.com/docs/income/document-income ; https://plaid.com/blog/income-automation-anti-fraud/
- Argyle verification waterfalls: https://www.argyle.com/blog/verification-waterfalls-for-tenant-screening
- Freddie Mac, True Lies – Suspiciously Similar Paystubs: https://sf.freddiemac.com/articles/news/true-lies-suspiciously-similar-paystubs
- Fannie Mae mortgage fraud prevention: https://singlefamily.fanniemae.com/mortgage-fraud-prevention ; Selling Guide A3-4-03: https://selling-guide.fanniemae.com/sel/a3-4-03/preventing-detecting-and-reporting-mortgage-fraud ; income/employment verification best practices: https://singlefamily.fanniemae.com/media/23906/display
- FSRA guidance: https://www.fsrao.ca/industry/mortgage-brokering/regulatory-framework/guidance-mortgage-brokering/final-guidance-detecting-and-preventing-mortgage-fraud
- OSFI B-20: https://www.osfi-bsif.gc.ca/en/guidance/guidance-library/residential-mortgage-underwriting-practices-procedures-guideline-2017
- CRA total income guide (lines 10100/15000, T4 box 14): https://www.canada.ca/en/revenue-agency/services/forms-publications/tax-packages-years/archived-general-income-tax-benefit-package-2021/5000-g/income-tax-benefit-guide-total-income.html
- Canada Post postal codes: https://www.canadapost-postescanada.ca/cpc/en/support/articles/addressing-guidelines/postal-codes.page ; StatCan: https://www150.statcan.gc.ca/n1/pub/92-195-x/2011001/other-autre/pc-cp/pc-cp-eng.htm
- AGCO checking ID (Ontario DL number): https://www.agco.ca/en/alcohol/tips-checking-id ; Sonnet (secondary): https://www.sonnet.ca/faqs/quoting/correct-way-to-enter-drivers-licence-information
- Equifax Canada consumer credit report guide: https://assets.equifax.com/assets/canada/english/consumer_credit_report_user_guide.pdf
- Institution numbers (Manulife): https://www.manulife.ca/personal/support/group-plans/group-benefits/direct-deposit.html
- OpenSanctions on name matching: https://www.opensanctions.org/articles/2025-06-24-name-matching
- Oracle Customer Screening matching guide: https://docs.oracle.com/en/industries/financial-services/ofs-analytical-applications/customer-screening-cloud/25.11.01/csmat/matching-guide.pdf
- Splink term-frequency adjustments: https://moj-analytical-services.github.io/splink/topic_guides/comparisons/term-frequency.html
- Nicknames dataset: https://github.com/carltonnorthern/nicknames
- PDQ/pHash (Dalins & Wilson): https://arxiv.org/abs/1912.07745 ; RVL-CDIP audit (preprint, UNVERIFIED): https://arxiv.org/pdf/2610.32126
- Graph clustering for fraud: https://arxiv.org/html/2512.19061v1 ; Neo4j synthetic identity: https://neo4j.com/developer/industry-use-cases/finserv/retail-banking/synthetic-identity-fraud/
- Synthetic tabular generators vs fraud patterns: https://arxiv.org/pdf/2604.13125
- DocTamper (CVPR 2023): https://openaccess.thecvf.com/content/CVPR2023/html/Qu_Towards_Robust_Tampered_Text_Detection_in_Document_Image_New_Dataset_CVPR_2023_paper.html
- Find it again (ICDAR 2023): https://l3i.univ-larochelle.fr/app/uploads/sites/12/2024/05/ICDAR_2023_Find_it_again.pdf
- Multimodal LLMs and document manipulation: https://arxiv.org/html/2508.11021v1
- OHRC receipt of public assistance: https://www.ohrc.on.ca/en/your-rights/code-grounds/receipt-public-assistance
- OHRC Policy on human rights and rental housing: https://www.ohrc.on.ca/en/policy-human-rights-and-rental-housing ; §IV: https://www.ohrc.on.ca/en/policy-human-rights-and-rental-housing/iv-social-and-economic-status
- OHRC tenants brochure: https://www3.ohrc.on.ca/sites/default/files/Human%20rights%20for%20TENANTS_English_accessible_1.pdf ; HRLSC FAQ: https://hrlsc.on.ca/faq/housing/
- OPC landlords and tenants: https://www.priv.gc.ca/en/privacy-topics/landlords-and-tenants/privacy-in-the-landlord-and-tenant-relationship/
