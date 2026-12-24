/* ======================= SCREENING STAGES (pure) ======================= */
// The five stages a landlord works through. Each shows only the facts that matter, read from the documents, and
// takes the landlord's own Verified / Issue Found mark (stored as pass / fail). The mark is the landlord's decision for that stage, not LEASE's: it
// overrides LEASE's own signals for the stage and is stored as the check's result (s.checks[dim]). Issue Found needs a
// reason; the audit event records the stage and the mark only, never the reason or a name.
// Facts: [{label, value, st}] with st ok | warn | bad | todo | info (the same marks as the section checklists).
const STAGES=[
  {key:'identity', dim:'identity', name:'Identity', checks:'Driver\'s licence authenticity, name and expiry.',
   online:{label:'Check the licence status (ServiceOntario)', url:'https://www.ontario.ca/page/drivers-licence', copy:'licence'}},
  {key:'credit', dim:'credit', name:'Credit report', checks:'Name, credit bureau, date of the credit pull and score.', online:null,
   offline:'Equifax and TransUnion offer no public way to check a report. LEASE reads it on this device and checks the file for signs of editing.'},
  {key:'employment', dim:'employment', name:'Employment', checks:'Search the employer online and look for the pay in the bank statements.', online:{label:'Search the employer', search:true}},
  {key:'payslips', dim:'income', name:'Payslips', checks:'Name, pay period and monthly pay.', online:null},
  {key:'contacts', dim:'contacts', name:'Emergency contacts', checks:'The details are real: call or text each contact.', online:{label:'Call or text', phone:true}}
];
const STAGE_MARK_STATUS={pass:'clear', fail:'concern'};
function stageOf(key){ const st=STAGES.find(x=>x.key===key); if(!st){ const e=new Error('Unknown stage '+key); e.code='unknown_stage'; throw e; } return st; }
function stageDocs(s,type){ return (s.docs||[]).filter(d=>d&&d.type===type); }
function stageAge(iso,today){ return Math.round((Date.parse(today+'T12:00:00Z')-Date.parse(String(iso).slice(0,10)+'T12:00:00Z'))/86400000); }
function stageMoney(n){ return '$'+Math.round(Number(n)).toLocaleString('en-CA'); }
const NAME_ST={match:'ok', partial:'warn', mismatch:'bad'};
function nameFact(h,applicant,found,where){
  if(!found) return {label:'Name', value:'Not read from the '+where, st:'todo'};
  const m=h.nameMatch(applicant,found);
  return {label:'Name', value:found+(m==='match'?' (matches the application)':m==='partial'?' (partly matches)':m==='mismatch'?' (does not match the application)':''), st:NAME_ST[m]||'info'};
}

// North American numbers: 10 digits (an optional leading 1); area code and exchange never start with 0 or 1.
function phoneCheck(raw){
  let d=String(raw||'').replace(/\D/g,''); if(d.length===11&&d[0]==='1') d=d.slice(1);
  if(d.length!==10) return {ok:false, reason:'Needs 10 digits'};
  if(!/^[2-9]\d{2}[2-9]\d{6}$/.test(d)) return {ok:false, reason:'Not a valid North American number'};
  return {ok:true, display:'('+d.slice(0,3)+') '+d.slice(3,6)+'-'+d.slice(6), tel:'+1'+d};
}

