# 05: Selling points to Ontario landlords, property managers and leasing realtors

**Question:** What are the selling points for LEASE Intake to current Ontario landlords, property managers and
brokerages/realtors in the tenant-screening and document-fraud space?

Research date and access date for all sources: **2026-12-13**. Not legal advice. Vendor claims are marked as
vendor claims. Confidence: **H** = several independent or official sources; **M** = one credible source, or
vendor-stated; **L** = inference, anecdote or unverified.

---

## 0. Headline findings

1. **The market moved in 2024–2026.** Document-tampering detection is no longer unique. SingleKey has shipped
   AI document checks (via Discrepancy AI, July 2024) and is OREA's screening partner for about 100k realtors.
   A Toronto start-up, **DocuVerify**, sells almost the LEASE Intake concept to leasing agents and brokerages:
   a checklist per property, an upload link, cross-document checks, an audit trail, AWS ca-central-1 and 30-day
   auto-delete, at $0, $99 or $399 a month. LEASE cannot win on "we detect fake pay stubs". (H)
2. **The gap that is still open is compliance-by-design plus no verdict.** The tools we reviewed that analyse
   documents output a verdict or a score. LandlordEzy gives Approve, Caution or Decline. DocuVerify gives a
   risk verdict, a confidence score and a "recommended action". liv.rent's Trust Score includes a
   rent-to-income ratio. In Ontario, rent-to-income cut-offs and income-only rejections are discriminatory
   (*Kearney v. Bramalea*, OHRC policy, O. Reg. 290/98). "Evidence, not verdicts; same documents for every
   applicant; logged" is a defensible and distinctive position. (H on the law; M on the competitor wording,
   which comes from their own pages)
3. **Realtors carry real liability exposure.** In *Carola v. VIP Realty* (2025 ONSC 440), an owner sued the
   leasing agent and brokerage for $199,902 for allegedly failing to vet tenants who used fraudulent ID. The
   court refused to strike the claim, so it proceeds. That makes "documented due diligence" a concrete realtor
   selling point. Liability has not been decided. (H that the case exists; L on how much it will motivate
   buyers)
4. **The LTB backlog pitch is weaker than in 2022–2024.** Tribunals Ontario reports (page updated
   2026-11-30) that L1 and L9 hearings are scheduled in about 7–9 weeks and most other applications in 3–5
   months. "Avoid a two-year LTB nightmare" is now outdated. Use "avoid months of lost rent plus enforcement
   costs" instead. (H)
5. **The 2026 GTA market is soft.** There are many listings, incentives, and rents about 9% below the 2023
   peak. Landlords now compete for good tenants, so **applicant experience and speed matter**: a heavy,
   intrusive intake loses applicants. Record lease volume (54,324 condo leases in the first nine months of
   2026) means more applications for each agent to process. (M)
6. **Willingness to pay is real but anchored low.** Small landlords anchor on $10–$45 per credit report, or
   free (RentZoro, Openroom, LandlordEzy pre-screen). PMs and brokerages buy subscriptions or seats
   ($48–$490 a month at liv.rent, $99–$399 at DocuVerify). US survey data: 90% would pay more for stronger
   fraud tools, but the figure is US-only. (M)

---

## 1. Market context (Ontario, 2024–2026)

