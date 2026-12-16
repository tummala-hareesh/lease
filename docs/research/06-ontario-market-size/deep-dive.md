# 06 — Ontario rental market size and how hard it is to scale LEASE Intake

Deep dive. Sources accessed **2026-12-13**. Not legal advice. No real applicant data was used.

**How to read this document**

- **[S]** = sourced figure, taken directly from the cited URL.
- **[D]** = derived arithmetic on sourced figures. The formula is shown.
- **[E]** = estimate or assumption by the author. Unverified. Treat it as an input to change, not a fact.
- **Confidence** in each section is High, Medium or Low.

Main primary source: the **CMHC Rental Market Survey (RMS) 2026 data tables**, survey month October 2026,
published December 2026. They cover private ("privately initiated") row and apartment structures with 3 or more
units in centres of 10,000 or more people. They also include the Condominium Apartment Survey (CAS) for 17 CMAs.
Social and community housing is **not** in the RMS universe.

| Short name | URL |
|---|---|
| CMHC 2026 RMR landing page | https://www.cmhc-schl.gc.ca/professionals/housing-markets-data-and-research/market-reports/rental-market-reports-major-centres |
| CMHC 2026 Ontario tables (xlsx) | https://assets.cmhc-schl.gc.ca/sites/cmhc/professional/housing-markets-data-and-research/housing-data-tables/rental-market/rental-market-report-data-tables/2026/rmr-ontario-2026-en.xlsx |
| CMHC 2026 Canada tables (xlsx) | https://assets.cmhc-schl.gc.ca/sites/cmhc/professional/housing-markets-data-and-research/housing-data-tables/rental-market/rental-market-report-data-tables/2026/rmr-canada-2026-en.xlsx |
| CMHC 2026 Toronto tables (xlsx) | https://assets.cmhc-schl.gc.ca/sites/cmhc/professional/housing-markets-data-and-research/housing-data-tables/rental-market/rental-market-report-data-tables/2026/rmr-toronto-2026-en.xlsx |
| CMHC 2026 BC / Alberta / Québec tables | same folder: `rmr-british-columbia-2026-en.xlsx`, `rmr-alberta-2026-en.xlsx`, `rmr-quebec-2026-en.xlsx` |
| CMHC Fall 2025 Rental Market Report (PDF) | https://eppd1strscr01.blob.core.windows.net/cmhcprdcontainer/sf/project/archive/housing_markets/rentalmarketreportcanadaandselectedmarkets/rental-market-report-2025-fall-en.pdf |

---

## 1. Rental stock in Ontario

### 1.1 Renter households (Census 2021)

| Metric | Value | Tag | Source |
|---|---|---|---|
| Canada renter households, 2021 | 5.0 million (33.1% of households) | [S] | https://www150.statcan.gc.ca/n1/daily-quotidien/220921/dq220921b-eng.htm |
| Ontario homeownership rate, 2021 | 68.4%, so about 31.6% renters | [S]/[D] | same |
| Ontario renter-household growth, 2011–2021 | +24.1% | [S] | same |
| Ontario tenant households, 2021 (non-farm, non-reserve) | 1,722,000 (owners 3,718,255; total 5,440,255) | [S] (compiled from StatCan) | https://npi.communityaccounts.ca/table.asp?_=0bfAjIydpaWrnbSTh5-FvJufwLWomcHJuI2vxpKjl9HBkaPNy7.UtJTQm7h9ho9dcLOUvrCPwm3B0s6rXw__ |
| City of Toronto renter households, 2021 | 557,970 of 1,160,890 (48%) | [S] | https://www12.statcan.gc.ca/census-recensement/2021/dp-pd/prof/details/page.cfm?LANG=E&GENDERlist=1%2C2%2C3&STATISTIClist=1%2C4&DGUIDlist=2021A00033520&HEADERlist=20&SearchText=toronto |
| City of Toronto renters in subsidized housing | 79,280 (14%) | [S] | https://www.toronto.ca/wp-content/uploads/2022/09/8e3a-CityPlanning-2021-Census-Backgrounder-Housing-Indigenous-Peoples.pdf |
| Ontario renters in subsidized housing, 2016 | 15.0% | [S] (via search summary of an ontario.ca fact sheet; not opened directly) | https://www.ontario.ca/document/2016-census-highlights/fact-sheet-11-housing-and-shelter-costs |
| Canada condos rented, 2021 | 840,045 (37.4% of condos) | [S] | https://www150.statcan.gc.ca/n1/daily-quotidien/220921/dq220921b-eng.htm |
| Canada "recent renter" households (moved in the year before May 2021) | 7.0% of all private households | [S] | https://www12.statcan.gc.ca/census-recensement/2021/as-sa/98-200-X/2021016/98-200-x2021016-eng.cfm |
| **Ontario renter households, 2026 (estimate)** | **about 1.90 M** (range 1.85–1.95 M) | [E] | 1.722 M × (1.022)^5. The 2011–21 growth rate of about 2.2%/yr is assumed to continue; slower immigration since 2024 points to the low end. |

