/* ======================= REALTOR SUMMARY (one page) ======================= */
// For an agent to hand a landlord client. Minimum data: names, address, which checks were done, the evidence status
// (n of m complete, k signals to review; never an outcome, ADR-005 5a) and the titles of document signals. Never: credit score, income figures, SIN, date of birth, account numbers or
// document text. RECO: anything an agent hands out identifies the registrant and the brokerage. Pure model is
// tested in tests/realtor.test.js; the PDF drawing runs in the browser with jsPDF. It is the short variant of the evidence
// file (ADR-006 6b): ruleset, policy version and the fixed signals disclaimer; never the landlord's decision or an outcome.
const REALTOR_DISCLAIMER='Information only, prepared from documents the applicant supplied, read on the agent\'s device (not stored or sent anywhere). '
 +'It is not a guarantee of tenancy performance and not legal advice. The landlord makes the decision and must apply the same criteria to every applicant.';
function realtorSummary(o){
  const a=o.agent||{};
  if(!(a.name&&String(a.name).trim())||!(a.brokerage&&String(a.brokerage).trim())){ const e=new Error('Add your name and brokerage in Settings first (RECO requires both on anything you hand out).'); e.code='agent_required'; throw e; }
  const r=o.risk||{band:'none',signals:[]};
  const label=r.band==='none'?'No documents checked':({low:'Low',medium:'Medium',high:'High'})[r.band];
  return {
    title:'Applicant document check: summary', date:o.today, applicant:o.applicantName||'', property:o.property||'', evidence:o.evidence||'',
    checks:(o.checks||[]).map(c=>({name:c.name, status:c.status})),
    risk:{label, items:(r.signals||[]).map(s=>s.title), rules:r.version||''},
    ruleset:o.ruleset||r.version||'', policyVersion:o.policyVersion!=null?o.policyVersion:null, signalsDisclaimer:o.signalsDisclaimer||'',
    footer:['Prepared by '+a.name+(a.reco?' (RECO registration '+a.reco+')':'')+', '+a.brokerage,
      [a.phone,a.email].filter(Boolean).join(' · ')].filter(Boolean),
    disclaimer:REALTOR_DISCLAIMER,
  };
}
function buildRealtorPdf(m, JsPDF){
  const doc=new JsPDF({unit:'pt',format:'letter'}); const M=54, W=612, CW=W-2*M; let y=64;
  const INK=[28,43,57], MUT=[107,102,89];
  const t=(s,o)=>{ o=o||{}; doc.setFont('helvetica',o.bold?'bold':'normal'); doc.setFontSize(o.size||10); doc.setTextColor(...(o.color||INK));
    const ls=doc.splitTextToSize(pdfClean(s),CW); doc.text(ls,M,y); y+=ls.length*(o.size||10)*1.35+(o.gap==null?4:o.gap); };
  t(m.title,{size:16,bold:true,gap:6}); t('Date: '+m.date,{color:MUT});
  t('Applicant: '+m.applicant,{size:11,bold:true,gap:2}); t('Rental: '+m.property,{gap:10});
  t(m.evidence||'Evidence: not started',{size:11,bold:true,gap:2}); t('The landlord decides. This summary is not a recommendation.',{color:MUT,gap:10});
  t('Checks',{size:12,bold:true,gap:2}); m.checks.forEach(c=>t(c.name+': '+c.status,{gap:1})); y+=8;
  t('Document check: '+m.risk.label+(m.ruleset?' (rules '+m.ruleset+')':'')+(m.policyVersion!=null?' | unit policy v'+m.policyVersion:''),{size:12,bold:true,gap:2});
  if(m.signalsDisclaimer) t(m.signalsDisclaimer,{color:MUT,gap:4});
  if(m.risk.items.length){ t('Points to verify with the applicant:',{color:MUT,gap:2}); m.risk.items.forEach(i=>t('- '+i,{gap:1})); }
  y=Math.max(y+16,640); doc.setDrawColor(201,194,179); doc.line(M,y,W-M,y); y+=14;
  m.footer.forEach(f=>t(f,{size:9,bold:true,gap:1})); y+=4; t(m.disclaimer,{size:8,color:MUT,gap:2}); t('Made with LEASE, a free Ontario landlord toolkit.',{size:8,color:MUT});
  return doc;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { realtorSummary, REALTOR_DISCLAIMER };