function stageFacts(s,key,h){
  stageOf(key); const today=h.today, A=(s.applicant&&s.applicant.name)||'';
  if(key==='identity'){
    const d=stageDocs(s,'id')[0];
    if(!d) return [{label:'Authenticity', value:'No ID added yet', st:'todo'},{label:'Name', value:'No ID added yet', st:'todo'},{label:'Expiry', value:'No ID added yet', st:'todo'}];
    const f=d.f||{}, n=h.idSignals||0;
    const auth=f.mrzValid===false?{value:'Machine-readable zone check failed', st:'bad'}
      :n?{value:n+' point'+(n===1?'':'s')+' to verify (see Result)', st:'warn'}
      :{value:(f.kind||'ID')+': no signs of editing found', st:'ok'};
    const exp=!f.expiry?{value:'Not read', st:'warn'}:f.expiry<today?{value:'Expired '+f.expiry+': ask for a current ID', st:'bad'}:{value:'Valid to '+f.expiry, st:'ok'};
    return [Object.assign({label:'Authenticity'},auth), nameFact(h,A,f.name,'ID'), Object.assign({label:'Expiry'},exp)];
  }
  if(key==='credit'){
    const d=stageDocs(s,'credit')[0], f=(d&&d.f)||{};
    const score=(s.credit&&s.credit.score!==''&&s.credit.score!=null)?s.credit.score:f.score; const min=s.criteria&&s.criteria.minCredit;
    if(!d&&(score===''||score==null)) return ['Name','Bureau','Date pulled','Score'].map(l=>({label:l, value:'No credit report added yet', st:'todo'}));
    const age=f.reportDate?stageAge(f.reportDate,today):null;
    return [
      {label:'Name', value:d&&d.nameHit===true?'Applicant\'s name found in the report':d&&d.nameHit===false?'Applicant\'s name not found in the report':'Not compared', st:d&&d.nameHit===true?'ok':d&&d.nameHit===false?'warn':'todo'},
      {label:'Bureau', value:f.bureau||'Not read', st:f.bureau?'ok':'warn'},
      {label:'Date pulled', value:f.reportDate?f.reportDate+(age<=30?' (within 30 days)':' ('+age+' days old)'):'Not read', st:f.reportDate?(age<=30?'ok':'warn'):'warn'},
      {label:'Score', value:(score===''||score==null)?'Not read':String(score)+((min===''||min==null)?'':' · your minimum '+min), st:(score===''||score==null)?'todo':((min===''||min==null)?'info':(Number(score)>=Number(min)?'ok':'warn'))}
    ];
  }
  if(key==='payslips'){
    const ps=stageDocs(s,'paystub');
    if(!ps.length) return ['Name','Pay period','Monthly pay'].map(l=>({label:l, value:'No payslips added yet', st:'todo'}));
    const names=ps.map(d=>d.f&&d.f.employee).filter(Boolean); const ms=names.map(n=>h.nameMatch(A,n));
    const nm=!names.length?{label:'Name', value:'Not read from the payslips', st:'todo'}
      :Object.assign(nameFact(h,A,names[0],'payslips'), {st:ms.includes('mismatch')?'bad':ms.includes('partial')?'warn':'ok'});
    const last=ps.slice().sort((a,b)=>String((b.f||{}).payDate||'').localeCompare(String((a.f||{}).payDate||'')))[0].f||{};
    const per=last.periodStart&&last.periodEnd?last.periodStart+' to '+last.periodEnd:(last.periodEnd||last.payDate||'Not read');
    const recent=last.payDate&&stageAge(last.payDate,today)<=60;
    const set=s.income&&s.income.monthly!==''&&s.income.monthly!=null; const mo=ps.map(d=>d.f&&d.f.monthly).filter(x=>x>0);
    const monthly=set?Number(s.income.monthly):(mo.length?mo.reduce((a,b)=>a+b,0)/mo.length:null);
    return [nm,
      {label:'Pay period', value:per+' · '+ps.length+' payslip'+(ps.length===1?'':'s'), st:recent?(ps.length>=2?'ok':'warn'):'warn'},
      {label:'Monthly pay', value:monthly?stageMoney(monthly)+(set?'':' (average of the payslips)'):'Not read', st:monthly?'ok':'todo'}];
  }
  if(key==='employment'){
    const D=s.docs||[], lt=D.find(d=>d.type==='letter'), ps=D.filter(d=>d.type==='paystub'), bk=D.find(d=>d.type==='bank');
    const emp=(lt&&lt.f&&lt.f.employer)||(ps[0]&&ps[0].f&&ps[0].f.employer)||'';
    const searched=!!((s.pack&&s.pack.opened&&s.pack.opened.employer)||s.prelim);
    const nets=ps.map(d=>d.f&&d.f.net).filter(Boolean);
    const dep=!bk?{value:'No bank statement added', st:'todo'}:!nets.length?{value:'No payslip net pay to compare', st:'todo'}
      :nets.some(n=>((bk.f&&bk.f.payroll)||[]).some(p=>Math.abs(p.amt-n)/n<0.03))?{value:'A deposit matches a payslip\'s net pay', st:'ok'}
      :{value:'No deposit matches a payslip\'s net pay', st:'warn'};
    return [{label:'Employer', value:emp||'Not read from the documents', st:emp?'ok':'todo'},
      {label:'Online search', value:searched?'Searched':'Not searched yet', st:searched?'ok':'todo'},
      Object.assign({label:'Bank deposits'},dep)];
  }
  // contacts
  const C=(s.contacts||[]).filter(c=>c&&(c.name||c.phone||c.relation));
  if(!C.length) return [{label:'Contacts', value:'None added yet', st:'todo'}];
  const own=phoneCheck(s.applicant&&s.applicant.phone);
  return C.map((c,i)=>{ const p=phoneCheck(c.phone);
    const who=(c.name||'(no name)')+(c.relation?' ('+c.relation+')':'');
    if(!c.name) return {label:'Contact '+(i+1), value:who+' · a name is needed', st:'bad'};
    if(!p.ok) return {label:'Contact '+(i+1), value:who+' · phone: '+p.reason, st:'bad'};
    if(own.ok&&own.tel===p.tel) return {label:'Contact '+(i+1), value:who+' · '+p.display+' is the same as the applicant\'s number', st:'bad'};
    return {label:'Contact '+(i+1), value:who+' · '+p.display, st:'ok', tel:p.tel};
  });
}