Note: the StatCan census profile pages and StatCan "Daily" articles block automated fetching (bot check). One
cross-check search result showed a renter count of 1,724,970 from the Census Profile CSV. The difference from
1,722,000 is probably a difference in universe. **Confidence: High** for 2021. **Medium** for the 2026 projection.

### 1.2 Purpose-built private rental universe (CMHC RMS, October 2026)

| Geography | Units, Oct 2025 | Units, Oct 2026 | Vacancy 2026 (row+apt) | Turnover 2025 → 2026 | Avg 2-bed rent 2026 (apt) | Tag |
|---|---|---|---|---|---|---|
| **Ontario, centres 10k+** | 754,038 | **773,210** | 3.9% | 11.0% → **14.2%** | $1,865 | [S] |
| Ontario CMAs only | 695,423 | 714,285 | 3.9% | 11.0% → 14.3% | — | [S] |
| Toronto CMA | 343,539 | 348,368 | 3.5% (apt 3.6%) | 8.6% → 12.8% | $2,046 | [S] |
| Ottawa (Ont. part) | 89,170 | 94,443 | 3.7% | 14.7% → 18.8% | $2,040 | [S] |
| London | 53,617 | 56,904 | 6.0% | 14.4% → 18.4% | $1,736 | [S] |
| Hamilton | 47,799 | 48,729 | 4.6% | 12.8% → 10.1% | $1,684 | [S] |
| Kitchener–Cambridge–Waterloo | 42,911 | 45,200 | 4.5% | 15.7% → 18.0% | $1,862 | [S] |
| Windsor | 19,883 | 20,386 | 5.7% | 11.9% → 16.0% | $1,500 | [S] |
| St. Catharines–Niagara | 17,078 | 17,460 | 5.0% | 12.5% → 12.6% | $1,603 | [S] |
| Kingston | 16,035 | 16,374 | 2.0% | 17.5% → 19.6% | $1,817 | [S] |
| Oshawa | 13,551 | 13,798 | 3.2% | 5.0% → 11.5% | $1,809 | [S] |
| Greater Sudbury | 13,396 | 13,366 | 1.5% | 6.5% → 10.2% | $1,678 | [S] |
| Guelph | 8,851 | 8,952 | 2.7% | 14.3% → 14.5% | $1,871 | [S] |
| Barrie | 4,431 | 4,702 | 5.6% | 11.9% → 17.6% | $1,888 | [S] |

Where the figures come from:

- Universe: Ontario Table 3.1.3. Vacancy: Table 3.1.1. Turnover: Table 3.1.6. All in the Ontario 2026 xlsx.
- 2-bedroom rents: Canada Table 1.0.

Context from the same release:

- National purpose-built vacancy was 4.2% in 2026 (3.1% in 2025), "highest since the late 1990s". National
  turnover was 16.5% (12.8% in 2025). Source: CMHC 2026 RMR landing page.
- In 2025, GTA turnover moved "off its record low of 6.4% to 8.5%". CMHC also reported that 75% of structures
  completed since 2022 offered at least one incentive, most often 1–2 months free. Source: CMHC Fall 2025 RMR PDF,
  pp. 37–38.
- Urbanation counted 2025 GTHA purpose-built rental starts of 9,821 and completions of 6,379. Of those completions,
  59% were still available at year-end. Source: https://www.urbanation.ca/news/gtha-rental-projects-forge-ahead-q3-despite-declining-rents
  (figures from a search summary of Urbanation releases).

**Confidence: High.** These are official CMHC tables.

### 1.3 Condo rentals (CMHC Condominium Apartment Survey, October 2026)

| CMA | Condo universe | Rented condo units | % rented | Condo vacancy | Tag |
|---|---|---|---|---|---|
| Toronto CMA | 548,042 | **230,044** | 42.0% | 1.1% | [S] |
| (Toronto GTA definition) | 564,910 | 235,337 | 41.7% | 1.1% | [S] |
| Ottawa (Ont. part) | 39,083 | 12,388 | 31.7% | 0.9% | [S] |
| Hamilton | 24,039 | 8,142 | 33.9% | 1.1% | [S] |
| Kitchener–Cambridge–Waterloo | 18,805 | 7,408 | 39.4% | 0.4% | [S] |
| London | 8,703 | 3,422 | 39.3% | 0.4% | [S] |
| **Ontario, 5 surveyed CMAs** | — | **261,404** | — | — | [D] sum of the five rows |
| Canada, 17 surveyed CMAs | — | 525,944 | 35.2% | 2.1% | [S] |

