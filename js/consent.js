/* ======================= CONSENT FIRST (ADR-005 5f) ======================= */
// LEASE generates a per-purpose consent form for the applicant to sign; the landlord records "consent received" per
// purpose (date + how). A document whose purpose has no recorded consent is not read. Pure; tests/consent.test.js.
//
//   s.consentPurposes = {identity:{date, how, recordedAt} | {withdrawnAt}, credit:…, …}   (new screenings: {})
//   s.consents        = the v1 per-check consents {credit, reference, employment, public, police: {given, at}}
//                       still written (mirrored) so the checks and the v1 rollback copy keep working.
//   consentStatus(s): an explicit purpose record wins; otherwise the v1 consents map onto purposes:
//       credit ─▶ credit + income (income was read alongside the credit consent) · reference ─▶ references
//       employment ─▶ employment · public ─▶ public
//       identity ─▶ given for screenings made before purposes existed (no s.consentPurposes) once any v1 consent was
//                   given: ID was read then without a separate consent. New screenings record identity explicitly.
// Audit events carry the purposes and the method only: no names.
const CONSENT_PURPOSES=[
  {key:'identity', label:'Identity', collects:'Your name, photo and the expiry date on a government photo ID, to confirm who is applying.'},
  {key:'credit', label:'Credit check', collects:'A credit report from Equifax or TransUnion: score, accounts, payment history and public records on the report.'},
  {key:'references', label:'References and rental history', collects:'Your previous lease, and contacting your current or previous landlord about your tenancy.'},
  {key:'income', label:'Income', collects:'Pay stubs, an employment letter, a CRA Notice of Assessment or T4, or bank statements, to record your income.'},
  {key:'employment', label:'Employment contact', collects:'Contacting your employer to confirm your job and pay.'},
  {key:'public', label:'Public records', collects:'Searches of public records: Landlord and Tenant Board decisions, court records, the federal insolvency register; a police record check only if you choose to give one.'}
];
const DOC_PURPOSE={id:'identity', credit:'credit', paystub:'income', letter:'income', bank:'income', noa:'income', t4:'income', lease:'references', osb:'public', court:'public', police:'public'};
const CONSENT_HOW={paper:'Signed paper form', esign:'E-signature', email:'Email reply'};
const CONSENT_V1_KEY={credit:'credit', references:'reference', employment:'employment', public:'public'};
const CONSENT_FROM_V1={credit:['credit','income'], reference:['references'], employment:['employment'], public:['public']};

