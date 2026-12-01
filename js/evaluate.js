/* ======================= EVALUATION ======================= */
function dimStatus(s,key){
  if(key==='credit'){ if(s.credit.score===''||s.credit.score==null||!s.criteria.lockedAt) return 'unchecked'; return Number(s.credit.score)>=Number(s.criteria.minCredit)?'clear':'concern'; }
  if(key==='income'){ return s.income.sufficient==='yes'?'clear':s.income.sufficient==='no'?'concern':'unchecked'; }
  return (s.checks[key]&&s.checks[key].status)||'unchecked';
}
function consentOK(s,d){ return !d.consent || (s.consents[d.consent]&&s.consents[d.consent].given); }
function r2i(s){ const r=Number(s.rental.rent), i=Number(s.income.monthly); return (r>0&&i>0)?Math.round(r/i*100):null; }
function evaluate(s){
  const reasons=[], flags=[], missing=[];
  const st=k=>dimStatus(s,k);
  if(!s.criteria.lockedAt) missing.push('Criteria not locked yet');
  if(st('identity')==='unchecked') missing.push('Identity verification'); else if(st('identity')!=='clear') reasons.push('identity_not_verified');
  if(st('credit')==='unchecked') missing.push('Credit report'); else if(st('credit')==='concern') reasons.push('credit_below_threshold');
  if(st('income')==='unchecked') missing.push('Income and affordability'); else if(st('income')==='concern') reasons.push('income_insufficient');
  const rs=st('references');
  if(s.criteria.refRequired){
    if(rs==='unchecked') missing.push('Rental history and landlord references');
    else if(rs==='na') reasons.push('reference_missing');
    else if(rs==='concern') reasons.push('reference_failed');
  } else if(rs==='concern') flags.push('Rental history and landlord references');
  DIMS.forEach(d=>{ if(['employment','ltb','court','bankruptcy','police'].includes(d.key) && st(d.key)==='concern') flags.push(d.name); });
  if(s.docCheck && ['warn','high','unassessable'].includes(s.docCheck.tier) && !isSourceVerified(s)) flags.push('Credit report authenticity not confirmed');
  if(s.docCheck && !(s.attestation&&s.attestation.given)) flags.push('Applicant attestation for the credit report not recorded');
  let computed = missing.length?'incomplete':(reasons.length?'not_met':(flags.length?'review':'met'));
  const ov=s.override||{};
  const overridden = !!(ov.outcome && (ov.justification||'').trim().length>=10 && computed!=='incomplete');
  const final = overridden ? ov.outcome : computed;
  return {computed, final, overridden, reasons, flags, missing};
}