Sources: Toronto Table 4.3.1 and Canada Table 4.2 (2026 xlsx).

Condos outside these 5 CMAs (Barrie, Oshawa, Niagara, Kingston, etc.) are not surveyed. They fall into the
"other secondary" bucket below.

**Investor and landlord ownership** (StatCan Canadian Housing Statistics Program; quoted via search summaries
because StatCan pages block automated fetch):

| Metric | Value | Tag | Source |
|---|---|---|---|
| Ontario condo apartments used as investments, 2020 | 41.9% (highest province) | [S] | https://www.statcan.gc.ca/o1/en/node/2881 |
| Ontario owners holding 3+ properties | 2.9% of owners | [S] | same |
| Share of Ontario rental-property value held by small individual investors (≤5 properties), 2022 | 52.6% | [S] | https://www150.statcan.gc.ca/n1/pub/46-28-0001/2026001/article/00003-eng.htm |
| Share held by institutional investors, 2022 | 23.6% of Ontario rental value; 0.4% of the house stock | [S] | same; https://www.theglobeandmail.com/business/article-small-individual-investors-own-about-10-per-cent-of-housing-stock-in/ |
| Ontario T1 returns reporting net rental income, 2021 tax year | about 715,820 | [S]/needs check (column header not confirmed) | https://www.canada.ca/content/dam/cra-arc/prog-policy/stats/t1-final-stats/2021-tax-year/table3_on.pdf |

**What this means:** roughly half of Ontario rental value sits with small individual landlords, and the number of
individual landlords is in the hundreds of thousands. This is the fragmentation problem covered in §5.

### 1.4 Ontario rental stock split (2026)