| Fact | Evidence | Conf. |
|---|---|---|
| Menkes reviewed 175 offers to lease in 6 months; more than 90 disqualified for discrepancies (invalid ID, fake credit reports, manipulated job letters or pay stubs, fake landlord references). Bad tenant estimated at more than $25k lost income. | STOREYS, 2024-10-24 [S1]; PayProp, 2024-12-09 [S2] | H |
| Toronto leasing team (Bahl and Yew) went from 1–2 fakes a year to at least 5 a month; 12-step vetting incl. in-person interview and the Ontario DL lookup. The fraud was caught only because the deposit cheque was in another person's name. Fraud rings use fake tenants to scout for title fraud. | Globe and Mail, 2023-02-13 [S3] | H (dated) |
| Realtor uses SingleKey to detect fake credit reports, Zoom calls to review Equifax reports, a checklist per applicant, and property-record checks; talks about "significant liability" for agents. | STOREYS [S1] | M |
| Owner sued the agent and brokerage for $199,902 for alleged negligent vetting (fraudulent ID, no application or ID passed to the owner). Motion to strike dismissed; action proceeds. | *Carola v. VIP Realty*, 2025 ONSC 440, via GRLLP blog 2025-02-03 [S4] | H |
| LTB: L1/L9 scheduled in about 7–9 weeks; others 3–5 months; orders usually within 30 days; 112k hearings scheduled in 2026 so far. | Tribunals Ontario, updated 2026-11-30 [S5] | H |
| GTA condo rental glut in H1 2026, incentives (1–2 months free); record 54,324 condo leases in first 9 months of 2026; rents about 9% below 2023 peak; units lease in about 20 days. | CTV/CP24 2026 [S6]; Money.ca citing Urbanation Q3 2026 [S7]; TRREB Q1 2026 [S8] | M |
| US survey (n=1,400, Aug 2026): 82% worried about application fraud; top concern fake pay stubs or bank statements (37%); 67% say AI fakes are harder to catch; 90% would pay more for stronger fraud and ID tools; only 22% trust their provider to catch AI fraud; 37% spend $100–$199 on screening per tenant placed. | Checkr 2026 report [S9] | M (US data, vendor survey) |
| "About 15% of Canadian applications contain a falsified document", attributed to SingleKey. | DocuVerify blog [S10]; **original not found** | L. Do not cite. |
| Zumper discontinued in-app applications and screening in 2026; rentals.ca sells $20 credit reports (Equifax/Certn). | liv.rent comparison posts, 2026-09-16 [S11] | M (competitor-authored) |
| Canada open banking (Consumer-Driven Banking Act): Royal Assent via Bill C-15 on 2026-03-26; draft regulations 2026-06-27; most of the Act not yet in force. Bank-data income verification is **not** yet a mainstream substitute for documents. | DLA Piper 2026-08 [S12]; Osler 2026 [S13] | M |

---

## 2. Competitor feature and pricing matrix (CAD unless noted)

| Vendor | Model / price | Credit / bureau | ID verify | Doc tamper / income doc analysis | Outputs a verdict or score? | Ontario-specific compliance stance | Data residency stated | Sources |
|---|---|---|---|---|---|---|---|---|
| **SingleKey** (Toronto; bought Naborly 2022) | $29.99 single-bureau, $44.99 dual; volume discounts at 10+/mo; enterprise quote; Rent Guarantee from 5% of rent | Equifax (+TransUnion dual) | Yes ("AI-powered ID") | Yes, via Discrepancy AI (metadata, fonts, cross-doc match) since 2024 | Report with risk info; exact wording not verified (page 403) | Generic; OREA partner | Not confirmed | [S14][S15][S16][S17][S18] |
| **FrontLobby** | Basic free / Premium $239/yr; credit $18.99 Basic / $10.99 Premium; bundle $24.99 / $18.99; applicant-pay $19.99–$39.99 | Equifax | Via background check | No (not advertised) | Credit score | Rent reporting; LTB order search (per PROJECT-SPECS) | Canadian | [S19][S20][S21] |
| **Certn** | À la carte: credit $12.99, public records $9.99, OneID biometric $4.99, criminal $24.99–$29.99 | Equifax | OneID biometric add-on | No | Per-check results | None stated | Canadian company | [S20][S22] |
| **RentZoro** (Toronto) | Free tier; Express Screen (Feb 2026) for subscribers; paid tier pricing not published | TransUnion (G2 claim) | Veriff (G2 claim) | Claims "detect fake documents" | "Tenant score" | Says it reduces bias (vendor claim) | Not stated | [S23][S24] |
| **Openroom** | Free search | No | No | No | No (LTB/court records, tenant-at-fault only, 7 yrs) | Ontario CRA licence (vendor claim) | Ontario | [S25] |
| **LandlordEzy** | Free pre-screen; AI credit check price not found | AI reads credit report | Uploads ID | "AI reads the whole file" | **Approve / Caution / Decline verdict** | "Software, not a law firm"; no specific safeguards | Not stated | [S26] |
| **mipropertyportal** | Free PM software; screening pay-per-use "$2 less" than SingleKey (≈$27.99 inferred) | Equifax via SingleKey | Yes | No (beyond SingleKey) | **Rent-to-income analysis** | Landlord can choose tenant-pay | Not stated | [S27] |
| **liv.rent** | Essentials $0; Growth $48/mo annual ($56 monthly); Business $399/mo annual ($490); Trust Score about $16.99/report | Equifax | Landlord ID + selfie; renter "dual ID" | Not advertised | **Trust Score incl. rent-to-income ratio** | BC-origin, national | Not stated | [S28][S11] |
| **rentals.ca / Rentsync** | $20/credit report, bundles of 3/5; Rentsync = enterprise listing syndication (Zumper, Rentals.ca) | Equifax, Certn | Landlord verification optional | No | Credit report | None | Not stated | [S11][S29] |
| **Yardi (Voyager / RentCafe Canada)** | Enterprise quote | Yes | ID Verify for Canada (2023) | ScreeningWorks Pro income verification + Nova Credit pay-stub fraud AI (Apr 2025; Canada availability **unconfirmed**) | Screening decision engine | SIN fraud screening (Canada brochure) | Not stated | [S30][S31][S32] |
| **Buildium / AppFolio** | US-centric; Canadian screening availability unclear | US bureaus | — | — | — | — | — | [S33] |
| **Snappt** (US) | US only; 99.8% claimed accuracy; Yardi Breeze integration | — | CLEAR partnership | Yes (core product) | Pass/fail-style result | No Canada launch found | US | [S34] |
| **DocuVerify** (Toronto) — **closest direct competitor** | Free 3/mo; **Pro $99/mo (25 apps, from $3.96/app)**; **Team $399/mo (100 apps, seats, shared listings)** | No (no credit consent collected) | Yes ("identity" layer) | Yes: edits, identity, employment, income, history; YTD inconsistencies, metadata, cross-doc | **Verdict High/Med/Low risk + confidence score + "recommended action"** | "PIPEDA-aligned"; owner summary without raw files; audit trail | **AWS ca-central-1; raw docs auto-deleted after 30 days** | [S35][S10] |
| **Tenant Report Canada (tenantreport.one)** | Not published | — | — | AI document analysis, anomaly checklist, audit trail | Anomaly report | Claims PIPEDA/RTA/Code support (unsupported) | Not stated | [S36] |
| **Royal York "Verified Tenant"** | Tenant-side verified file; PM firm | TransUnion | Yes | Specialist review | "Royal York Score" | — | — | [S37] |
| **OLA / FRPO member programs** | OLA Equifax checks about $9.95–$10/check for members; FRPO "Credit Check Discount Program" | Equifax | — | — | — | Association channel | — | [S38][S39] |

