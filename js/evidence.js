/* ======================= EVIDENCE FILE (ADR-006 6b) AND APPLICANT COPY (6c) ======================= */
// One model behind the report screen, its PDF and its JSON export. Pure; tested in tests/evidence-file.test.js.
//   header      unit, applicant, policy version, ruleset version (RULESET_VERSION in risk.js), generated at
//   disclaimer  fixed: "Automated signals for review. Not a determination of authenticity."
//   completeness evaluate(): n of m complete, what is missing (required documents included), things to collect
//   signals     fired signals: evidence text and a question each
//   rules       one line: how many rules ran, fired, passed, abstained (no documents: every rule abstains)
//   decision    the landlord's own decision and reason, labelled as theirs (never produced by LEASE)
//   footer      audit log head hash
// Applicant copy: the questions and missing items only, in neutral words. No points, bands, rule ids, evidence text.
const EVIDENCE_DISCLAIMER='Automated signals for review. Not a determination of authenticity.';

function evRules(risk,ids,ruleset){
  const all=ids||[]; const none=!risk||risk.band==='none';
  const fired=none?[]:[...new Set((risk.signals||[]).map(x=>x.id))];
  const passed=none?[]:all.filter(id=>!fired.includes(id));
  const abstained=none?all.slice():[];
  return {ruleset, fired, passed, abstained,
    line:all.length+' rules ran, the same for every applicant: '+fired.length+' fired, '+passed.length+' passed, '+abstained.length+' abstained.'};
}
function evidenceFileModel(o){
  const e=o.evaluation||{complete:0,total:0,missing:[]}; const r=o.risk||{band:'none',signals:[],completeness:[]};
  const ruleset=(typeof RULESET_VERSION!=='undefined'?RULESET_VERSION:r.version)||null;
  const ids=(typeof RISK_RULE_IDS!=='undefined')?RISK_RULE_IDS:[];
  const dec=o.decision||{};
  return {
    format:'lease-evidence-file', version:1,
    header:{title:'Evidence file', ref:o.ref||'', applicant:o.applicant||'', unit:o.unit||'', policyVersion:o.policyVersion!=null?o.policyVersion:null, ruleset, generatedAt:o.generatedAt||''},
    disclaimer:EVIDENCE_DISCLAIMER,
    completeness:{complete:e.complete, total:e.total, text:'Evidence: '+e.complete+' of '+e.total+' complete', missing:(e.missing||[]).slice(),
      toCollect:(r.completeness||[]).map(x=>({title:x.title, evidence:x.evidence||'', question:x.question||''}))},
    signals:(r.signals||[]).map(x=>({ruleId:x.id, points:x.points, title:x.title, evidence:x.evidence||'', question:x.question||'', source:x.source||null, ...(x.observe?{observe:true}:{}), ...(x.earlier?{earlierCheck:true}:{})})),
    rules:evRules(r,ids,ruleset),
    decision:{label:"Landlord's decision and reason", note:'Recorded by the landlord, in their own words. Not produced by LEASE.', text:String(dec.text||'').trim(), date:dec.date||''},
    footer:{auditHead:o.auditHead||null, auditEvents:o.auditEvents||0, note:'Audit log head (SHA-256). The log is tamper-evident, not tamper-proof.'}
  };
}
// Missing items the applicant can act on; the landlord's own steps (locking criteria) are left out.
function applicantMissingItem(m){
  if(/^Criteria/i.test(m)) return null;
  const d=m.match(/^Document:\s*(.+)$/); if(d) return 'Please send: '+d[1]+'.';
  if(/^Identity verification: ask for a current ID/.test(m)) return null; // covered by the question
  return 'Still to be completed: '+m+'.';
}
function applicantCopyModel(ef,o){
  const opt=o||{}; const items=[];
  const add=x=>{ if(x&&!items.includes(x)) items.push(x); };
  (ef.signals||[]).forEach(s=>add(s.question));
  (ef.completeness.toCollect||[]).forEach(x=>add(x.question));
  // With a unit policy the missing documents say what to send; the landlord's own check names would only repeat them.
  const miss=ef.completeness.missing||[], docs=miss.some(m=>/^Document:/.test(m));
  miss.filter(m=>!docs||/^Document:/.test(m)).forEach(m=>add(applicantMissingItem(m)));
  return {title:'Points to clarify', unit:ef.header.unit||'', applicant:ef.header.applicant||'', landlord:opt.landlord||'', date:opt.today||String(ef.header.generatedAt||'').slice(0,10),
    intro:'Thank you for your application. Before a decision is made, please help clarify the points below. Documents can be misread by software, so these are questions, not conclusions.',
    items,
    closing:['You are welcome to respond or explain any point in your own words.',
      'You can ask to see the information held about you for this application, and ask for a correction.']};
}
function applicantCopyText(m){
  const L=[m.title, ''];
  if(m.unit) L.push('Rental: '+m.unit);
  if(m.applicant) L.push('Applicant: '+m.applicant);
  if(m.date) L.push('Date: '+m.date);
  L.push('', m.intro, '');
  if(m.items.length) m.items.forEach((x,i)=>L.push((i+1)+'. '+x));
  else L.push('There is nothing to clarify at the moment.');
  L.push('');
  m.closing.forEach(x=>L.push(x));
  if(m.landlord) L.push('', m.landlord);
  return L.join('\n');
}

if (typeof module !== 'undefined' && module.exports) {
  const K = require('./risk.js');
  if (typeof RULESET_VERSION === 'undefined') { global.RULESET_VERSION = K.RULESET_VERSION; global.RISK_RULE_IDS = K.RISK_RULE_IDS; }
  module.exports = { EVIDENCE_DISCLAIMER, evidenceFileModel, applicantCopyModel, applicantCopyText };
}
