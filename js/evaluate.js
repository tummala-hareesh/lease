/* ======================= EVALUATION: EVIDENCE STATUS ======================= */
// ADR-005 5a: LEASE never decides. evaluate() reports how much of the required evidence is on file and how many
// points need the landlord's review; the landlord records their own decision and reason (s.decision).
// Older saved screenings may still hold an override and an income yes/no: they stay in storage, unused.
//   dimStatus: unchecked | clear | concern | na  (checks the landlord recorded)
//              recorded  (a fact with no judgement: credit score, monthly income; ADR-005 5b, 5c)
function incomeAllowed(s){
  // O. Reg. 290/98 s.1: income information only together with credit checks, references and rental history.
  // A credit check is always part of the criteria; references and rental history must be too.
  const c=s.criteria||{}; return !!(c.lockedAt && c.refRequired!==false);
}
function dimStatus(s,key){
  const ck=s.checks&&s.checks[key]; if(ck&&ck.mark) return ck.status; // the landlord's Verified / Issue Found (js/stages.js)
  if(key==='credit'){ const v=s.credit&&s.credit.score; return (v===''||v==null||!s.criteria.lockedAt)?'unchecked':'recorded'; }
  if(key==='income'){ const v=s.income&&s.income.monthly; return (!incomeAllowed(s)||v===''||v==null)?'unchecked':'recorded'; }
  return (s.checks&&s.checks[key]&&s.checks[key].status)||'unchecked';
}
// "Score 612 · your stated minimum 650": a fact next to the landlord's own number, never a pass/fail (5b).
function creditFactLine(s){
  const v=s.credit&&s.credit.score; if(v===''||v==null) return '';
  const m=s.criteria&&s.criteria.minCredit;
  return 'Score '+v+((m===''||m==null)?'':' · your stated minimum '+m);
}
function consentOK(s,d){ return !d.consent || (s.consents[d.consent]&&s.consents[d.consent].given); }
// Required evidence: identity, credit, references/rental history and income; income and references drop out only
// for older screenings locked with references off (then income may not be collected at all).
function isMust(s,d){ const refs=!(s.criteria&&s.criteria.refRequired===false); return d.key==='income' ? refs : (!!d.req || (!!d.refDim && refs)); }
function idExpired(s){ const id=(s.docs||[]).find(d=>d.type==='id'); return !!(id&&id.f&&id.f.expiry&&id.f.expiry<todayISO()); }
function evaluate(s){
  const flags=[], missing=[]; let complete=0, total=1;
  const st=k=>dimStatus(s,k);
  if(s.criteria&&s.criteria.lockedAt) complete++; else missing.push('Criteria not locked yet');
  DIMS.filter(d=>isMust(s,d)).forEach(d=>{
    total++; const v=st(d.key);
    if(v==='unchecked') missing.push(d.key==='identity'&&idExpired(s)?'Identity verification: ask for a current ID (the one supplied has expired)':d.name);
    else { complete++; if(v==='na') flags.push(d.name+': not provided'); }
  });
  // Required documents from the unit policy (5d): one evidence item per type, complete once a document of that
  // type has been read. Older and unlinked screenings have no requiredDocs and keep the count above.
  if(Array.isArray(s.requiredDocs)){
    const read=new Set((s.docs||[]).map(d=>d.type).concat(typeof pipelineDocTypes==='function'?pipelineDocTypes(s):[])); // B11: either reader
    s.requiredDocs.forEach(t=>{ total++; if(read.has(t)) complete++; else missing.push('Document: '+((typeof DOC_TYPES!=='undefined'&&DOC_TYPES[t])||t)); });
  }
  DIMS.forEach(d=>{ if(st(d.key)==='concern') flags.push(d.name); });
  if(s.docCheck && ['warn','high','unassessable'].includes(s.docCheck.tier) && !isSourceVerified(s)) flags.push('Credit report authenticity not confirmed');
  if(s.docCheck && !(s.attestation&&s.attestation.given)) flags.push('Applicant attestation for the credit report not recorded');
  const risk=(typeof riskOf==='function')?riskOf(s):null;
  const docSignals=risk?risk.signals.length:0;
  return {complete, total, missing, flags, docSignals, signalsToReview:flags.length+docSignals};
}
// "Evidence: 5 of 6 complete · 2 signals to review"; short form for list chips: "5 of 6 · 2 to review".
function evidenceText(e,short){
  const k=e.signalsToReview;
  if(short) return e.complete+' of '+e.total+(k?' · '+k+' to review':'');
  return 'Evidence: '+e.complete+' of '+e.total+' complete · '+k+' signal'+(k===1?'':'s')+' to review';
}
function evidenceClass(e){ return e.missing.length?'c-unchecked':(e.signalsToReview?'c-review':'c-recorded'); }
function needsReview(s){ const e=evaluate(s); return !!(e.missing.length||e.signalsToReview); }
