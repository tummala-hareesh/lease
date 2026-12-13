# 06 — Ontario market size and scaling difficulty: summary

Sources accessed 2026-12-13. Full tables, formulas and URLs are in `deep-dive.md`. Tags: [S] = sourced,
[E] = estimate. Not legal advice.

## Key findings

**Rental stock in Ontario**

- Ontario has **1.72 M renter households** (2021 Census) [S]. That is about **1.9 M in 2026** [E].
- **773,210 purpose-built private rental units** (CMHC, October 2026) [S]:
  - Toronto CMA: 348,368
  - Ottawa: 94,443
  - London: 56,904
  - Hamilton: 48,729
  - Kitchener–Cambridge–Waterloo: 45,200
- **261,404 rented condos** in the 5 CMAs CMHC surveys [S]. Toronto alone has 230,044 (42% of its condos are rented).
- About 250–285k social/community housing units [E]. About 600k other secondary rentals: houses, basement units and
  small buildings [E].

**Market softness (2026)**

- Ontario vacancy is 3.9% and turnover rose from 11.0% to **14.2%** [S].
- Nationally, vacancy is 4.2%, the highest since the late 1990s [S].
- Toronto turnover rents are falling and landlords are offering free-rent incentives [S].
- Ontario purpose-built arrears are **10.3% of units**, against 6.3% nationally [S]. This supports the case for
  fraud checks.

**New tenancies and applications per year**

- New private tenancies per year: **about 285k** (range 220–340k) [E]:
  - about 110k purpose-built (sourced turnover × universe)
  - about 78k condo (TRREB recorded 71,236 GTA condo leases in 2025 [S])
  - about 96k other secondary
- Applications per lease: 2 / 3.5 / 6 (low / base / high) [E], because the market is soft. No Canadian source
  publishes this figure.
- That gives **about 1.0 M applications per year** (range 0.44–2.0 M) [E].

**Market value (Ontario, base case)**

| Pricing model | TAM | SAM | SOM (year 3) |
|---|---|---|---|
| Per application, $20 | $20 M | $11 M | about $0.45 M |
| Per unit, $1/month | $20 M | $6.6 M | about $0.36 M |
| Per seat, $49/month | $26 M | $12 M | about $0.47 M |

All rows are [E].

- Ontario is a **$10–30 M TAM** with a **$0.3–1 M ARR year-3 SOM**. That is viable as a beachhead, not
  venture-scale on its own.
- **All of Canada is about 3× Ontario**:
  - purpose-built: Canada 2.56 M units [S] vs Ontario 773k
  - rented condos: Canada 526k [S] vs Ontario 261k
- The **US** has about 45.9 M renter households [S]. Document-fraud detection is already productized there (Snappt,
  sold through PMS integrations). Do not plan on the US.

**How hard it is to scale: 3.6 / 5, moderately hard** [E]

- Hardest factors:
  - small-landlord fragmentation: about 53% of Ontario rental value is held by small individuals [S]
  - the cost of acquiring a customer is high compared with a $20–70 lease
  - free competitors: RentZoro, Openroom, mipropertyportal
  - SOC 2 cost
  - the long tail of document templates to support
- Easiest factors:
  - a concentrated realtor and MLS channel: 111,335 RECO registrants and about 3,800 brokerages [S]
  - Canadian cloud regions for data residency

## Recommendation for LEASE

1. **Beachhead: GTA realtors and brokerages on condo leases.** There are about 71k MLS leases a year and the agent
   pays. Charge $15–25 per application, with brokerage plans.
2. **Next: mid-size property managers and purpose-built operators** in Ottawa, London and KW, where turnover is
   18–19% and vacancy is high. Charge per unit or per lease.
3. **Position LEASE as a fraud-evidence add-on or API** that works alongside any screening provider. Do not compete
   on credit-report price.
4. **Expand to BC, then Alberta.** Treat Québec as a separate project: Law 25 privacy impact assessment and transfer
   agreements, French, and limits on which documents landlords may collect (to verify).
5. **Plan SOC 2:** start with Type I once brokerages or PMs ask for it.

## Open questions

- Real number of applications per signed lease in 2026. Survey 5–10 design partners.
- MLS lease volumes for boards outside TRREB. Count of Ontario property-management firms.
- 2021 renter households by Ontario CMA. The StatCan pages blocked automated fetching.
- Québec CAI limits on applicant documents. Confirm the section of the BC application-fee ban.
- How much realtors will actually pay ($10 vs $25 vs $40 per application).