| Segment | Units / households | Tag | How derived |
|---|---|---|---|
| Purpose-built private (RMS, centres 10k+) | **773,210** | [S] | CMHC Ontario Table 3.1.3 |
| Condo rentals (5 surveyed CMAs) | **261,404** | [S]/[D] | §1.3 |
| Social / community housing (RGI, non-profit, co-op) | **about 250,000–285,000** | [E] | Ontario says community housing is more than 20% of purpose-built rental stock (https://www.ontario.ca/document/ontarios-third-action-plan-under-national-housing-strategy-2025-2028/ontarios-context); 15% × 1.9 M = 285k |
| Other secondary market (rented houses, semis, basement / ADUs, duplexes, small buildings under 3 units, condos outside surveyed CMAs, smaller towns) | **about 580,000–620,000** | [E] | residual: 1.90 M − 773k − 261k − 250–285k |
| **Total renter households** | **about 1.90 M** | [E] | §1.1 |

**Read:** about 40% of Ontario renters are in purpose-built private buildings, about 14% in surveyed condos, about
13–15% in social housing and about 31% in other secondary units. **Confidence: Medium.** The residual carries every
error from the other rows.

---

## 2. Turnover, new tenancies and applications per year

### 2.1 New tenancies per year (Ontario, 2026)

| Segment | Stock | Annual turnover assumption | New tenancies/yr | Tag |
|---|---|---|---|---|
| Purpose-built private | 773,210 | 14.2% (2026) — low 11.0% (2025) | **109,800** (low 85,100) | [S]×[S] = [D] |
| Condo rentals (5 CMAs) | 261,404 | 25%–33%; base 30% | **78,400** (65k–86k) | [D]/[E]: TRREB recorded **71,236** GTA condo-apartment leases in 2025, about 33% of the 217,727 GTA rented condos in Oct 2025. That figure includes newly completed units, so 30% is used for the steady state. |
| Other secondary | about 600,000 | 12%–20%; base 16% | **96,000** (72k–120k) | [E] |
| Social / community | about 265,000 | — | excluded | allocation runs through centralized waitlists; the landlord does not screen applicants |
| **Total private new tenancies** | | | **low 220k / base 285k / high 340k** | [D]/[E] |

Sources:

- TRREB-based condo lease counts: Q1 2025 14,797; Q2 20,417; Q3 22,491; Q4 13,687. Valery Research's full-year
  2025 total is 71,236. Sources: https://trreb.ca/wp-content/files/market-stats/rental-reports/rental_report_Q1-2025.pdf ;
  https://trreb.ca/market-news/rental-market-report ;
  https://valery.ca/research/gta-rental-market-report-november-2026/ (third party, built on TRREB MLS data).
- TRREB Q2 2026: 21,251 condo leases, +4.2% y/y. Source: https://public.trreb.ca/market-data/rental-market-report/

Cross-check: nationally, 7.0% of all households were "recent renters" in 2021 [S], which is about 21% of renter
households [D]. Applied to 1.9 M Ontario renters, that gives about 400k moves. The 285k base is lower because it
excludes social housing and Ontario turnover is below the national level (14.2% vs 16.5% for purpose-built in 2026).
**Confidence: Medium.**

### 2.2 Applicants per vacancy (key assumption)

No Canadian source publishes applications per listing. One review of available sources says no US or Canadian body
publishes inquiries per listing (https://www.lethub.co/blog/rental-inquiry-volume-per-listing). Available signals:

- **Hot-market anecdote (2022–2024):** "10 to 20 applications for a single unit within 48 hours" in Toronto and
  Vancouver. This is uncited blog content [S, weak]: https://www.tenantpay.com/blog/make-rental-application-stand-out-canada
- **UK benchmark:** Rightmove reports an average of 10 enquiries per rental listing (Q2 2026), against 22 at the
  2022 peak and 5 before the pandemic. These are enquiries, not applications. Cited via lethub, above.
- **The 2025–2026 Ontario market is soft:**
  - Ontario vacancy rose to 3.9% and turnover to 14.2% [S].
  - Toronto turnover rents fell 2.5% in 2025 [S] and a further 4% in 2026 [S, CMHC 2026 page].
  - TRREB Q2 2026 condo listings (27,844) were higher than leases [S].
  - Incentives of "several months of free rent" were reported [S]: https://www.cmhc-schl.gc.ca/observer/2026/2026-mid-year-rental-market-update
- **Fraud raises volume per lease.** One Toronto property manager flagged 90 of 175 applications in 6 months (prior
  research, CONTEXT.md). Rejected applicants keep applying elsewhere.

**Assumption [E]: complete applications (full document pack) per new tenancy: low 2.0 / base 3.5 / high 6.0.**
Co-applicants add more document sets per application. One application often covers 1.3–1.6 adults [E]. This is
**not** counted here and is upside for per-document or per-person pricing.

### 2.3 Applications per year (Ontario)

| Case | New tenancies | Apps per tenancy | Applications/yr | Tag |
|---|---|---|---|---|
| Low | 220,000 | 2.0 | **440,000** | [E] |
| Base | 285,000 | 3.5 | **~1,000,000** | [E] |
| High | 340,000 | 6.0 | **2,040,000** | [E] |

**Confidence: Low–Medium.** The applicants-per-vacancy figure is the weakest input. Validate it with 5–10 design
partners: ask for completed applications per signed lease over the last 12 months.

---

## 3. TAM / SAM / SOM for Ontario

Definitions:

- **TAM** = all private-market Ontario applications (or units, or seats), at the stated price.
- **SAM** = the part reachable through the professional channel LEASE targets. That means realtor-led (MLS) leases
  plus purpose-built operators that are not locked into an enterprise suite.
- **SOM** = a realistic year-3 share of SAM.

### 3.1 Pricing model A: per application ($10 / $20 / $40)

| | Low | Base | High | Formula |
|---|---|---|---|---|
| TAM applications | 440k | 1.0 M | 2.04 M | §2.3 |
| Price | $10 | $20 | $40 | [E]. Benchmarks: FrontLobby bundle $18.99–$24.99, SingleKey $29.99 / $44.99, Certn ID $4.99 (§4.3) |
| **TAM $/yr** | **$4.4 M** | **$20 M** | **$82 M** | apps × price |
| SAM tenancies | 120k | 160k | 200k | [E]: Ontario MLS leases (GTA condo alone 71k [S], plus other boards and freehold, 90–120k [E]) + 30–50% of 110k purpose-built turnovers [E] |
| SAM applications | 240k | 560k | 1.2 M | SAM tenancies × apps per tenancy |
| **SAM $/yr** | **$2.4 M** | **$11.2 M** | **$48 M** | |
| SOM year 3 (share of SAM apps) | 2% | 4% | 8% | [E] |
| **SOM $/yr** | **$48k** | **$448k** | **$3.8 M** | |

### 3.2 Pricing model B: per unit per month (operators and PMs)

| | Low | Base | High | Formula |
|---|---|---|---|---|
| TAM units (private rentals, excluding social) | 1.635 M | 1.635 M | 1.635 M | 1.90 M − 265k [E] |
| Price per unit per month | $0.50 | $1.00 | $1.50 | [E]. Benchmark: Snappt reportedly $1.50 per unit per month (competitor's claim) https://esusurent.com/eis-vs-snappt |
| **TAM $/yr** | **$9.8 M** | **$19.6 M** | **$29.4 M** | units × price × 12 |
| SAM units (PM-managed + purpose-built operators + managed condo portfolios) | 400k | 550k | 700k | [E]: 773k purpose-built minus enterprise-locked REIT units, plus PM-managed condo and secondary units |
| **SAM $/yr** | **$2.4 M** | **$6.6 M** | **$12.6 M** | |
| SOM year 3 (units) | 10k | 30k | 60k | [E] |
| **SOM $/yr** | **$60k** | **$360k** | **$1.08 M** | |

Caveat: per-unit pricing charges for every unit, but intake is used only at turnover (about 15% of units a year).
For a buyer, $1 per unit per month equals about $85 per lease. That is acceptable for an operator that values fraud
prevention: CMHC reports that 10.3% of Ontario purpose-built units were in arrears in 2026, against 6.3% nationally
[S, Canada Table 5.0]. It is hard to sell to small landlords.

### 3.3 Pricing model C: per seat (realtors, leasing agents, PM staff)

| | Low | Base | High | Formula / source |
|---|---|---|---|---|
| RECO registrants (2025) | 111,335 | 111,335 | 111,335 | [S] https://reco.on.ca/news/proposal-to-revert-reco-registrant-fees-to-2022-levels |
| Brokerages | about 3,800 | | | [S] https://reco.on.ca/agents-and-brokerages/annual-financial-filing/annual-financial-filing-faqs |
| Realtors doing at least one lease a year (share) | 15% | 22% | 30% | [E] |
| Realtor seats | 16.7k | 24.5k | 33.4k | |
| PM / leasing staff seats | 5k | 7.5k | 10k | [E]. ISED lists 3,563 and 18,198 Ontario establishments in NAICS 5313 (column meaning unconfirmed; the group is broader than property managers): https://ised-isde.canada.ca/app/ixb/cis/businesses-entreprises/5313 |
| Self-managing multi-unit landlords | 8k | 13k | 27k | [E]. Ontario owners with 3+ properties are 2.9% of owners [S] |
| **Total seats** | **about 30k** | **about 45k** | **about 70k** | |
| Price per seat per month | $29 | $49 | $79 | [E] |
| **TAM $/yr** | **$10.4 M** | **$26.5 M** | **$66.4 M** | seats × price × 12 |
| SAM seats (GTA + Ottawa + Hamilton + KW + London brokerages and PMs) | 12k | 20k | 30k | [E] |
| **SAM $/yr** | **$4.2 M** | **$11.8 M** | **$28.4 M** | |
| SOM year 3 (seats) | 300 | 800 | 2,000 | [E] |
| **SOM $/yr** | **$104k** | **$470k** | **$1.9 M** | |

Seat pricing overstates TAM. Most realtors do only a few leases a year and will not pay a monthly subscription. A
hybrid works better: per-application pricing for realtors and per-unit pricing for operators.

### 3.4 Reading the three models together

- **Ontario TAM converges on roughly $10–30 M/yr** (base) whichever pricing model is used.
- **Ontario SAM is roughly $5–12 M/yr.**
- **A realistic year-3 SOM is roughly $0.3–1.0 M ARR.**

That is a viable small business or a beachhead. On its own it is not a venture-scale market. **Confidence: Low–Medium**
(the result depends on applicants per vacancy and channel share).

---

## 4. Rest of Canada, expansion path and the US

### 4.1 Comparable stock and turnover (CMHC 2026)

| Market | Purpose-built universe 2026 (row+apt, 10k+) | Turnover 2026 (apt) | Purpose-built new tenancies/yr [D] | Condo rentals (surveyed CMAs) | Vacancy 2026 |
|---|---|---|---|---|---|
| Ontario | 773,210 | 14.5% (14.2% row+apt) | about 110k | 261,404 | 4.0% |
| British Columbia | 234,561 | 19.9% | about 47k | Vancouver 114,570; Victoria 8,382; Kelowna 4,878 | 3.7% |
| Alberta | 217,385 | 29.6% | about 64k | Calgary 32,444; Edmonton 22,678 | 5.6% |
| Québec | 1,052,516 | 14.2% | about 149k | Montréal 61,410; Québec 6,033; Gatineau 3,028 | 4.4% |
| **Canada** | **2,562,696** | **16.5%** | **about 423k** | **525,944** | **4.2%** |

Sources: universe from BC / Alberta / Québec Table 3.1.3 and Canada Table 5.0; turnover and vacancy from Canada
Table 1.0; condo rentals from Canada Table 4.2. All 2026 xlsx, all [S]. New tenancies are [D] (universe ×
apartment turnover rate).

**Ontario's share of Canada:**

| Measure | Ontario share | Tag |
|---|---|---|
| Renter households (1.72 M / 5.0 M, 2021) | about 34% | [D] |
| Purpose-built turnover events | about 26% | [D] |
| Surveyed condo rentals | about 50% | [D] |

Canada-wide TAM is about **3× Ontario** (roughly $30–90 M/yr base across the models) [D/E].

### 4.2 Expansion order (recommendation)

| Order | Province | Why | Frictions |
|---|---|---|---|
| 1 | **Ontario** | Home market; largest condo-rental base; MLS leasing culture (realtors run condo leases); arrears 10.3% | Highly specific rules (no fees or deposits beyond the RTA, OHRC income guidance, Bill 60) |
| 2 | **British Columbia** | High rents, large condo-rental share (Vancouver 114k), turnover 19.9% | BC RTA bans application fees (per prior research; verify the section); BC PIPA applies instead of PIPEDA for private-sector landlords; data residency expectations |
| 3 | **Alberta** | Highest turnover (29.6%, Calgary 32.2%), so the most applications per unit; fast-growing supply | Alberta PIPA; lower rents mean lower willingness to pay; vacancy 5.6% means fewer applicants per vacancy |
| 4 | **Québec** | Largest purpose-built stock in Canada (1.05 M) | **Law 25**: privacy impact assessment before any transfer of personal information outside Québec, a written agreement, and a PIA before adopting technology that processes personal information (https://iapp.org/news/a/new-privacy-requirements-under-quebecs-law-25-now-in-force ; https://www.mccarthy.ca/en/insights/blogs/techlex/quebec-privacy-regulators-guide-law-25-compliant-privacy-impact-assessments). Biometric checks need prior disclosure to the CAI [E, verify]. The Charter of the French Language (Bill 96) requires French UI, consent text and documents [E, verify]. The CAI limits what a landlord may collect from applicants (bank statements, SIN, etc.) [E, verify]. This may conflict with a document-heavy intake. Low rents (Montréal $1,391 2-bed) mean low willingness to pay. |

### 4.3 Competitive price points (Canada)

| Product | Price | Tag | Source |
|---|---|---|---|
| SingleKey report | about $29.99 (single bureau) / $44.99 (dual) | [S, secondary] | https://www.propertycopilot.io/blog/tenant-screening-services-canada-compared |
| FrontLobby bundle | $24.99 (Basic) / $18.99 (Premium); applicant-pay $19.99–$39.99 | [S, secondary] | same; https://frontlobby.com/en/tenant-screening-us/ |
| Certn | ID verification $4.99; à-la-carte bundle about $27.97 | [S, secondary] | https://www.propertycopilot.io/blog/tenant-screening-services-canada-compared |
| Openroom | free court-order search | [S, secondary] | same |
| RentZoro Express Screen (Feb 2026) | "complimentary, unlimited" for subscribed landlords | [S, press release] | https://www.newsfilecorp.com/release/279977 |
| mipropertyportal | free PM software with screening | [S] | https://www.mipropertyportal.com/tenant-screening/ |

### 4.4 United States

| Metric | Value | Tag | Source |
|---|---|---|---|
| US renter-occupied units, Q4 2025 | about 45.9 M (24× Ontario's renter households) | [S] | https://fred.stlouisfed.org/data/ERNTOCCUSQ176N |
| US rental vacancy, Q4 2025 | 7.2% | [S] | https://www.census.gov/housing/hvs/files/qtr425/Q425press.pdf |
| US tenant-screening market | widely varying vendor estimates (about $2–4 B); low-quality sources | [S, weak] | https://www.precisionbusinessinsights.com/market-reports/tenant-screening-services-market |
| Snappt (direct US analog: document fraud detection) | quote-based; claims 14 M+ documents analyzed; reported 2025 fraud rate 5.1% (secondary); partner channel with TenantCloud | [S, vendor] | https://snappt.com/pricing/ ; https://www.businesswire.com/news/home/20250910558211/en |

**Read:** the US is far larger, but document-fraud detection there is already productized and distributed through
PMS integrations (Snappt, Findigs, Esusu, TransUnion SmartMove, RentSpree). A Canadian entrant has no edge in the
US. LEASE's edge is **Ontario and Canadian compliance plus Canadian document types** (Ontario driver's licence,
`P<CAN` MRZ, T4, notice of assessment, Canadian bank formats). **Do not plan on the US.**

---

## 5. How hard is it to scale?

### 5.1 Factor analysis

1. **Fragmentation of small landlords.**
   - About 52.6% of Ontario rental value is held by small individuals [S]. There are about 716k T1 returns with
     rental income [S, needs check].
   - Most of them do one lease every 2–4 years. That gives very low purchase frequency, no budget line and no
     loyalty.
   - **Implication:** do not sell direct to small landlords. Reach them through the realtor or PM who runs the lease.

2. **CAC vs low price points.**
   - At $20 per application and about 3.5 applications per lease, revenue is about $70 per lease.
   - A small landlord leasing every 3 years has a lifetime value of roughly $70–200 [E]. Paid-acquisition CAC for
     landlords in Canada is likely $50–150 [E, unverified]. That is not viable.
   - Realtors and PMs who run 10–200 leases a year have a lifetime value of $1k–$15k [E]. That is viable with
     low-touch sales.

3. **Channel leverage.**
   - **Realtors:** RECO has 111,335 registrants and about 3,800 brokerages [S]. GTA condo leasing runs through MLS
     (71k leases in 2025 [S]). The leasing realtor typically earns about half to one month's rent per lease, so
     $20–40 per application is affordable [E].
   - **Brokerage-level deals:** a few large brokerages control thousands of agents. This is the highest-leverage
     channel.
   - **PM software integrations:** Yardi and RealPage/Buildium have their own screening marketplaces. Canadian
     candidates include Rentsync (leasing CRM; publishes national demand reports, https://rentsync.com/resources/blog/rentsync-national-rental-demand-report-august-2026),
     mipropertyportal, FrontLobby and SingleKey. An "evidence and fraud signals" add-on API is the integration play.
     Partner APIs are unverified.

4. **Regulatory change cadence.**
   - Ontario changes often: a yearly rent-increase guideline, Bill 97 (2023), Bill 60 (2025) with RTA amendments in
     force Sept 21, 2026 (CONTEXT.md), OHRC guidance and LTB rule and form changes.
   - The LTB is busy: 87,993 applications in 2024-25 (72,836 from landlords) and over 91,000 in 2025-26, a record.
     Active caseload was 35,870 on Mar 31, 2026, down from a peak of 55,195 [S].
     Sources: https://tribunalsontario.ca/documents/TO/Tribunals_Ontario_2024-2025_Annual_Report.html ;
     https://tribunalsontario.ca/documents/TO/Tribunals_Ontario_2025-2026_Annual_Report.html
   - Each new province needs its own RTA mapping and privacy-law mapping (PIPEDA vs BC PIPA, AB PIPA, Québec Law 25).
   - **Implication:** keep jurisdiction rules as versioned config, not code.

5. **Data residency.** Canadian regions exist for all the major clouds (CONTEXT.md). Residency is solvable, but it
   limits vendor choice for OCR and vision-LLM services: some model endpoints are not available in Canadian regions
   [E, verify per vendor]. Québec adds PIA and transfer-agreement work.

6. **Trust and SOC 2.**
   - Brokerages, PMs and REITs will ask for SOC 2 Type II or equivalent. SingleKey markets SOC 2 (prior research).
   - First-year cost is typically $30k–100k+ including tooling and audit, with 6–12 months to reach Type II
     [E, unverified].
   - This is a fixed cost that is heavy relative to a $0.3–1 M SOM.

7. **Model ops for document variety.**
   - Document types include:
     - 13 provincial and territorial driver's licence designs, plus re-designs
     - passports and PR cards
     - payslips from hundreds of payroll systems (ADP, Ceridian/Dayforce, Wagepoint, etc.)
     - bank statements from Big 6 banks, credit unions and neo-banks
     - T4 and notice of assessment
     - Equifax and TransUnion credit reports
     - employment letters
   - Fraud techniques adapt. That needs a labelled dataset, which is hard because real applicant data is banned for
     development.
   - Synthetic fixtures (as in `tests/fixtures/documents.js`) plus consented design-partner samples are the path.
   - Ongoing cost: false-positive triage and template drift.

8. **Support load.** Every "high" signal invites a dispute. Applicants will contest it and realtors will ask "why".
   - Evidence-linked signals (already the `js/risk.js` design) reduce support load.
   - PIPEDA access requests and corrections add work.
   - Expect about 1 support touch per 20–50 applications early on [E].

9. **Competitive free offerings.**
   - RentZoro offers free, unlimited screening to subscribers. Openroom is free. mipropertyportal is free.
   - Screening and credit-report pricing is being pushed toward zero.
   - LEASE must sell **fraud-signal evidence plus Ontario-compliant intake**, priced as a premium layer that can sit
     on top of any screening provider.

10. **Market cycle.** The soft market of 2025–26 means fewer applicants per vacancy and lower urgency. However, PMs
    under vacancy pressure fill faster and accept riskier tenants, and arrears (10.3% in Ontario) make fraud costly.
    Overall effect on demand: mixed.

### 5.2 Scaling scorecard (1 = easy, 5 = very hard)

| Factor | Score | Weight | Weighted | Note |
|---|---|---|---|---|
| Landlord fragmentation | 5 | 15% | 0.75 | Avoid by selling through intermediaries |
| CAC vs price point | 4 | 15% | 0.60 | Viable only for realtors, brokerages and PMs |
| Channel leverage available | 2 | 15% | 0.30 | Realtors and MLS concentrate GTA condo leasing |
| Regulatory change cadence | 3 | 10% | 0.30 | Ontario-only is manageable; multi-province raises it to 4 |
| Data residency | 2 | 5% | 0.10 | Canadian regions available |
| Trust / SOC 2 | 4 | 10% | 0.40 | Fixed cost, heavy for a small SOM |
| Model ops / document variety | 4 | 10% | 0.40 | Long tail of payslips and banks; adversarial |
| Support load | 3 | 5% | 0.15 | Evidence-linked signals help |
| Free competitors | 4 | 10% | 0.40 | Free screening sets the price anchor |
| Market size headroom | 4 | 5% | 0.20 | Ontario about $10–30 M TAM; Canada about 3× |
| **Total (weighted)** | | 100% | **3.6 / 5** | **Moderately hard to scale.** Feasible as a channel-led niche, hard as a direct-to-landlord product. |

Scores and weights are [E].

---

## 6. Recommendations for LEASE

1. **Lead with realtors and brokerages in the GTA condo-lease market.**
   - About 71k MLS leases a year, a concentrated channel and a clear payer (the agent or brokerage).
   - Price per application: $15–25 [E]. Add brokerage plans.
2. **Second motion: mid-size PMs and purpose-built operators in Ottawa, London and KW.**
   - These markets have higher turnover (18–19%) and high vacancy, which creates pressure to lease fast and safely.
   - Price per unit per month ($0.75–1.25) or per lease.
3. **Sell an API or add-on to Canadian screening and PM platforms.** Do not compete with free credit-report screening.
4. **Budget SOC 2 Type II** once 2–3 brokerage or PM logos ask for it. Start with SOC 2 Type I plus a published
   security page.
5. **Expansion order:** Ontario, then BC, then Alberta. Treat Québec as a separate project (Law 25 PIA, French,
   CAI document limits). No US plans.
6. **Validate the weakest input first:** applications per signed lease, and the share of leases that go through
   realtors outside the GTA.

---

## 7. Open questions

- Applications per signed lease in 2026 Ontario, by segment. No published data exists, so it needs a design-partner
  survey.
- MLS lease counts for boards outside TRREB (Ottawa, Hamilton, KW, London, Niagara) and TRREB freehold leases.
- Exact count of Ontario property-management firms (NAICS 531310). The ISED columns were ambiguous and the ISED page
  timed out when fetched.
- 2021 Census renter households by Ontario CMA. The StatCan profile pages could not be fetched because of a bot check.
- Québec CAI rules on which documents a landlord may request, and whether a document-fraud service is lawful there.
- BC RTA application-fee ban: confirm the section and whether any fee-like intake charges are affected.
- Real price sensitivity of realtors ($10 vs $25 vs $40 per application).
- Whether PM platforms (Rentsync, mipropertyportal, FrontLobby) offer partner APIs for third-party evidence or fraud
  modules.

## 8. Confidence summary

| Section | Confidence |
|---|---|
| Purpose-built universe, turnover, vacancy, condo rentals (CMHC 2026) | High |
| 2021 renter households | High (Ontario total); Medium (2026 projection) |
| Social and other-secondary split | Medium–Low |
| New tenancies per year | Medium |
| Applications per year | Low–Medium |
| TAM / SAM / SOM dollars | Low–Medium (assumption-driven) |
| Competitor prices | Medium (secondary sources; change often) |
| Scaling scorecard | Judgment (author's estimate) |