**What the matrix shows**
- Price per credit report has converged on **$10–$45**, and several tools are free. LEASE should not sell
  credit pulls (confirms prior research).
- **Document analysis is now table stakes in the pitch** (SingleKey, DocuVerify, RentZoro, LandlordEzy,
  Tenant Report). Whether it works well is unproven, because no vendor publishes Canadian accuracy data.
- **Nobody we found leads with "no verdict", "the same fixed document set for every applicant", or "Ontario
  Human Rights Code-safe criteria".** Three competitors do the opposite (verdicts, scores, rent-to-income).
- DocuVerify validates the LEASE concept **and** shows the price band realtors and brokerages are asked to
  pay ($4–$4.40 per application on a subscription).

---

## 3. Segments

### 3.1 Small landlords (1–4 units; SOLO / Facebook-group / r/OntarioLandlord profile)
- **Jobs to be done:** fill a vacancy with a tenant who pays; avoid "the one bad tenant" that costs $25k or
  more; not break the law by accident.
- **Pains:** fear (LTB stories, "professional tenants"); cannot judge whether a pay stub is real; phoning
  employers; no HR knowledge of human-rights rules; tenant-provided credit report PDFs could be faked.
  Only ~30% of property owners always ran a credit check (TransUnion Canada survey, cited in search snippet;
  original page 403, **unverified**).
- **Current tools:** OREA Form 410 (via their agent), SingleKey/FrontLobby/OLA checks, Openroom, Ontario DL
  free status lookup, Google, gut feel, the free LEASE browser toolkit.
- **Willingness to pay:** per vacancy, not per month. Anchors are $10–$45 per report; screening 3–5
  applicants means $50–$200 per vacancy. Lease-ups are 0–2 a year, so subscriptions churn.
- **Buying process:** self-serve, triggered by a vacancy, influenced by peers (Facebook groups, SOLO, Reddit)
  and by their realtor.
- **Objections:** "Why pay when SingleKey or RentZoro is cheap or free?"; "I'll just ask for a credit
  report"; "applicants won't upload all that"; mistrust of AI.
- **Fit for LEASE Intake (paid):** low as a direct buyer; high as a **beneficiary via their realtor or PM**.
  Keep the free browser toolkit as the funnel.

### 3.2 Mid landlords (5–50 units; often family-run, some self-managed small buildings)
- **JTBD:** consistent process across turnovers; delegate intake to a part-time staffer or family member
  without legal exposure.
- **Pains:** inconsistent criteria between staff (Human Rights Tribunal risk); a paper trail spread across
  email and WhatsApp; deletion and retention under PIPEDA; time spent verifying.
- **Current tools:** mipropertyportal, liv.rent, FrontLobby, SingleKey, spreadsheets; FRPO or OLA membership
  for some.
- **WTP:** $30–$150 a month if tied to vacancies; prefers pay-per-listing.
- **Buying:** owner decides quickly; trial-led.
- **Objections:** another tool to learn; integration with their PM software; cost when no vacancy.

