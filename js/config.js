/* ======================= CONFIG ======================= */
const CONSENTS = {
  credit:'Credit report',
  reference:'Contacting previous landlords / references',
  employment:'Contacting employer',
  public:'Public-records searches (LTB, courts, bankruptcy)',
  police:'Police record check (obtained by the applicant)'
};
// 'recorded' = a fact on file with no colour judgement (credit score, income amount: ADR-005 5b, 5c).
const STATUS_LABEL = {unchecked:'Not Yet Started', clear:'Verified', concern:'Issue Found', na:'Not provided', recorded:'Recorded'};
// The landlord's own decision (step 4), never LEASE's.
const DECISION_LABEL={offer:'Offered the unit', decline:'Not offered', wait:'Waiting for the applicant'};
const DIMS = [
  {key:'identity', short:'ID', name:'Identity verification', req:true, desc:'Sight a government photo ID and confirm the name matches the application.',
   sources:['Government photo ID sighted in person','ID copy supplied by applicant'], choose:true},
  {key:'credit', short:'Credit', name:'Credit report', req:true, consent:'credit', desc:'Option A (free): applicant uploads their own Equifax or TransUnion PDF — score is read automatically from the document. Option B (paid ~$25): you pull directly from a bureau or screening provider. Both require applicant consent. The score is recorded next to the minimum you stated; LEASE does not turn it into a pass or a fail.',
   sources:['Equifax Canada (applicant-supplied)','TransUnion Canada (applicant-supplied)','Equifax Canada (direct pull)','TransUnion Canada (direct pull)','FrontLobby','Certn','Naborly','Other licensed provider'], link:['Equifax Canada','https://www.equifax.ca']},
  {key:'income', short:'Income', name:'Income', req:true, desc:'Collected only together with a credit check, references and rental history (O. Reg. 290/98). Record the monthly amount from the documents. LEASE does not compare income with the rent, and no source of income (wages, ODSP, Ontario Works, EI, self-employment) counts against an applicant.',
   sources:['Recent paystubs','Employment letter','CRA Notice of Assessment','Bank statements']},
  {key:'employment', short:'Employer', name:'Employment verification', consent:'employment', desc:'Part 1 (always): employer, role, and salary read automatically from documents. Part 2 (optional): contact the employer directly — requires applicant consent.', sources:['Employment letter (auto-read)','Paystubs (auto-read)','Preliminary: payslip analysis and public web search','Employer contacted by phone/email']},
  {key:'contacts', short:'Contacts', name:'Emergency contacts', desc:'Call or text each emergency contact the applicant gave and confirm the details are real.',
   sources:['Called the contact','Texted the contact']},
  {key:'references', short:'Refs', name:'Rental history and landlord references', consent:'reference', refDim:true, desc:'Part 1 (always): tenancy details read automatically from uploaded lease. Part 2 (optional): contact the previous landlord — requires applicant consent.',
   sources:['Previous lease (auto-read)','Current landlord contacted','Previous landlord contacted']},
  {key:'ltb', short:'LTB', name:'LTB decisions (public record)', consent:'public', desc:'Look for Landlord and Tenant Board orders against the applicant. A confirmed arrears order is a point for you to review, never automatic, and the applicant should get a chance to respond.',
   sources:['LTB Open Data Catalogue','CanLII','Tribunals Ontario decisions search'], link:['CanLII','https://www.canlii.org']},
  {key:'court', short:'Courts', name:'Court records (civil / small claims)', consent:'public', desc:'Search for civil judgments relating to rent or property.',
   sources:['Ontario Courts Public Portal (Toronto region)','Justice Services Online (elsewhere in Ontario)','CanLII'], link:['Ontario Courts Public Portal','https://courts.ontario.ca/portal/home']},
  {key:'bankruptcy', short:'Bankr.', name:'Bankruptcy and insolvency', consent:'public', desc:'Check the federal insolvency record. A small fee applies on the government search.',
   sources:['OSB Bankruptcy and Insolvency search','Credit report public-records section'], link:['OSB records search (min. $8)','https://ised-isde.canada.ca/site/office-superintendent-bankruptcy/en/bankruptcy-and-insolvency-records-search/bankruptcy-and-insolvency-records-search']},
  {key:'police', short:'Police', name:'Police record check (applicant-supplied)', consent:'police', desc:'Optional. Only a check the applicant obtains and shares themselves, with written consent. Apply the same rule to every applicant.',
   sources:['Applicant-obtained police record check']}
];
