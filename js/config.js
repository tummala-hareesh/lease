/* ======================= CONFIG ======================= */
const STORE_KEY = 'tenantScreening:v1';
const REASONS = {
  credit_below_threshold:'Credit score below the minimum set in the locked criteria',
  income_insufficient:'Owner assessed that income does not cover the rent',
  reference_failed:'Reference / rental history check did not pass',
  reference_missing:'Reference check required by the criteria but not provided',
  identity_not_verified:'Identity could not be verified',
  other_documented:'Other (owner-documented justification)'
};
const CONSENTS = {
  credit:'Credit report',
  reference:'Contacting previous landlords / references',
  employment:'Contacting employer',
  public:'Public-records searches (LTB, courts, bankruptcy)',
  police:'Police record check (obtained by the applicant)'
};
const STATUS_LABEL = {unchecked:'Not checked', clear:'Clear', concern:'Concern', na:'Not provided'};
const OUTCOME_LABEL = {met:'Meets criteria', not_met:'Does not meet criteria', review:'Flagged for owner review', incomplete:'Incomplete'};
const DIMS = [
  {key:'identity', short:'ID', name:'Identity verification', req:true, desc:'Sight a government photo ID and confirm the name matches the application.',
   sources:['Government photo ID sighted in person','ID copy supplied by applicant'], choose:true},
  {key:'credit', short:'Credit', name:'Credit report', req:true, consent:'credit', desc:'Option A (free): applicant uploads their own Equifax or TransUnion PDF — score is read automatically from the document. Option B (paid ~$25): you pull directly from a bureau or screening provider. Both require applicant consent. Status is worked out from the minimum you locked.',
   sources:['Equifax Canada (applicant-supplied)','TransUnion Canada (applicant-supplied)','Equifax Canada (direct pull)','TransUnion Canada (direct pull)','FrontLobby','Certn','Naborly','Other licensed provider'], link:['Equifax Canada','https://www.equifax.ca']},
  {key:'income', short:'Income', name:'Income and affordability', req:true, desc:'Collected only alongside the credit check (O. Reg. 290/98). Answer yes/no: does income cover the rent? The rent-to-income number is information only and never decides the outcome.',
   sources:['Recent paystubs','Employment letter','CRA Notice of Assessment','Bank statements']},
  {key:'employment', short:'Employer', name:'Employment verification', consent:'employment', desc:'Part 1 (always): employer, role, and salary read automatically from documents. Part 2 (optional): contact the employer directly — requires applicant consent.', sources:['Employment letter (auto-read)','Paystubs (auto-read)','Preliminary: payslip analysis and public web search','Employer contacted by phone/email']},
  {key:'references', short:'Refs', name:'Rental history and landlord references', consent:'reference', refDim:true, desc:'Part 1 (always): tenancy details read automatically from uploaded lease. Part 2 (optional): contact the previous landlord — requires applicant consent.',
   sources:['Previous lease (auto-read)','Current landlord contacted','Previous landlord contacted']},
  {key:'ltb', short:'LTB', name:'LTB decisions (public record)', consent:'public', desc:'Look for Landlord and Tenant Board orders against the applicant. A confirmed arrears order is flagged for your review, not an automatic fail, and the applicant should get a chance to respond.',
   sources:['LTB Open Data Catalogue','CanLII','Tribunals Ontario decisions search'], link:['CanLII','https://www.canlii.org']},
  {key:'court', short:'Courts', name:'Court records (civil / small claims)', consent:'public', desc:'Search for civil judgments relating to rent or property.',
   sources:['Ontario Courts Public Portal (Toronto region)','Justice Services Online (elsewhere in Ontario)','CanLII'], link:['Ontario Courts Public Portal','https://courts.ontario.ca/portal/home']},
  {key:'bankruptcy', short:'Bankr.', name:'Bankruptcy and insolvency', consent:'public', desc:'Check the federal insolvency record. A small fee applies on the government search.',
   sources:['OSB Bankruptcy and Insolvency search','Credit report public-records section'], link:['OSB records search (min. $8)','https://ised-isde.canada.ca/site/office-superintendent-bankruptcy/en/bankruptcy-and-insolvency-records-search/bankruptcy-and-insolvency-records-search']},
  {key:'police', short:'Police', name:'Police record check (applicant-supplied)', consent:'police', desc:'Optional. Only a check the applicant obtains and shares themselves, with written consent. Apply the same rule to every applicant.',
   sources:['Applicant-obtained police record check']}
];