function consentError(code,msg){ const e=new Error(msg); e.code=code; return e; }
function consentLabel(k){ const p=CONSENT_PURPOSES.find(x=>x.key===k); return p?p.label:k; }
function v1Given(s,k){ return !!(s&&s.consents&&s.consents[k]&&s.consents[k].given); }
function consentStatus(s){
  const rec=(s&&s.consentPurposes)||{}, legacyScreening=!(s&&s.consentPurposes);
  const anyV1=Object.keys(CONSENT_FROM_V1).some(k=>v1Given(s,k));
  const out={};
  for(const p of CONSENT_PURPOSES){
    const r=rec[p.key];
    if(r){ out[p.key]=r.withdrawnAt?{given:false, withdrawnAt:r.withdrawnAt}:{given:true, date:r.date, how:r.how, recordedAt:r.recordedAt, legacy:!!r.legacy}; continue; }
    const from=Object.keys(CONSENT_FROM_V1).filter(k=>CONSENT_FROM_V1[k].includes(p.key)&&v1Given(s,k));
    if(from.length){ out[p.key]={given:true, legacy:true, date:String(s.consents[from[0]].at||'').slice(0,10), how:null}; continue; }
    if(p.key==='identity'&&legacyScreening&&anyV1){ out[p.key]={given:true, legacy:true, date:null, how:null}; continue; }
    out[p.key]={given:false};
  }
  return out;
}
function consentGate(s,type){
  const purpose=DOC_PURPOSE[type]; if(!purpose) return {ok:true, purpose:null};
  if(consentStatus(s)[purpose].given) return {ok:true, purpose};
  return {ok:false, purpose, message:'Not read: record the applicant\'s consent for "'+consentLabel(purpose)+'" first (Setup > Applicant consent). Nothing from the file was kept.'};
}
// First explicit record on a screening made before purposes existed: keep its implied identity consent.
function ensurePurposes(s){
  if(s.consentPurposes) return s.consentPurposes;
  const id=consentStatus(s).identity;
  s.consentPurposes={};
  if(id.given) s.consentPurposes.identity={date:null, how:'v1', recordedAt:null, legacy:true};
  return s.consentPurposes;
}
function recordConsent(d,s,f,at){
  const purposes=[...new Set((f&&f.purposes)||[])];
  if(!purposes.length||purposes.some(k=>!CONSENT_PURPOSES.some(p=>p.key===k))) throw consentError('no_purpose','Tick at least one purpose the applicant consented to.');
  const how=f&&f.how; if(!CONSENT_HOW[how]) throw consentError('how','Choose how the consent was received.');
  const date=String((f&&f.date)||'').slice(0,10); if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw consentError('date','Enter the date the consent was received.');
  const order=CONSENT_PURPOSES.map(p=>p.key).filter(k=>purposes.includes(k));
  ensurePurposes(s);
  if(!s.consents) s.consents={};
  for(const k of order){ s.consentPurposes[k]={date, how, recordedAt:at}; if(CONSENT_V1_KEY[k]) s.consents[CONSENT_V1_KEY[k]]={given:true, at}; }
  return appendAudit(d,{type:'consent_recorded', ref:'screening:'+s.id, purposes:order, how, date},at);
}
function withdrawConsent(d,s,purpose,at){
  if(!CONSENT_PURPOSES.some(p=>p.key===purpose)) throw consentError('no_purpose','Unknown purpose.');
  ensurePurposes(s);
  s.consentPurposes[purpose]={withdrawnAt:at};
  if(CONSENT_V1_KEY[purpose]&&s.consents) s.consents[CONSENT_V1_KEY[purpose]]={given:false, at:null};
  return appendAudit(d,{type:'consent_withdrawn', ref:'screening:'+s.id, purposes:[purpose]},at);
}
// The v1 per-check checkbox (Checks step) records consent for the purposes it maps to. Ticking it clears an earlier
// withdrawal of those purposes; unticking records a withdrawal. Police (no purpose of its own) is not logged.
function v1ConsentPurposes(k){ return (CONSENT_FROM_V1[k]||[]).slice(); }
function toggleV1Consent(d,s,k,on,at){
  if(!s.consents) s.consents={};
  s.consents[k]=on?{given:true, at}:{given:false, at:null};
  const ps=v1ConsentPurposes(k); if(!ps.length) return null;
  const cp=ensurePurposes(s);
  ps.forEach(p=>{ if(on){ if(cp[p]&&cp[p].withdrawnAt) delete cp[p]; } else cp[p]={withdrawnAt:at}; });
  return appendAudit(d,on?{type:'consent_recorded', ref:'screening:'+s.id, purposes:ps, how:'checkbox'}:{type:'consent_withdrawn', ref:'screening:'+s.id, purposes:ps},at);
}

const CONSENT_BLANK='______________________________';
function consentFormModel(o){
  const v=x=>String(x||'').trim()||CONSENT_BLANK;
  return {
    title:'Consent to collect and use your information for this rental application',
    applicant:v(o.applicant), unit:v(o.unit), landlord:v(o.landlord), date:o.today||'',
    intro:'The landlord named above uses LEASE, a free tool that runs on the landlord\'s own device, to review rental applications. '
      +'Tick each purpose you agree to. You can agree to some and not others; the landlord will tell you if something you did not agree to is needed to consider your application.',
    purposes:CONSENT_PURPOSES.map(p=>({key:p.key, label:p.label, collects:p.collects})),
    notes:[
      'There is no fee for this application or for any check.',
      'You do not need to give your Social Insurance Number (SIN). If a document shows it, you may cover it; LEASE removes it when reading.',
      'Your information is used only to consider this application, and the same criteria are applied to every applicant.'
    ],
    retention:'If you are not offered the unit, your personal information is deleted 90 days after the landlord\'s decision. '
      +'A short record with no names or numbers (the decision date, which documents were received, which checks were run and that a reason was recorded) is kept for 1 year, then deleted. '
      +'If you become the tenant, your file stays with your tenancy.',
    rights:[
      'You can withdraw your consent at any time by telling the landlord. Anything already done stays done; nothing new is collected for that purpose.',
      'You can ask to see the information the landlord holds about you, and ask for a correction.',
      'You will get a chance to explain any point that comes up before the landlord decides.'
    ],
    signature:['Applicant Signature','Date','Landlord Signature','Date']
  };
}

if (typeof module !== 'undefined' && module.exports) {
  if (typeof appendAudit === 'undefined') global.appendAudit = require('./audit.js').appendAudit;
  module.exports = { CONSENT_PURPOSES, DOC_PURPOSE, CONSENT_HOW, consentStatus, consentGate, recordConsent, withdrawConsent, v1ConsentPurposes, toggleV1Consent, consentFormModel };
}
