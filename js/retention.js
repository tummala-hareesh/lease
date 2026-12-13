/* ======================= RETENTION (ADR-005 5h, option A) ======================= */
// Pure, with the clock passed in; tested in tests/retention.test.js. Runs on app load and from Settings > Your data.
//
//   landlord recorded a decision (s.decision.date) and the applicant was not selected:
//     decision + 90 days  ─▶ the screening (names, contact, document fields, notes, consents, reason text) is removed
//                            and a minimal record goes to data.retainedRecords: decision date, document types,
//                            signal rule ids fired/passed, policy version, "a reason was recorded" (not the text)
//     decision + 365 days ─▶ the minimal record is removed (HRTO complaint window over)
//   selected applicant (screening linked to a tenancy) and lease-only records: never touched (they belong to the tenancy)
//   no decision (or no valid date): never removed automatically; a reminder after 180 days instead
// Every removal appends a receipt {at, type, ref, counts} to data.auditLog. Receipts hold no personal data.
// The removed screening leaves data.screenings, so the v1 rollback copy written by save() no longer has it either.
const RETENTION={reduceAfterDays:90, deleteAfterDays:365, reminderAfterDays:180};

function rtDay(iso){ const s=String(iso||'').slice(0,10); return /^\d{4}-\d{2}-\d{2}$/.test(s)&&!isNaN(Date.parse(s+'T00:00:00Z'))?s:null; }
function rtAddDays(day,n){ const t=new Date(day+'T00:00:00Z'); t.setUTCDate(t.getUTCDate()+n); return t.toISOString().slice(0,10); }
function rtDecisionDay(s){ return rtDay(s&&s.decision&&s.decision.date); }
function isSelectedApplicant(d,s){
  if(s.leaseOnly) return true;
  const ts=d.tenancies||[];
  return (s.tenancyId&&ts.some(t=>t.id===s.tenancyId))||ts.some(t=>t.screeningId===s.id);
}
function minimalRecord(s,today,signalsOf){
  const dec=rtDecisionDay(s), sig=signalsOf?signalsOf(s):null;
  return {id:s.id, kind:'applicant_minimal', decisionDate:dec, reducedOn:today, deleteOn:rtAddDays(dec,RETENTION.deleteAfterDays),
    unitId:s.unitId||null, policyVersion:s.policyVersion!=null?s.policyVersion:null,
    docTypes:[...new Set((s.docs||[]).map(x=>x&&x.type).filter(Boolean))].sort(),
    reasonRecorded:!!String((s.decision&&s.decision.text)||'').trim(),
    signals:{ruleset:(sig&&sig.ruleset)||null, fired:((sig&&sig.fired)||[]).slice(), passed:((sig&&sig.passed)||[]).slice()}};
}
function applyRetention(data,nowISO,opts){
  const today=rtDay(nowISO); if(!today) throw new Error('applyRetention needs a date');
  const o=opts||{}; const d=JSON.parse(JSON.stringify(data));
  if(!Array.isArray(d.auditLog)) d.auditLog=[];
  if(!Array.isArray(d.retainedRecords)) d.retainedRecords=[];
  const receipts=[]; const receipt=(type,ref,counts)=>{ const r={at:today,type,ref,counts}; receipts.push(r); d.auditLog.push(r); };
  d.screenings=(d.screenings||[]).filter(s=>{
    const dec=rtDecisionDay(s);
    if(!dec||isSelectedApplicant(d,s)||today<rtAddDays(dec,RETENTION.reduceAfterDays)) return true;
    if(!d.retainedRecords.some(m=>m.id===s.id)) d.retainedRecords.push(minimalRecord(s,today,o.signalsOf));
    receipt('retention_reduced','screening:'+s.id,{documents:(s.docs||[]).length, checks:Object.keys(s.checks||{}).length, consents:Object.keys(s.consents||{}).length});
    return false;
  });
  d.retainedRecords=d.retainedRecords.filter(m=>{
    if(!m.deleteOn||today<m.deleteOn) return true;
    receipt('retention_deleted','screening:'+m.id,{records:1}); return false;
  });
  return {data:d, receipts};
}
function rtGroup(list){
  const by=new Map(); list.forEach(on=>by.set(on,(by.get(on)||0)+1));
  return [...by.entries()].sort((a,b)=>a[0]<b[0]?-1:1).map(([on,count])=>({on,count}));
}
// What applyRetention will do next, for Settings: {reduce:[{on,count}], remove:[{on,count}], reminders:[{id,days}]}.
function retentionSchedule(d,nowISO){
  const today=rtDay(nowISO), reduce=[], remove=[], reminders=[];
  for(const s of d.screenings||[]){
    if(isSelectedApplicant(d,s)) continue;
    const dec=rtDecisionDay(s);
    if(dec){ reduce.push(rtAddDays(dec,RETENTION.reduceAfterDays)); continue; }
    const made=rtDay(s.createdAt); if(!made) continue;
    const days=Math.round((Date.parse(today+'T00:00:00Z')-Date.parse(made+'T00:00:00Z'))/86400000);
    if(days>=RETENTION.reminderAfterDays) reminders.push({id:s.id, days});
  }
  for(const m of d.retainedRecords||[]) if(m.deleteOn) remove.push(m.deleteOn);
  return {reduce:rtGroup(reduce), remove:rtGroup(remove), reminders};
}
function scheduleLines(sch,fmt){
  const f=fmt||(x=>x), pl=(n,one,many)=>n+' '+(n===1?one:many);
  return sch.reduce.map(x=>pl(x.count,'applicant file','applicant files')+' will be reduced on '+f(x.on))
    .concat(sch.remove.map(x=>pl(x.count,'minimal record','minimal records')+' will be deleted on '+f(x.on)));
}

if (typeof module !== 'undefined' && module.exports) module.exports = { RETENTION, applyRetention, retentionSchedule, scheduleLines, isSelectedApplicant };
