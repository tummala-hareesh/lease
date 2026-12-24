/* ======================= EVENT HANDLERS WITHOUT INLINE JS (#21) ======================= */
// Views write handlers as data attributes instead of inline handler attributes:
//   <button data-onclick="saveIncrease('u1')">  <input data-onchange="setOwner('name',this.value)">
// The attribute holds a tiny call language, parsed here and never eval'd, so the Content Security Policy can forbid
// inline script (#22). One listener per event on document finds the element and runs its statements in order:
//   name(args)            a function on ACTION_CALLS (nothing else can be called)
//   ui.field=value        set a field of the ui state (no other assignments, except this.value='' on file inputs)
//   window.print() · window.scrollTo(x,y) · event.preventDefault() · return false (= preventDefault)
// Values: 'strings' or "strings" (with \ escapes), numbers, null, true, false, {key:value,…}, this.value,
// this.checked, this.files, this.files[0], event. Anything else throws "Not an action", so a missed esc() in applicant text can at
// worst call a listed app function, never run script. Handlers: data-onclick, -onchange, -oninput, -ondrop, -ondragover.
const ACTION_EVENTS=['click','change','input','drop','dragover'];
const ACTION_CALLS=new Set([
  'addNewOwnerProfile','answerPulse','applyDocs','applyPrelim','cancelProfileEdit','closeNewMenu','closePulse',
  'commitProfileEdit','copyApplicantCopy','copyMail','copyPack','correctPipelineField','deleteOwnerProfile',
  'downloadApplicantCopyPdf','downloadConsentForm','downloadEvidenceJson','downloadLeasePdf','downloadNoticePdf',
  'downloadPdf','downloadRealtorPdf','downloadResultFile','duplicateScreening','exportAuditLog','exportBackup',
  'exportEncryptedBackup','exportStoredRaw','go','pickScreeningUnit','setApplicantsTab','toggleMoreChecks','openStage','passStage','failStage','applyAllStages','setFraudCheck','confirmStageFail','clearStage','copyEmployerSearch','openEmployerSearch','setContact','addContact','removeContact','goDocTab','goStep','importBackup','importEncryptedBackup','loadLtbFile','packAddFiles','readDocFilesTab','readAnyDocFiles','reclassifyDoc','runDocCheck','loadLtbUrl',
  'loadOwnerProfile','lockCriteria','markMailSent','markPaid','newScreening','onDocDrop','openAddRental','openMail',
  'openScreening','openSearch','openTenancyLease','readDocFiles','recordConsentFromForm','removeDoc','removeScreening',
  'render','renderList','resetDocField','runLtbCheck','runPrelim','runRetentionNow','sampleScreening','saveEndTenancy',
  'attachSignedLease','cancelSigning','clearSignaturePad','downloadSignedLease','finishSigning','saveIncrease','signAs','startSigning','saveLedgerRow','saveNewRental','saveOwnerProfile','saveTenancyForm','saveUnitPolicy','screenForUnit',
  'sendToRentRoll','setAgent','setAgreement','setTenantLast','setLeaseAddress','toggleCoTenant','leaseForUnit','setUnitInfo','setAttestation','setCreditMode','setCreditProvider','setDecision',
  'setDocField','setNF','setOwner','setPulse','setSelfHost','setSourceVerified','setUnitExempt','setv','setvR',
  'startN4ForTenancy','startNoticeForTenancy','testSelfHost','toggleConsent','toggleDocCard','toggleEmployPart2',
  'toggleNewMenu','toggleRefsPart2','toggleStep','withdrawConsentUI',
]);
const ACTION_BUILTINS={'window.print':()=>window.print(),'window.scrollTo':(x,y)=>window.scrollTo(x,y)};
const ACTION_REFS=new Set(['this.value','this.checked','this.files','this.files[0]','event']);
const actionCache=new Map();

