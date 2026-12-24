/* ======================= UI: SCREENING STAGES ======================= */
// Step 3 · Checks: the five stages a small landlord needs (js/stages.js), one card each, one open at a time.
// Each card: a Verified | Issue Found switch on its header (no need to open it), the facts read from the documents and a button
// that opens the online check. "Apply to all" sets the same mark on every stage that can be marked.
// The other checks (references, LTB, courts, bankruptcy, police) sit in one collapsed "More checks" section.
const STAGE_MARK_ICON={ok:'✓', warn:'!', bad:'✕', todo:'○', info:'i'};
function stageHelpers(s){
  let n=0; try{ const r=riskOf(s); n=(r.signals||[]).filter(x=>/MRZ|BAR|X-ID|\bID\b|licen|passport/i.test((x.id||'')+' '+(x.title||''))).length; }catch(e){}
  return {nameMatch, today:todayISO(), idSignals:n};
}
// Status without LEASE's signals (cheap enough for a list of applicants). dimLabel: the same names for any check;
// uncheckedLabel: what a check with no result is called.
function stageStatusOf(s,key){ return stageStatus(s,key,{nameMatch, today:todayISO(), idSignals:0}); }
function uncheckedLabel(s,dim){ if(dimAuto(s,dim)) return STAGE_STATUS_LABEL.pending; const st=STAGES.find(x=>x.dim===dim); return st&&stageStarted(s,st.key,{nameMatch, today:todayISO(), idSignals:0})?STAGE_STATUS_LABEL.pending:STATUS_LABEL.unchecked; }
function dimAuto(s,dim){ return autoResult(s.checks&&s.checks[dim]); }
function dimTone(s,dim){ return dimLabel(s,dim)===STAGE_STATUS_LABEL.pending?'review':dimStatus(s,dim); } // chip colour: Pending is amber
function dimLabel(s,dim){ if(dimAuto(s,dim)) return STAGE_STATUS_LABEL.pending; const v=dimStatus(s,dim); return v==='unchecked'?uncheckedLabel(s,dim):(STATUS_LABEL[v]||v); }
function stageOpen(s){
  if(ui.stage) return ui.stage;
  const h=stageHelpers(s); const next=STAGES.find(st=>!stageMark(s,st.key)); return next?next.key:'';
}
function openStage(key){ ui.stage=ui.stage===key?'none':key; ui.failing=null; render(); }
function stagesHtml(s){
  const h=stageHelpers(s), open=stageOpen(s), marked=STAGES.filter(st=>stageMark(s,st.key)).length;
  const more=DIMS.filter(d=>!['identity','credit','employment','income','contacts'].includes(d.key));
  const moreReq=more.filter(d=>isMust(s,d)), moreDone=more.filter(d=>dimStatus(s,d.key)!=='unchecked').length;
  return `<div class="stage-top"><span class="hint" style="margin:0">${marked} of ${STAGES.length} marked</span>${applyAllHtml(s)}</div>
    <div class="stages">${STAGES.map(st=>stageCardHtml(s,st,h,open===st.key)).join('')}</div>
    <details class="more-checks"${ui.moreOpen?' open':''}><summary data-onclick="toggleMoreChecks()">More checks <span class="hint">${moreReq.length?moreReq.length+' required by your criteria · ':''}${moreDone} of ${more.length} recorded · references, LTB, courts, bankruptcy, police</span></summary>
      <div style="margin-top:10px">${more.map(d=>dimCard(s,d)).join('')}</div></details>`;
}
// Not markable yet: credit without the applicant's consent, pay details without credit + references (O. Reg. 290/98).
function stageBlocked(s,st){
  if(st.key==='credit'){ const d=DIMS.find(x=>x.key===st.dim); return !!(d&&!consentOK(s,d)); }
  return st.key==='payslips'&&!incomeAllowed(s);
}
function switchHtml(label,mark,pass,fail,off){
  return `<span class="sw" role="group" aria-label="${esc(label)}"><button class="sw-pass ${mark==='pass'?'on':''}" aria-pressed="${mark==='pass'}" ${off?'disabled':''} data-onclick="${pass}">Verified</button><button class="sw-fail ${mark==='fail'?'on':''}" aria-pressed="${mark==='fail'}" ${off?'disabled':''} data-onclick="${fail}">Issue Found</button></span>`;
}
function applyAllHtml(s){
  const marks=STAGES.map(st=>stageMark(s,st.key)), all=marks.every(m=>m===marks[0])?marks[0]:null;
  if(ui.failing==='all') return `<div class="apply-fail"><div class="field"><label for="fail-all">What is the issue on every check? (Facts only, kept with the screening)</label><input id="fail-all" type="text" maxlength="200"></div>
    <div class="stage-act"><button class="danger" data-onclick="applyAllStages('fail')">Mark all Issue Found</button><button data-onclick="ui.failing=null;render()">Cancel</button></div></div>`;
  return `<span class="apply-all"><span class="hint" style="margin:0">Apply to all</span>${switchHtml('Apply to all checks',all,"applyAllStages('pass')","ui.failing='all';render()",STAGES.every(st=>stageBlocked(s,st)))}</span>`;
}
function stageCardHtml(s,st,h,open){
  const m=stageMark(s,st.key), ck=(s.checks||{})[st.dim]||{};
  const blocked=stageBlocked(s,st);
  const head=`<div class="stage-row"><button class="stage-h" aria-expanded="${open}" data-onclick="openStage('${st.key}')"><span class="stage-n">${STAGES.indexOf(st)+1}</span><span class="stage-t"><b>${esc(st.name)}</b><small>${esc(stageSummary(s,st.key,h))}</small></span></button>${switchHtml(st.name,m,`passStage('${st.key}')`,`failStage('${st.key}')`,blocked)}</div>`;
  if(!open) return `<section class="stage">${head}</section>`;
  const facts=stageFacts(s,st.key,h);
  const factRows=`<dl class="facts">${facts.map(f=>`<div class="fact f-${f.st}"><dt><span class="fi" aria-hidden="true">${STAGE_MARK_ICON[f.st]}</span>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl>`;
  const d=DIMS.find(x=>x.key===st.dim); const needConsent=st.key==='credit'&&d&&!consentOK(s,d);
  const consent=needConsent?`<label class="consent"><input type="checkbox" data-onchange="toggleConsent('credit',this.checked)"> Applicant consent: ${CONSENTS.credit}</label>`:'';
  const extra=st.key==='contacts'?contactsEditorHtml(s):(st.key==='payslips'&&!incomeAllowed(s)?`<div class="note">Pay details can only be collected together with a credit check and references (O. Reg. 290/98).</div>`:'');
  const fail=ui.failing===st.key;
  const marks=fail?`<div class="field" style="margin:10px 0 6px"><label for="fail-${st.key}">What is the issue? (Facts only, kept with the screening)</label><input id="fail-${st.key}" type="text" maxlength="200" value="${esc(ck.mark==='fail'?ck.reason:'')}"></div>
      <div class="stage-act"><button class="danger" data-onclick="confirmStageFail('${st.key}')">Confirm Issue Found</button><button data-onclick="ui.failing=null;render()">Cancel</button></div>`
    :(st.online?`<div class="stage-act">${onlineHtml(s,st)}</div>`:'');
  const note=m?`<p class="hint" style="margin:6px 0 0">${m==='pass'?'Marked Verified':'Marked Issue Found: '+esc(ck.reason||ck.note||'')}${ck.date?' on '+esc(ck.date):''}. Your mark, not LEASE's. <button class="link-btn" data-onclick="clearStage('${st.key}')">Undo</button></p>`:'';
  const why=st.offline?`<p class="hint" style="margin:6px 0 0">${esc(st.offline)}</p>`:'';
  const details=d?`<details class="stage-more"><summary>All details for this check</summary>${dimCard(s,d)}</details>`:'';
  return `<section class="stage open">${head}<div class="stage-b"><p class="hint" style="margin:0 0 8px">${esc(st.checks)}</p>${consent}${factRows}${extra}${why}${marks}${note}${st.key==='contacts'?'':details}</div></section>`;
}
function onlineHtml(s,st){
  if(!st.online) return '';
  if(st.online.url) return `<a class="btn" href="${esc(st.online.url)}" target="_blank" rel="noopener">${esc(st.online.label)} ↗</a>`;
  if(st.online.search){
    const inp=prelimInputs(s); if(!inp.name) return `<span class="hint" style="margin:0">Add a payslip or employment letter to search the employer.</span>`;
    return `<button data-onclick="copyEmployerSearch()">Copy search text</button>${webLinks(inp).slice(0,3).map((l,i)=>`<button data-onclick="openEmployerSearch(${i})">${esc(l[0])} ↗</button>`).join('')}`;
  }
  return '';
}
function stageAudit(ev){ if(typeof logAudit==='function'){ logAudit(ev); if(typeof queueAuditSeal==='function') queueAuditSeal(); } }
function passStage(key){ const s=cur(); if(!s) return; stageAudit(markStage(s,key,'pass','',nowISO())); s.updatedAt=nowISO(); ui.failing=null; ui.stage=null; save(); render(); }
function failStage(key){ ui.stage=key; ui.failing=key; render(); const el=document.getElementById('fail-'+key); if(el&&el.focus) el.focus(); }
function applyAllStages(mark){
  const s=cur(); if(!s) return; const el=mark==='fail'?document.getElementById('fail-all'):null;
  const keys=STAGES.filter(st=>!stageBlocked(s,st)).map(st=>st.key), left=STAGES.filter(st=>stageBlocked(s,st)).map(st=>st.name);
  let evs; try{ evs=markAllStages(s,keys,mark,el?el.value:'',nowISO()); }catch(e){ if(e.code==='reason_required'){ toast('Give a short reason for Issue Found'); return; } throw e; }
  evs.forEach(stageAudit);
  s.updatedAt=nowISO(); ui.failing=null; ui.stage='none'; save(); render();
  toast(STAGE_STATUS_LABEL[mark]+' applied to '+keys.length+' checks.'+(left.length?' Not marked, consent or references needed first: '+left.join(', ')+'.':''));
}
function confirmStageFail(key){
  const s=cur(); if(!s) return; const el=document.getElementById('fail-'+key);
  try{ stageAudit(markStage(s,key,'fail',el?el.value:'',nowISO())); }catch(e){ if(e.code==='reason_required'){ toast('Give a short reason for Issue Found'); return; } throw e; }
  s.updatedAt=nowISO(); ui.failing=null; ui.stage=null; save(); render();
}
function clearStage(key){ const s=cur(); if(!s) return; clearStageMark(s,key); s.updatedAt=nowISO(); save(); render(); }
function copyEmployerSearch(){ const s=cur(); if(!s) return; const inp=prelimInputs(s); const t='"'+inp.name+'"'+(inp.city?' '+inp.city:'');
  const done=()=>toast('Search text copied'); if(navigator.clipboard) navigator.clipboard.writeText(t).then(done,()=>fallbackCopy(t,done)); else fallbackCopy(t,done); }