### 3.3 Professional property managers (third-party PMs, 50–5,000 units)
- **JTBD:** fill units fast with low bad debt; defend decisions to owners; run a standard process across
  leasing agents; protect against human-rights and privacy complaints.
- **Pains:** volume (Menkes: 175 applications in 6 months, more than 50% problematic); staff time; owners
  blaming the PM for bad placements; fraud rings; in 2026 also the need to move fast because of vacancy and
  incentives.
- **Current tools:** Yardi/RentCafe (large), mipropertyportal, liv.rent Business ($399–$490 a month),
  SingleKey Partners volume pricing, Certn, in-house checklists.
- **WTP:** per-unit or per-application within existing budgets; $2–$8 per application plausible; must
  integrate or export (PDF evidence pack, CSV, API).
- **Buying:** operations or leasing manager plus owner/principal; 2–8 week evaluation; needs security answers
  (SOC 2 is the benchmark that SingleKey uses), data residency and a DPA.
- **Objections:** "we already pay SingleKey/Yardi"; false-positive workload; integration; vendor survival
  risk (start-up).

### 3.4 REITs / large landlords (FRPO board members: CAPREIT, Minto, Hazelview, Skyline, InterRent, Starlight, Morguard, Realstar…)
- **JTBD:** portfolio-wide fraud loss reduction; audit-ready, uniform screening; enterprise security.
- **Current tools:** Yardi Voyager/RentCafe with ScreeningWorks, ID Verify (Canada), Nova Credit pay-stub
  fraud detection (Canada availability unconfirmed), in-house risk teams.
- **WTP:** high, but procurement is slow (6–18 months), and they need SOC 2 Type II, a pen test, and a
  Yardi/Entrata integration.
- **Fit:** **not a near-term target.** Revisit after integrations and SOC 2. A possible pilot is one
  building's leasing office using the evidence pack.

### 3.5 Leasing realtors and brokerages (TRREB/OREA members; leasing teams)
- **JTBD:** close leases quickly (commission is typically about one month's rent, split between the two
  sides [S40]); give the landlord client a confident recommendation; protect licence and reputation.
- **Pains:** many applications per listing in a high-volume market (record lease counts); fake job letters
  or pay stubs and "friend as HR" phone numbers; title-fraud rings using fake tenants; **liability**
  (*Carola*); RECO expects identity verification of parties (stated for sales; leasing guidance not found);
  managing consent and privacy for Form 410 documents passed by email.
- **Current tools:** OREA Form 410 + SingleKey (OREA partner) or FrontLobby, manual checklists, Zoom
  review of Equifax, social-media checks, DocuVerify (new).
- **WTP:** seat or team subscriptions. DocuVerify sets the anchors at $99/mo for an individual agent and
  $399/mo for a team. Brokerages may expense it as risk management. Some agents pass costs to landlords.
- **Buying:** individual agent (credit card, fast) → team lead → broker of record (policy, more scrutiny).
- **Objections:** "SingleKey already does AI doc checks through OREA"; "my landlord client decides, not
  me"; fear that a "flag" record creates discoverable liability; applicants pushing back in a soft market.
- **Fit:** **best initial paid segment.** It is high-volume and repeat, carries liability pain, buys
  quickly, and reaches small landlords downstream.

---

## 4. Value propositions ranked (with evidence)

Ranked by (pain intensity × how differentiated LEASE is × proof available today).

| Rank | Value proposition | Segments | Evidence | Differentiated? | Conf. |
|---|---|---|---|---|---|
| 1 | **Ontario-compliant intake by design**: a fixed document set per listing, no fee step, no rent-to-income or income-only auto-reject, consent per purpose, consistent criteria, audit log | Realtors, PMs, mid | Law: OHRC policy, *Kearney*, O. Reg. 290/98 [S41][S42]; competitors output verdicts or R2I [S26][S27][S28][S35] | **Yes, strongly** | H |
| 2 | **Documented due diligence / evidence pack** (what was checked, when, by whom, signals and their evidence) shared with the landlord client | Realtors (liability), PMs (owner reporting) | *Carola v. VIP Realty* [S4]; Menkes and Asnani checklists [S1]; DocuVerify owner summary [S35] | Partly (DocuVerify has an audit trail) | M |
| 3 | **Fraud signals on the documents that actually get faked** (pay stubs, job letters, bank statements, ID; cross-document consistency, MRZ check digits, PDF metadata) | All | Menkes [S1]; Globe [S3]; Checkr top concern 37% [S9] | No longer unique (SingleKey/Discrepancy, DocuVerify) | H on the pain; M on differentiation |
| 4 | **Time saved per application** (classification, extraction, one-screen review) | PMs, realtors | Volume data [S1][S7]; Checkr spend data [S9]; no Ontario time-per-application data found | Parity | M |
| 5 | **Privacy and Canadian residency, auto-delete, minimal collection** (no SIN, no copies kept longer than needed) | PMs, REIT, brokers | OPC guidance [S43]; DocuVerify already claims ca-central-1 + 30-day delete [S35] | Parity at best | H on the need |
| 6 | **Applicant experience**: one link, no account, no fee, clear consent, mobile upload | All, especially in a soft market | Soft market [S6][S7]; drop-off not measured | Parity | L–M |
| 7 | **Integration** with PM software and listing flows (export/API; later Yardi, mipropertyportal, liv.rent) | PMs, REIT | SingleKey API/Yardi integration [S18]; Yardi ecosystem [S30] | Gap for LEASE today | M |
| 8 | **LTB evidence file** | Small/mid landlords | Backlog now 7–9 weeks for L1 [S5]; misrepresentation in an application is not itself a clear eviction ground (**needs legal review**) | Weak | M |