function actionError(src,why){ return new Error('Not an action ('+why+'): '+String(src).slice(0,80)); }
function parseAction(src){
  if(actionCache.has(src)) return actionCache.get(src);
  let i=0; const s=String(src);
  const ws=()=>{ while(i<s.length&&/\s/.test(s[i])) i++; };
  const fail=why=>{ throw actionError(s,why); };
  const eat=c=>{ ws(); if(s[i]!==c) fail('expected '+c+' at '+i); i++; };
  const ident=()=>{ ws(); const m=/^[A-Za-z_$][\w$]*/.exec(s.slice(i)); if(!m) fail('name expected at '+i); i+=m[0].length; return m[0]; };
  const path=()=>{ const p=[ident()]; while(s[i]==='.'){ i++; p.push(ident()); } return p; };
  const str=()=>{ const q=s[i++]; let out=''; while(i<s.length&&s[i]!==q){ if(s[i]==='\\'){ i++; const c=s[i++];
      out+=c==='n'?'\n':c==='t'?'\t':c==='u'?String.fromCharCode(parseInt(s.slice(i,(i+=4)),16)):c; } else out+=s[i++]; }
    if(s[i]!==q) fail('unclosed string'); i++; return out; };
  const value=()=>{ ws(); const c=s[i];
    if(c==="'"||c==='"') return {lit:str()};
    const num=/^-?\d+(\.\d+)?/.exec(s.slice(i)); if(num){ i+=num[0].length; return {lit:Number(num[0])}; }
    if(c==='{'){ i++; const obj={}; ws(); if(s[i]==='}'){ i++; return {obj}; }
      for(;;){ const k=ident(); eat(':'); obj[k]=value(); ws(); if(s[i]===','){ i++; continue; } eat('}'); return {obj}; } }
    let p=path().join('.');
    if(p==='this.files'&&s.slice(i,i+3)==='[0]'){ i+=3; p+='[0]'; }
    if(p==='null') return {lit:null}; if(p==='true') return {lit:true}; if(p==='false') return {lit:false}; if(p==='undefined') return {lit:undefined};
    if(ACTION_REFS.has(p)) return {ref:p};
    return fail('value '+p); };
  const out=[];
  for(;;){ ws(); if(i>=s.length) break;
    const p=path(); ws();
    if(p.length===1&&p[0]==='return'){ const v=path().join('.'); if(v!=='false') fail('return '+v); out.push({kind:'return'}); }
    else if(s[i]==='('){ i++; const args=[]; ws(); if(s[i]!==')') for(;;){ args.push(value()); ws(); if(s[i]===','){ i++; continue; } break; } eat(')');
      const name=p.join('.');
      if(!(ACTION_CALLS.has(name)||ACTION_BUILTINS[name]||name==='event.preventDefault')) fail('call '+name);
      out.push({kind:'call',path:p,args}); }
    else if(s[i]==='='&&s[i+1]!=='='){ i++;
      const name=p.join('.');
      const okUi=p.length===2&&p[0]==='ui'&&!/^(__proto__|constructor|prototype)$/.test(p[1]);
      if(!okUi&&name!=='this.value') fail('set '+name);
      const v=value(); if(v.ref&&v.ref!=='this.value'&&v.ref!=='this.checked') fail('value '+v.ref);
      out.push({kind:'set',path:p,value:v}); }
    else fail('statement at '+i);
    ws(); if(i>=s.length) break; eat(';');
  }
  actionCache.set(src,out); return out;
}
function actionValue(v,el,ev){
  if('lit' in v) return v.lit;
  if(v.obj){ const o={}; for(const k of Object.keys(v.obj)) o[k]=actionValue(v.obj[k],el,ev); return o; }
  if(v.ref==='event') return ev;
  if(v.ref==='this.files[0]') return el.files&&el.files[0];
  return el[v.ref.slice(5)]; // this.value / this.checked / this.files
}
function runAction(src,el,ev){
  for(const st of parseAction(src)){
    if(st.kind==='return'){ if(ev&&ev.preventDefault) ev.preventDefault(); continue; }
    if(st.kind==='set'){ const v=actionValue(st.value,el,ev); if(st.path[0]==='ui') ui[st.path[1]]=v; else el.value=v; continue; }
    const args=st.args.map(a=>actionValue(a,el,ev)); const name=st.path.join('.');
    if(name==='event.preventDefault'){ if(ev&&ev.preventDefault) ev.preventDefault(); continue; }
    if(ACTION_BUILTINS[name]){ ACTION_BUILTINS[name](...args); continue; }
    const fn=ACTION_CALLS.has(name)?window[name]:null;
    if(typeof fn!=='function') throw actionError(name,'not an action');
    fn(...args);
  }
}
function onActionEvent(e){
  const attr='data-on'+e.type;
  const el=e.target&&e.target.closest?e.target.closest('['+attr+']'):null; if(!el) return;
  if(e.type==='click'&&el.disabled) return;
  try{ runAction(el.getAttribute(attr),el,e); }
  catch(err){ console.error(err); if(typeof toast==='function') toast('Something went wrong with that button. Reload the page and try again.'); }
}
function installActions(){ ACTION_EVENTS.forEach(t=>document.addEventListener(t,onActionEvent)); }