function openEmployerSearch(i){ const s=cur(); if(!s) return; const l=webLinks(prelimInputs(s))[i]; if(l) openSearch('employer',l[1]); }

/* ---------- emergency contacts ---------- */
function contactsOf(s){ if(!Array.isArray(s.contacts)) s.contacts=[]; return s.contacts; }
function contactsEditorHtml(s){
  const C=s.contacts&&s.contacts.length?s.contacts:[{}];
  return `<div class="contacts">${C.map((c,i)=>{ const p=phoneCheck(c.phone);
    return `<div class="contact"><div class="row">
      <div class="field"><label for="ct-n${i}">Name</label><input id="ct-n${i}" value="${esc(c.name||'')}" data-onchange="setContact(${i},'name',this.value)"></div>
      <div class="field"><label for="ct-r${i}">Relationship</label><input id="ct-r${i}" value="${esc(c.relation||'')}" data-onchange="setContact(${i},'relation',this.value)"></div>
      <div class="field"><label for="ct-p${i}">Phone</label><input id="ct-p${i}" type="tel" value="${esc(c.phone||'')}" data-onchange="setContact(${i},'phone',this.value)"></div></div>
      <div class="stage-act">${p.ok?`<a class="btn" href="tel:${p.tel}">Call</a><a class="btn" href="sms:${p.tel}">Text</a>`:''}${C.length>1||c.name||c.phone?`<button class="link-btn" data-onclick="removeContact(${i})">Remove</button>`:''}</div></div>`; }).join('')}
    ${C.length<3?`<button class="small" data-onclick="addContact()">+ Add a contact</button>`:''}</div>`;
}
function setContact(i,k,v){ const s=cur(); if(!s) return; const C=contactsOf(s); while(C.length<=i) C.push({}); C[i][k]=String(v).trim().slice(0,120); s.updatedAt=nowISO(); save(); render(); }
function addContact(){ const s=cur(); if(!s) return; const C=contactsOf(s); if(!C.length) C.push({}); C.push({}); save(); render(); }
function removeContact(i){ const s=cur(); if(!s) return; contactsOf(s).splice(i,1); s.updatedAt=nowISO(); save(); render(); }
function toggleMoreChecks(){ ui.moreOpen=!ui.moreOpen; } // <details> opens itself; this keeps it open across renders