// A result LEASE worked out itself (document reader, employer check, LTB search) stays Pending until the landlord marks it
// or sets the result. `auto` says who set it; results saved before the tag are told apart by the note LEASE writes.
function autoResult(ck){
  if(!ck||ck.mark||(ck.status!=='clear'&&ck.status!=='concern')) return false;
  if(ck.auto!==undefined) return !!ck.auto;
  const note=String(ck.note||'');
  return ck.source==='LTB Open Data Catalogue (Order Catalogue CSV)'||(/^Auto-read/.test(note)&&!/Confirmed directly by the owner/.test(note));
}
// A result the landlord recorded before stages existed (clear / concern) counts as Verified / Issue Found.
function stageMark(s,key){ const ck=s.checks&&s.checks[stageOf(key).dim]; return ck&&!autoResult(ck)?(ck.mark||({clear:'pass',concern:'fail'})[ck.status]||null):null; }
function markStage(s,key,mark,reason,at){
  const st=stageOf(key);
  if(!STAGE_MARK_STATUS[mark]){ const e=new Error('Mark must be pass or fail'); e.code='bad_mark'; throw e; }
  const why=String(reason||'').trim();
  if(mark==='fail'&&why.length<3){ const e=new Error('Give a short reason for Issue Found'); e.code='reason_required'; throw e; }
  s.checks=s.checks||{};
  s.checks[st.dim]={status:STAGE_MARK_STATUS[mark], mark, reason:why, date:String(at).slice(0,10), at, source:'Marked by the landlord'};
  return {type:'stage_marked', ref:'screening:'+s.id, stage:key, mark};
}
// The same mark on every stage in `keys` (the caller leaves out the ones that cannot be marked yet). One audit event per
// stage, as if each were marked by hand; the reason for Issue Found is shared.
function markAllStages(s,keys,mark,reason,at){ return keys.map(k=>{ const ev=markStage(s,k,mark,reason,at); s.checks[stageOf(k).dim].source='Marked by the landlord (applied to all)'; return ev; }); }
function clearStageMark(s,key){ const st=stageOf(key); if(s.checks) delete s.checks[st.dim]; }
// The status shown everywhere: Not Yet Started until something is on file for the stage, Pending until the landlord marks
// it, then their mark. Worked out, never stored.
const STAGE_STATUS_LABEL={todo:'Not Yet Started', pending:'Pending', pass:'Verified', fail:'Issue Found'};
function stageStarted(s,key,h){
  if(autoResult(s.checks&&s.checks[stageOf(key).dim])) return true;
  if(key==='payslips'&&s.income&&s.income.monthly!==''&&s.income.monthly!=null) return true; // typed in
  return stageFacts(s,key,h).some(f=>f.st!=='todo')||(key==='employment'&&(s.docs||[]).some(d=>d&&(d.type==='letter'||d.type==='paystub')));
}
function stageStatus(s,key,h){ return stageMark(s,key)||(stageStarted(s,key,h)?'pending':'todo'); }
function stageSummary(s,key,h){
  const m=stageMark(s,key), label=STAGE_STATUS_LABEL[stageStatus(s,key,h)];
  if(m){ const dt=s.checks[stageOf(key).dim].date; return label+(dt?' · '+dt:''); }
  if(!stageStarted(s,key,h)) return label;
  const f=stageFacts(s,key,h); return label+' · '+f.filter(r=>r.st==='ok'||r.st==='info').length+' of '+f.length+' look fine';
}

// Node tests load this file directly; in the browser `module` is undefined and this line does nothing.
if (typeof module !== 'undefined' && module.exports) module.exports = { STAGES, autoResult, phoneCheck, stageFacts, stageMark, markStage, markAllStages, clearStageMark, STAGE_STATUS_LABEL, stageStatus, stageSummary };