**Insight:** rank 1 + rank 2 together form the wedge. Rank 3 is the hook the buyer is searching for ("fake pay
stub"), but it cannot be the only claim.

---

## 5. Messaging

### 5.1 Headline pitches per segment
- **Leasing realtors / brokerages:** "Every applicant, the same documents, checked the same way, with a file
  you can hand your landlord client." Sub-line: "Automated signals for review. You and your client decide."
- **Property managers:** "Stop phoning HR departments that answer for fake companies. See the evidence behind
  every flag, in one Ontario-compliant file per applicant."
- **Mid landlords:** "A screening process your staff can follow, that stays inside Ontario human-rights and
  privacy rules and keeps its own audit log."
- **Small landlords (via the free toolkit):** "Check what you're handed before you hand over the keys. Free in
  your browser; upgrade when your agent or PM uses LEASE Intake."

### 5.2 Proof points needed before scaling claims
1. A detection benchmark on a labelled Ontario-style test set (synthetic plus consented real samples):
   per-document-type precision and recall, false-flag rate. Publish the method, not just a number.
2. Time per application, before and after (target: under 5 minutes of human review).
3. A legal opinion letter (Ontario human rights + PIPEDA) on the intake design and wording.
4. Security: hosting region, deletion schedule, pen test; a SOC 2 roadmap for PMs.
5. Three named design partners (one leasing team, one PM, one mid landlord) with quotes.
6. Applicant completion rate and median completion time (counters the "applicants will drop off"
   objection).

### 5.3 Words to use / avoid

| Avoid | Why | Use instead |
|---|---|---|
| "fraud score", "risk score", "tenant score" | Implies a determination; competitors use these; HRTO exposure if it drives refusals | "signals", "review band (low/medium/high) with evidence" |
| "approve / reject / decline / recommended action" | LEASE never decides; a decision recommendation puts LEASE in the decision chain | "items to review", "what to ask the applicant" |
| "fake", "fraudulent", "forged" applied to a person | Defamation risk; it is a signal, not a finding | "inconsistency", "could not be confirmed", "metadata indicates edits after creation" |
| "verified income", "verified identity" | We do not verify with issuers | "consistent across documents", "MRZ check digits valid" |
| "rent-to-income", "income requirement", "qualifies" | OHRC: R2I cut-offs illegal outside subsidized housing | "income information, reviewed together with credit and rental history" |
| "AI catches 99% of fraud" | Unsubstantiated; Competition Act misleading-claims risk | Published benchmark numbers with method |
| "Guarantees", "protects you from liability" | Not true; legal advice | "documents the steps you took" |
| "background check" | Implies criminal/CRA scope we don't do | "document review" |

### 5.4 Legally risky claims (flag for counsel)
- Any claim of **compliance certification** ("OHRC-approved", "PIPEDA-certified"). No such certification exists.
- "Reduces bias" without evidence (RentZoro makes this claim).
- Implying the product lets landlords **refuse on income** or on missing credit history (the OHRC says a thin
  file is not bad credit).
- Suggesting the landlord can keep ID copies indefinitely, or collect a SIN.
- Statements about an applicant's honesty shared with third parties. Do not build an informal "bad tenant"
  list; the OPC says this is not permitted [S43].
- Accuracy statistics that are not reproducible.

---

## 6. Pricing benchmarks and experiments

### 6.1 Benchmarks
| Unit | Observed range | Source |
|---|---|---|
| Per credit report | $9.95 (OLA member) – $44.99 (SingleKey dual) | [S14][S19][S38] |
| Per bundle (credit + background) | $18.99–$39.99 | [S19][S20] |
| Per ID check | $4.99 (Certn OneID) | [S20] |
| Per document-analysis application | ~$3.96–$4.40 (DocuVerify Pro/Team); US$19 (VerifyDoc, unverified) | [S35] |
| Per month, landlord/PM platform | $0 / $48–$56 / $399–$490 (liv.rent) | [S28] |
| Per month, document verification for agents | $0 (3 apps) / $99 (25) / $399 (100, seats) | [S35] |
| Per year membership | $239 (FrontLobby Premium); FRPO dues $5.25/unit (min $250); FRPO supplier $600/yr | [S21][S39] |
| Annual risk product | Rent guarantee about 5% of rent | [S16] |

### 6.2 Suggested pricing experiments
1. **Per listing ("per vacancy") pass**, e.g. $29–$49 per listing with unlimited applicants for 30 days. This
   matches how small and mid landlords think, and removes the per-applicant incentive to screen fewer people.
   Test against per-application pricing.
2. **Agent seat** at $59–$79/mo (undercutting DocuVerify Pro at $99), versus a **team** at $299/mo for 5
   seats with the brokerage audit view. Measure conversion and seat expansion.
3. **Brokerage risk-management licence** (annual, per agent, e.g. $300–$500 per agent per year) sold to the
   broker of record, positioned on *Carola*-type exposure.
4. **PM per-unit pricing** ($0.50–$1.00 per door per month) versus **per application** ($3–$6). PMs with high
   turnover will prefer per-door.
5. **Free tier** of 3 applications a month for parity with DocuVerify, gated on evidence-pack export.
6. **No applicant-pay option**: keep the hard rule. Market it ("we never charge applicants") as a trust
   signal to renters and a differentiator against tenant-pay flows (mipropertyportal, FrontLobby).
Run as landing-page price tests and design-partner quotes before building billing.

---

## 7. Go-to-market channels in Ontario

| Channel | Segment | Notes | Priority |
|---|---|---|---|
| **Leasing teams at Toronto brokerages** (direct outreach; teams like the ones quoted in the press) | Realtors | Highest pain and volume; fast purchase; quotes become proof | 1 |
| **TRREB / OREA** education events, member-benefit programs, real-estate boards outside Toronto (Ottawa, Hamilton, KW, London) | Realtors | SingleKey already holds OREA; compete via local boards, brokerage CE sessions on "*Carola* and documented vetting"; RECO CE is a content angle | 2 |
| **Free LEASE browser toolkit** → upgrade | Small landlords | Existing asset; SEO on "fake pay stub Ontario", "Form 410 checklist", "can I ask for SIN Ontario" | 2 |
| **FRPO** supplier membership ($600/yr), RTA Seminars, PM Springfest, FE Magazine | PMs, REIT | Board = the large landlords; long cycle but credibility | 3 |
| **SOLO, OLA**, landlord Facebook groups, r/OntarioLandlord | Small/mid landlords | Peer trust; education content on the human-rights rules; avoid spam | 3 |
| **PM software partnerships** (mipropertyportal, liv.rent, Rentsync, Propvera; Yardi later) | PMs | Embed as "Ontario intake" step; export PDF/JSON first, API second | 3 (build-dependent) |
| **Real-estate lawyers and paralegals** (LTB practice) | Landlords, realtors | Referral and legal opinion; credibility for compliance claims | 4 |
| **CMRAO-licensed condo managers** | Condo-unit investors | Indirect; condo corp chargebacks are a pain [S1] | 4 |

---

## 8. Interview guide (validate pain ranking)

Screener: role (owner / PM / agent / broker), Ontario units or leases per year, current tools.

1. Walk me through your last lease-up, from listing to keys. Where did the time go?
2. How many applications did you get for it? How many did you look at closely?
3. Which documents do you ask every applicant for? Is it the same list every time? Who decided it?
4. Tell me about the last time a document didn't look right. What did you do, and how long did it take?
5. Have you ever discovered a problem only after move-in? What did it cost (rent, damage, legal, time)?
6. How do you confirm employment and income today? Do you phone employers? How do you get the number?
7. Which tools do you pay for now (SingleKey, FrontLobby, Certn, Yardi…)? What do you like and dislike?
8. When a tool gives you a score or a recommendation, how do you use it? Have you ever overridden it?
9. How do you make sure your screening meets Ontario human-rights rules (income ratios, newcomers, people
   on social assistance)? Has anyone ever challenged a refusal?
10. (Realtors) What do you hand your landlord client about the applicants? What happens if a tenant you
    placed turns out to be fraudulent? Have you heard of the *Carola* case?
11. (PMs/brokers) If an owner or a tribunal asked how you vetted a tenant 18 months ago, what could you show?
12. Where do applicant documents live after the decision? When are they deleted? Who can see them?
13. Have applicants refused to provide something or dropped out because of your process? How often?
14. In the current market (more listings, incentives), has your screening changed? Faster? Looser?
15. If a tool showed you *why* a pay stub looked inconsistent (with the evidence) but never told you
    approve/decline, would that be more or less useful than a score? Why?
16. Rank these by importance: catching fake documents; saving time; staying compliant; proof of due
    diligence; privacy/data in Canada; applicant experience; works with my existing software.
17. How do you prefer to pay: per applicant, per listing, monthly per seat, or per unit? What would you
    expect to pay?
18. Who else would need to approve buying this (broker of record, owner, IT)?
19. What would make you stop using a tool like this after the first month?
20. Who else should I talk to?

Score each interview on pain (1–5) per value proposition; target 15 interviews (6 realtors, 5 PMs, 4 landlords).

---

## 9. Open questions

- Exact SingleKey report wording (verdict/score?) and the scope of its document AI in Canada (pages returned
  403). Verify manually.
- DocuVerify traction, accuracy claims, and whether its "verdict + recommended action" has drawn any
  OHRC/HRTO attention.
- Whether RECO has leasing-specific identity-verification guidance (only sales guidance found [S44]).
- Whether Yardi's Nova Credit pay-stub fraud detection is live in Canada.
- Whether "misrepresentation on an application" supports any LTB remedy or civil claim: needs legal review
  before the "LTB evidence" message is used.
- The TransUnion Canada "30% always do a credit check" figure; the original page was unreachable.
- Applicant drop-off rates for document-heavy intake in Ontario: no data found.
- SOLO's current membership size and partner programs (only a 2022 figure of ~4,200 found).

---

## Sources (all accessed 2026-12-13)

- [S1] STOREYS, "Over 50% of screened applications fraudulent", 2024-10-24 — https://storeys.com/rental-applications-toronto-fraudulent/
- [S2] PayProp, "Fraudulent rental applications", 2024-12-09 — https://www.payprop.com/blog/fraudulent-rental-applications
- [S3] Globe and Mail, tenant fraud and title fraud, 2023-02-13 — https://www.theglobeandmail.com/investing/personal-finance/household-finances/article-tenant-fraud-real-estate/
- [S4] GRLLP, "Can a real estate agent be liable for a tenant's damages? Carola v. VIP Reality Inc.", 2025-02-03 — https://www.grllp.com/blog/Can-a-real-estate-agent-be-liable-for-a-tenant’s-damages-Carola-v.-VIP-Reality-Inc.-734
- [S5] Tribunals Ontario, LTB Contact / Application and Processing Timelines, updated 2026-11-30 — https://tribunalsontario.ca/ltb/contact/
- [S6] CP24/CTV, "GTHA rental vacancy surges, rents drop", 2026-04-27 — https://www.cp24.com/local/toronto/2026/04/27/gtha-rental-vacancy-surges-rents-drop-year-over-year/
- [S7] Money.ca, condo rental incentives (citing Urbanation Q3 2026) — https://money.ca/real-estate/condo-rental-income-purpose-built-incentives-retirees
- [S8] TRREB rental market reports — https://trreb.ca/market-data/rental-market-report/
- [S9] Checkr, "The state of rental fraud in 2026", 2026-09-10 — https://checkr.com/resources/articles/2026-rental-fraud-report
- [S10] DocuVerify blog, "How AI is making fake rental documents harder to spot" — https://docuverify.ca/blog/ai-fake-rental-documents-canada
- [S11] liv.rent, "liv.rent vs rentals.ca" (2026-09-16) and "liv.rent vs Zumper" — https://liv.rent/blog/renters/liv-rent-vs-rentals-ca/ ; https://liv.rent/blog/renters/liv-rent-vs-zumper-canada/
- [S12] DLA Piper, Canada draft consumer-driven banking regulations, 2026-08 — https://www.dlapiper.com/en/insights/publications/2026/08/preparing-for-open-banking-key-takeaways-from-canadas-draft-consumer-driven-banking-regulations
- [S13] Osler 2026 Legal Outlook, open banking — https://www.osler.com/en/insights/reports/2026-osler-legal-outlook/open-banking-in-canada-the-framework-is-in-place-the-work-begins-now/
- [S14] Property Copilot, "Tenant screening services in Canada compared (2026)", 2026-09-04 — https://www.propertycopilot.io/blog/tenant-screening-services-canada-compared
- [S15] Discrepancy AI × SingleKey press release, 2024-07-09 — https://www.businesswire.com/news/home/20240709589655/en
- [S16] SingleKey pricing breakdown (help centre) — https://intercom.help/singlekey-inc-b5dbefcc212f/en/articles/11833391-singlekey-pricing-breakdown-know-what-you-re-paying-for
- [S17] SingleKey × OREA partnership announcement — https://singlekey.com/en-ca/ownerkey/announcements/singlekey-partners-with-the-ontario-real-estate-association
- [S18] SingleKey enterprise / API — https://singlekey.com/en-us/enterprise ; Equifax partnership (2025-08-20) — https://www.fintech.ca/2025/08/20/singlekey-expands-equifax-partnership-to-transform-canadian-rental-market/
- [S19] FrontLobby, credit report cost in Canada — https://help.frontlobby.com/what-do-frontlobby-credit-reports-cost-in-canada
- [S20] Property Copilot comparison (FrontLobby, Certn prices) — same as S14
- [S21] FrontLobby, what does FrontLobby cost — https://help.frontlobby.com/what-does-frontlobby-cost
- [S22] Certn CA pricing — https://certn.co/pricing/
- [S23] RentZoro Express Screen release, 2026-02-04 — https://www.newsfilecorp.com/release/279977
- [S24] RentZoro on G2 / Product Hunt — https://www.g2.com/products/rentzoro/discuss ; https://www.producthunt.com/products/rentzoro
- [S25] Openroom tenant screening — https://openroom.ca/tenant-screening/
- [S26] LandlordEzy tenant screening Ontario — https://landlordezy.ca/tenant-screening-ontario
- [S27] mipropertyportal tenant screening — https://www.mipropertyportal.com/tenant-screening/
- [S28] liv.rent pricing — https://liv.rent/pricing
- [S29] Rentsync × Zumper partnership — https://rentsync.com/fr/resources/blog/rentsync-and-zumper-extend-exclusive-partnership-agreement-in-canada
- [S30] Yardi ID Verify expands to Canada — https://www.mannpublications.com/mannreport/2023/11/30/yardi-id-verify-expands-resident-screening-safeguards-to-canada/
- [S31] Yardi Resident Screening for Canada brochure — https://resources.yardi.com/documents/resident-screening-for-canada-brochure
- [S32] Yardi × Nova Credit fraud detection, 2025-04-22 — https://www.yardi.com/news/press-releases/yardi-enhances-fraud-detection-with-expanded-collaboration-with-nova-credit/
- [S33] liv.rent, "Property management software in Canada: 11 tools compared for 2026" — https://liv.rent/blog/landlords/the-best-property-management-software-in-canada/
- [S34] Snappt document fraud analysis — https://snappt.com/document-fraud-detection/
- [S35] DocuVerify home / pricing — https://docuverify.ca/
- [S36] Tenant Report Canada blog, 2026-05-09 — https://blog.tenantreport.one/2026/05/09/rental-application-fraud/
- [S37] Royal York Verified Tenant — https://royalyorkpropertymanagement.ca/royal-york-verified-tenant
- [S38] Ontario Landlords Association screening pages — https://ontariolandlords.org/blog/category/ontario-landlord-tenant-screening
- [S39] FRPO Membership Brochure 2026 (PDF) — https://frpo.org/client_assets/Ashley-2026/Membership-26/FRPO%20Membership%20Brochure%202026.pdf
- [S40] Commission norms (commercial sites, M/L) — https://filipesells.ca/who-pays-realtor-fees-when-renting/ ; https://lawyerinfo.ca/guides/ontario/landlord-tenant-ontario/how-much-does-a-landlord-typically-pay-a-real-estate-broker-to-find-a-tenant-in-ontario/
- [S41] OHRC, Policy on human rights and rental housing — https://www.ohrc.on.ca/en/policy-human-rights-and-rental-housing
- [S42] OHRC, minimum income criteria (Kearney v. Bramalea) — https://www.ohrc.on.ca/en/human-rights-and-rental-housing-ontario-background-paper/minimum-income-criteria
- [S43] OPC, Privacy in the landlord and tenant relationship — https://www.priv.gc.ca/en/privacy-topics/landlords-and-tenants/privacy-in-the-landlord-and-tenant-relationship/
- [S44] RECO, "Always verify identity", 2023-02-14 — https://reco.on.ca/news/always-verify-identity-to-protect-both-you-and-your-clients
- Also consulted: Ontario free driver's licence status check — https://www.ontario.ca/page/driving-and-road-safety ; OREA Form 410 overview — https://chexy.co/insider/all-about-the-ontario-rental-application-form-410
