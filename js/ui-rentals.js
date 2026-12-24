/* ======================= UI: RENTALS + UNIT PAGE ======================= */
// Rentals = flat list of units under property headings (design D1). Unit page = current tenancy, rent ledger,
// notices and history on one scroll. Data rules live in js/rentals.js and js/ledger.js.
function money2(n){ return '$'+Number(n||0).toLocaleString('en-CA',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function unitAddress(u){ const p=(data.properties||[]).find(x=>x.id===u.propertyId); return (p?p.address:'')+(u.label&&u.label!=='Main unit'?', '+u.label:''); }
function propertyOf(u){ return (data.properties||[]).find(x=>x.id===u.propertyId)||{address:''}; }
function rentalFail(e){ toast(e&&e.code?e.message:'Could not save: '+(e&&e.message)); }
function val(id){ const e=document.getElementById(id); return e?(e.type==='checkbox'?e.checked:e.value):''; }
function exemptSelect(u){
  const ex=u.rentControlExempt===true?'yes':u.rentControlExempt===false?'no':'';
  return `<div class="field" style="margin:0;min-width:220px"><label for="ex-${esc(u.id)}">Rent-increase guideline</label><select id="ex-${esc(u.id)}" data-onchange="setUnitExempt('${esc(u.id)}',this.value)">
    <option value=""${ex===''?' selected':''}>Not sure yet</option><option value="no"${ex==='no'?' selected':''}>Applies (lived in before Nov 15, 2018)</option><option value="yes"${ex==='yes'?' selected':''}>Exempt (first lived in after Nov 15, 2018)</option></select></div>`;
}
function rentalsPageHtml(){
  const units=data.units||[], props=data.properties||[], today=todayISO();
  const addForm=ui.unitForm==='add-rental'?`<div class="panel" style="margin-top:12px"><h3>Add a rental</h3>
      <div class="field"><label for="nr-addr">Address</label><input id="nr-addr" type="text" autocomplete="street-address" placeholder="14 Elm St, Oakville ON"></div>
      <div class="field"><label for="nr-label">Unit (leave blank for a whole house)</label><input id="nr-label" type="text" placeholder="Unit 2, Basement, Upper…"></div>
      <div class="field"><label for="nr-ex">Rent-increase guideline</label><select id="nr-ex"><option value="">Not sure yet</option><option value="no">Applies (lived in before Nov 15, 2018)</option><option value="yes">Exempt (first lived in after Nov 15, 2018)</option></select></div>
      <div class="actions"><button class="primary" data-onclick="saveNewRental()">Add rental</button><button data-onclick="ui.unitForm=null;render()">Cancel</button></div></div>`:'';
  if(!units.length) return `<div class="page-top"><div><div class="kicker">Your properties</div><h1 class="page-h">Rentals</h1></div><button class="primary" data-onclick="openAddRental()">+ Add a rental</button></div><p class="hint">No rentals yet. Add each unit you rent out: its rent, tenants, deadlines and notices then live here.</p>${addForm}`;
  const card=u=>{
    const t=currentTenancy(data,u.id,today); const st=t?tenancyStatus(t,today):null;
    const who=t?t.tenants.map(x=>x.name).filter(Boolean).join(', ')||'Tenant':'';
    const a=t?arrears(t,data.ledger||[],today):null; const late=a&&a.rentOwing>0;
    const kind=!t?'Vacant':st==='upcoming'?'Starting '+fmtDate(t.start):'Rented';
    const apps=(data.screenings||[]).filter(s=>s.unitId===u.id&&!s.leaseOnly).length;
    const foot=t?`<span>${esc(who)}</span>${late?`<span class="bad">${money2(a.rentOwing)} unpaid</span>`:`<span>${money2(rentOn(t,today))} a month</span>`}`:`<span>${apps?apps+' applicant'+(apps===1?'':'s'):'No applicants yet'}</span><span><b>Open →</b></span>`;
    return `<a class="rcard ${late?'r-late':!t?'r-vacant':'r-ok'}" href="#/rentals/${esc(u.id)}"><span class="sec-no">${esc(kind)}</span><b>${esc(unitAddress(u)||u.label)}</b><span class="rfoot">${foot}</span></a>`;
  };
  return `<div class="page-top"><div><div class="kicker">Your properties</div><h1 class="page-h">Rentals</h1></div><button class="primary" data-onclick="openAddRental()">+ Add a rental</button></div>${addForm}<div class="rcards">${units.map(card).join('')}</div>`;
}
function openAddRental(){ ui.unitForm='add-rental'; render(); const f=document.getElementById('nr-addr'); if(f) f.focus(); }
function saveNewRental(){
  try{ const u=addRental(data,{address:val('nr-addr'),label:val('nr-label'),exempt:val('nr-ex')},uid); save(); ui.unitForm=null; go('rentals',{unitId:u.id}); toast('Rental added'); }
  catch(e){ rentalFail(e); }
}
function tenancyForm(t,unitId){
  const v=t||{tenants:[],rentDueDay:1,term:'fixed',rentHistory:[]};
  const names=(v.tenants||[]).map(x=>x.name).join(', '), first=(v.tenants||[])[0]||{};
  return `<div class="panel" style="margin-top:8px"><h3>${t?'Edit tenancy':'Add the tenant'}</h3>
    <div class="field"><label for="tf-names">Tenant name(s), separated by commas</label><input id="tf-names" type="text" value="${esc(names)}"></div>
    <div class="row"><div class="field"><label for="tf-email">Email</label><input id="tf-email" type="email" value="${esc(first.email||'')}"></div>
      <div class="field"><label for="tf-phone">Phone</label><input id="tf-phone" type="tel" value="${esc(first.phone||'')}"></div></div>
    <div class="row"><div class="field"><label for="tf-start">Tenancy starts</label><input id="tf-start" type="date" value="${esc(v.start||'')}"></div>
      <div class="field"><label for="tf-rent">Monthly rent ($)${t&&t.rentHistory.length>1?' (first rent; record increases separately)':''}</label><input id="tf-rent" type="number" min="0" step="0.01" value="${esc((v.rentHistory[0]||{}).amount||'')}"${t&&t.rentHistory.length>1?' disabled':''}></div></div>
    <div class="row"><div class="field"><label for="tf-day">Rent due on day</label><input id="tf-day" type="number" min="1" max="31" value="${esc(v.rentDueDay||1)}"></div>
      <div class="field"><label for="tf-dep">Rent deposit ($, optional)</label><input id="tf-dep" type="number" min="0" step="0.01" value="${esc(v.deposit||'')}"></div></div>
    <div class="row"><div class="field"><label for="tf-term">Term</label><select id="tf-term"><option value="fixed"${v.term==='fixed'?' selected':''}>Fixed term</option><option value="monthly"${v.term!=='fixed'?' selected':''}>Month to month</option></select></div>
      <div class="field"><label for="tf-end">Fixed term ends (if fixed)</label><input id="tf-end" type="date" value="${esc(v.fixedTermEnd||'')}"></div></div>
    <div class="actions"><button class="primary" data-onclick="saveTenancyForm('${esc(unitId)}','${t?esc(t.id):''}')">Save</button><button data-onclick="ui.unitForm=null;render()">Cancel</button></div></div>`;
}
function saveTenancyForm(unitId,tid){
  const f={tenants:val('tf-names'),email:val('tf-email'),phone:val('tf-phone'),start:val('tf-start'),rent:val('tf-rent'),rentDueDay:val('tf-day'),deposit:val('tf-dep'),term:val('tf-term'),fixedTermEnd:val('tf-end')};
  try{
    if(tid){ const t=data.tenancies.find(x=>x.id===tid); updateTenancy(data,t,f); } else addTenancy(data,unitId,f,uid);
    save(); ui.unitForm=null; render(); toast('Tenancy saved');
  }catch(e){ rentalFail(e); }
}
function saveIncrease(tid){
  const t=data.tenancies.find(x=>x.id===tid);
  try{ recordIncrease(t,val('ri-from'),val('ri-amt')); save(); ui.unitForm=null; render(); toast('Rent increase recorded'); }catch(e){ rentalFail(e); }
}
function saveEndTenancy(tid){
  try{ endTenancy(data,tid,val('et-date')); save(); ui.unitForm=null; render(); toast('Tenancy ended. Its records stay under History.'); }catch(e){ rentalFail(e); }
}
function markPaid(tid,period,amount){
  try{ setEntry(data.ledger,tid,period,{paid:amount,paidOn:todayISO()},uid); save(); render(); toast('Marked paid'); }catch(e){ rentalFail(e); }
}
function saveLedgerRow(tid,period){
  const num=id=>{ const v=String(val(id)).trim(); return v===''?null:Number(v); };
  const f={paid:num('lg-paid')||0, paidOn:val('lg-on'), nsfFee:num('lg-nsf')||0, note:String(val('lg-note')).slice(0,200)};
  const ad=num('lg-due'); if(ad!=null) f.amountDue=ad;
  try{ setEntry(data.ledger,tid,period,f,uid); save(); ui.unitForm=null; render(); toast('Saved'); }catch(e){ rentalFail(e); }
}
function ledgerHtml(t){
  const today=todayISO(); const a=arrears(t,data.ledger||[],today);
  if(!a.rows.length) return `<p class="hint">No rent due yet. The first rent is due on ${esc(fmtDate(t.start))}.</p>`;
  const rows=a.rows.slice(-12).reverse().map(r=>{
    const editing=ui.unitForm==='ledger:'+r.period;
    const status=r.owing>0?`<span class="chip c-concern">${money2(r.owing)} owing</span>`:'<span class="chip c-clear">Paid</span>';
    const main=`<div class="r" style="flex-wrap:wrap"><div><div class="t">${esc(fmtDate(r.due))} · ${money2(r.amount)}</div><div class="m">Paid ${money2(r.paid)}${r.paidOn?' on '+esc(fmtDate(r.paidOn)):''}${r.nsfFee?' · NSF fee '+money2(r.nsfFee):''}${r.note?' · '+esc(r.note):''}</div></div>
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">${status}${r.owing>0?`<button class="small primary" data-onclick="markPaid('${esc(t.id)}','${r.period}',${r.amount})">Paid in full</button>`:''}<button class="small" data-onclick="ui.unitForm='ledger:${r.period}';render()">Edit</button></div></div>`;
    if(!editing) return main;
    return main+`<div class="panel"><div class="row"><div class="field"><label for="lg-paid">Amount paid ($)</label><input id="lg-paid" type="number" min="0" step="0.01" value="${r.paid||''}"></div>
      <div class="field"><label for="lg-on">Paid on</label><input id="lg-on" type="date" value="${esc(r.paidOn||todayISO())}"></div></div>
      <div class="row"><div class="field"><label for="lg-due">Rent due this month ($; change for a prorated month)</label><input id="lg-due" type="number" min="0" step="0.01" value="${r.amount}"></div>
      <div class="field"><label for="lg-nsf">NSF / bank fee charged ($, not rent)</label><input id="lg-nsf" type="number" min="0" step="0.01" value="${r.nsfFee||''}"></div></div>
      <div class="field"><label for="lg-note">Note</label><input id="lg-note" type="text" maxlength="200" value="${esc(r.note||'')}"></div>
      <p class="hint" style="margin:0 0 8px">If a payment bounced, set the amount paid back to what actually cleared.</p>
      <div class="actions"><button class="primary" data-onclick="saveLedgerRow('${esc(t.id)}','${r.period}')">Save</button><button data-onclick="ui.unitForm=null;render()">Cancel</button></div></div>`;
  }).join('');
  const sum=a.rentOwing>0?`<div class="note" style="border-left:4px solid var(--red);margin:8px 0"><b>${money2(a.rentOwing)} rent unpaid.</b>${a.feesOwing?' Separately, '+money2(a.feesOwing)+' in NSF/bank fees (an N4 can only claim rent).':''}
      <div style="margin-top:8px"><button class="primary" data-onclick="startN4ForTenancy('${esc(t.id)}')">Draft an N4 with these amounts</button></div></div>`
    :(a.feesOwing?`<p class="hint">${money2(a.feesOwing)} in NSF/bank fees recorded (not rent).</p>`:'');
  return sum+`<div class="rowlist">${rows}</div>${a.rows.length>12?`<p class="hint">Showing the last 12 months.</p>`:''}`;
}
function unitPageHtml(u){
  const today=todayISO(), t=currentTenancy(data,u.id,today);
  const past=(data.tenancies||[]).filter(x=>x.unitId===u.id&&x!==t).sort((a,b)=>a.start<b.start?1:-1);
  const who=t?t.tenants.map(x=>x.name).filter(Boolean).join(', '):'';
  const meta=t?[ (tenancyStatus(t,today)==='upcoming'?'Starts ':'Rented to '+who+' since ')+fmtDate(t.start), money2(rentOn(t,today))+' a month, due on day '+t.rentDueDay]:['Vacant'];
  const a0=t?arrears(t,data.ledger||[],today):null;
  const banner=a0&&a0.rentOwing>0?`<section class="alert-row"><div><div class="sec-no" style="color:var(--accent-dark)">Rent</div><b>${money2(a0.rentOwing)} rent unpaid</b><div class="hint" style="margin:0">You can serve an N4 now, or mark the payment below if it came in.</div></div><button class="primary" data-onclick="startN4ForTenancy('${esc(t.id)}')">Draft an N4</button></section>`:'';
  const head=`<nav class="crumbs noprint" aria-label="Breadcrumb"><a class="tap-link" href="#/rentals">Rentals</a> <span aria-hidden="true">›</span> <span>${esc(u.label)}</span></nav><h1 class="page-h">${esc(unitAddress(u)||u.label)}</h1><p class="hint" style="margin:-8px 0 14px">${meta.map(esc).join(' · ')}</p>${banner}`;
  const details=`<details class="unit-more"${currentPolicy(u)?'':' open'}><summary>Unit details and what you ask every applicant for</summary><div style="margin-top:8px;max-width:420px">${exemptSelect(u)}</div>${policyPanelHtml(u)}</details>`;
  let ten;
  if(!t){
    ten=`<div class="panel"><div class="sec-no">Tenancy</div><p style="margin:6px 0 10px">Vacant.</p>
      ${ui.unitForm==='tenancy'?'':`<div class="actions"><button class="primary" data-onclick="ui.unitForm='tenancy';render()">Add the tenant</button><button data-onclick="screenForUnit('${esc(u.id)}')">Screen an applicant</button></div>`}</div>`+(ui.unitForm==='tenancy'?tenancyForm(null,u.id):'');
  } else {
    const st=tenancyStatus(t,today), rent=rentOn(t,today);
    const kv=(k,v)=>`<div class="r"><div class="m">${k}</div><div class="t" style="text-align:right">${v}</div></div>`;
    ten=`<div class="panel"><div class="sec-no">${st==='upcoming'?'Upcoming tenancy':'Current tenancy'}</div><div class="rowlist" style="margin-top:6px">
      ${kv('Tenants',t.tenants.map(x=>x.screeningId&&data.screenings.some(y=>y.id===x.screeningId)?`<a href="#/applicants/${esc(x.screeningId)}">${esc(x.name)}</a>`:esc(x.name)).join(', '))}${kv('Started',esc(fmtDate(t.start)))}
      ${kv('Term',t.term==='fixed'&&t.fixedTermEnd?'Fixed until '+esc(fmtDate(t.fixedTermEnd))+(t.fixedTermEnd<today?' (now month to month)':''):'Month to month')}
      ${kv('Rent',money2(rent)+' due on day '+t.rentDueDay+(t.rentHistory.length>1?' · last increase '+esc(fmtDate(t.rentHistory[t.rentHistory.length-1].from)):''))}
      ${t.deposit?kv('Rent deposit',money2(t.deposit)):''}${t.endedOn?kv('Ends',esc(fmtDate(t.endedOn))+' (last day)'):''}</div>${signedLeaseRowHtml(t)}
      <div class="actions" style="margin-top:10px;flex-wrap:wrap"><button data-onclick="openTenancyLease('${esc(t.id)}')">${t.screeningId?'Lease (2229E)':'Write the lease (2229E)'}</button><button data-onclick="ui.unitForm='edit';render()">Edit</button><button data-onclick="ui.unitForm='increase';render()">Record a rent increase</button><button data-onclick="startNoticeForTenancy('${esc(t.id)}')">Start a notice</button>${t.endedOn?'':`<button class="danger" data-onclick="ui.unitForm='end';render()">End tenancy</button>`}</div></div>`;
    if(ui.unitForm==='edit') ten+=tenancyForm(t,u.id);
    if(ui.unitForm==='increase') ten+=`<div class="panel"><h3>Record a rent increase</h3><p class="hint">Use this after the N1 increase takes effect. Earlier months keep the old rent.</p>
      <div class="row"><div class="field"><label for="ri-from">New rent starts</label><input id="ri-from" type="date"></div><div class="field"><label for="ri-amt">New monthly rent ($)</label><input id="ri-amt" type="number" min="0" step="0.01"></div></div>
      <div class="actions"><button class="primary" data-onclick="saveIncrease('${esc(t.id)}')">Save</button><button data-onclick="ui.unitForm=null;render()">Cancel</button></div></div>`;
    if(ui.unitForm==='end') ten+=`<div class="panel"><h3>End tenancy</h3><p class="hint">Record the last day after the tenant has moved out (or the LTB has ordered the end). Rent stops being due after this date. The records move to History.</p>
      <div class="field"><label for="et-date">Last day of the tenancy</label><input id="et-date" type="date" value="${esc(today)}"></div>
      <div class="actions"><button class="danger" data-onclick="saveEndTenancy('${esc(t.id)}')">End tenancy</button><button data-onclick="ui.unitForm=null;render()">Cancel</button></div></div>`;
    ten+=`<div class="panel"><div class="sec-no">Rent</div>${ledgerHtml(t)}</div>`;
    const ns=(data.notices||[]).filter(n=>n.tenancyId===t.id);
    ten+=`<div class="panel"><div class="sec-no">Notices drafted</div>${ns.length?`<div class="rowlist">${ns.slice().reverse().map(n=>`<div class="r"><div class="t">${esc(n.form.toUpperCase())}</div><div class="m">Dated ${esc(fmtDate(n.noticeDate))}${n.terminationDate?' · termination '+esc(fmtDate(n.terminationDate)):''}</div></div>`).join('')}</div>`:'<p class="hint">None yet.</p>'}</div>`;
  }
  const hist=past.length?`<details class="panel"><summary class="sec-no" style="cursor:pointer">History (${past.length})</summary><div class="rowlist" style="margin-top:6px">${past.map(x=>`<div class="r"><div><div class="t">${esc(x.tenants.map(y=>y.name).join(', '))}</div><div class="m">${esc(fmtDate(x.start))} – ${x.endedOn?esc(fmtDate(x.endedOn)):'(upcoming)'}</div></div></div>`).join('')}</div></details>`:'';
  return head+ten+(t?'':unitLeaseHtml(u)+unitApplicantsHtml(u))+hist+unitInfoHtml(u)+details;
}
// Several screened applicants renting together: one lease with all their names. Shown on a vacant unit.
function unitLeasePeople(u){
  return (data.screenings||[]).filter(s=>!s.leaseOnly&&!s.tenancyId&&(s.unitId===u.id||!s.unitId)&&s.decision&&s.decision.choice==='offer'&&String(s.applicant.name||'').trim())
    .sort((a,b)=>(b.unitId===u.id)-(a.unitId===u.id));
}
function unitLeaseHtml(u){
  const ps=unitLeasePeople(u); if(!ps.length) return '';
  const lead=ps.find(s=>((s.agreement||{}).coTenants||[]).length), on=s=>lead?(s===lead||lead.agreement.coTenants.includes(s.id)):s.unitId===u.id;
  return `<div class="panel" id="unit-lease"><h2 class="panel-h">Prepare the lease</h2><p class="hint" style="margin:4px 0 8px">Tick everyone who will rent this unit together. They all go on one lease and each of them signs it.</p>
    ${ps.map(s=>`<label class="check-row"><input type="checkbox" id="ul-${esc(s.id)}" ${on(s)?'checked':''} style="width:auto"> ${esc(s.applicant.name)}${s.unitId?'':' <span class="hint">'+esc(s.rental.property||'no unit chosen')+'</span>'}</label>`).join('')}
    <div class="actions" style="margin-top:8px"><button class="primary" data-onclick="leaseForUnit('${esc(u.id)}')">Prepare one lease</button></div></div>`;
}
function leaseForUnit(unitId){
  const u=data.units.find(x=>x.id===unitId); if(!u) return;
  const picked=unitLeasePeople(u).filter(s=>val('ul-'+s.id)===true); if(!picked.length){ toast('Tick at least one person.'); return; }
  const lead=picked.find(s=>((s.agreement||{}).coTenants||[]).length)||picked[0];
  unitLeasePeople(u).forEach(s=>{ if(s.agreement&&s.agreement.coTenants) s.agreement.coTenants=s===lead?[]:s.agreement.coTenants.filter(id=>!picked.some(p=>p.id===id)); });
  if(!lead.agreement) lead.agreement={};
  lead.agreement.coTenants=picked.filter(s=>s!==lead).map(s=>s.id);
  if(!lead.unitId){ lead.unitId=u.id; lead.rental.property=unitAddress(u); }
  lead.updatedAt=nowISO(); save(); ui={view:'agreement',id:lead.id,confirmDelete:null}; render(); window.scrollTo(0,0);
}
// Applicants for one vacant unit, side by side (#19; ADR-004, ADR-005 5a/5b). Per applicant: the policy version,
// evidence n of m complete and what is missing, each check's recorded status, and the signals to review by name.
// No result, score, income figure or ranking: applicants stay in the order they applied, and the decision is the
// landlord's own, recorded in each screening.
function unitApplicantsHtml(u){
  const ss=(data.screenings||[]).filter(s=>s.unitId===u.id&&!s.leaseOnly).sort((a,b)=>(a.createdAt||'')<(b.createdAt||'')?-1:(a.createdAt||'')>(b.createdAt||'')?1:0);
  if(!ss.length) return '';
  // B11: signals and completeness come from the screening's evidence file (v2 when its documents were read by the
  // current rules, else the legacy check), marked as on the Result card: observe mode, earlier check.
  const rows=ss.map(s=>{ let e=evaluate(s), sig=[];
    try{ const ef=evidenceModelFor(s); e=Object.assign({},e,{complete:ef.completeness.complete, total:ef.completeness.total, missing:ef.completeness.missing});
      sig=ef.signals.map(x=>x.title+(x.observe?' (observe mode)':x.earlierCheck?' (earlier check)':'')); }catch(err){}
    return {s, e, signals:e.flags.concat(sig), st:Object.fromEntries(DIMS.map(d=>[d.key,dimStatus(s,d.key)]))}; });
  const list=xs=>xs.length?`<ul style="margin:0;padding-left:16px">${xs.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:'';
  const cells={
    policy:r=>r.s.policyVersion?'Version '+esc(r.s.policyVersion):'<span class="hint">No unit policy</span>',
    evidence:r=>`<span class="chip ${evidenceClass(r.e)}">${r.e.complete} of ${r.e.total} complete</span>`,
    missing:r=>r.e.missing.length?list(r.e.missing):'Nothing missing',
    signals:r=>r.signals.length?`<b>${r.signals.length}</b>${list(r.signals)}`:'None',
  };
  const lines=[['Policy',cells.policy],['Evidence',cells.evidence],['Missing',cells.missing]]
    .concat(DIMS.map(d=>[d.short,r=>chip(dimTone(r.s,d.key),dimLabel(r.s,d.key))]))
    .concat([['Signals to review',cells.signals]]);
  const name=r=>`<a href="#/applicants/${esc(r.s.id)}">${esc(r.s.applicant.name||'Unnamed applicant')}</a>`;
  const table=`<div class="tablewrap cmp-table"><table><thead><tr><th></th>${rows.map(r=>`<th>${name(r)}</th>`).join('')}</tr></thead><tbody>
    ${lines.map(([lab,f])=>`<tr><td>${esc(lab)}</td>${rows.map(r=>`<td>${f(r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const cards=`<div class="cmp-cards">${rows.map(r=>`<div class="cmp-card"><div class="t">${name(r)}</div>
    <div class="rowlist">${lines.map(([lab,f])=>`<div class="r"><div class="m">${esc(lab)}</div><div>${f(r)}</div></div>`).join('')}</div></div>`).join('')}</div>`;
  return `<div class="panel"><h2 class="panel-h">Applicants for this unit</h2>
    <p class="hint" style="margin:4px 0 10px">Evidence on file and signals to review for each applicant, in the order they applied. Screenings started from this unit appear here. Record your own decision and reason in each screening.</p>
    ${table}${cards}</div>`;
}
// ADR-005 5d: one screening policy per unit, versioned. Saving a change makes version n+1 for new applicants only.
function policyPanelHtml(u){
  const p=currentPolicy(u), editing=!p||ui.unitForm==='policy';
  const using=v=>(data.screenings||[]).filter(s=>s.unitId===u.id&&s.policyVersion===v&&!s.leaseOnly).length;
  const docs=p?p.requiredDocs:DEFAULT_REQUIRED_DOCS;
  const view=p?`<p style="margin:6px 0 0"><span class="stamp">Version ${esc(p.version)} · locked ${esc(fmtDT(p.lockedAt))}</span></p>
      <p style="margin:8px 0 0;font-size:14px">Stated minimum credit score: <b>${esc(p.criteria.minCredit)}</b> · References and rental history: <b>Required</b></p>
      <p style="margin:4px 0 0;font-size:14px">Documents asked of every applicant: <b>${p.requiredDocs.map(t=>esc(DOC_TYPES[t]||t)).join(', ')||'none'}</b></p>
      <p class="hint" style="margin:6px 0 0">${using(p.version)} applicant${using(p.version)===1?'':'s'} screened under this version.${p.version>1?' Earlier versions stay with the applicants who started under them.':''} Changing it creates a new version for new applicants only.</p>
      ${editing?'':`<div class="actions" style="margin-top:8px"><button data-onclick="ui.unitForm='policy';render()">Change the policy</button></div>`}`:
      `<p class="hint" style="margin:6px 0 0">No policy yet. Lock one before the first applicant so every applicant for this unit is screened the same way.</p>`;
  const form=editing?`<div style="margin-top:10px">${p?`<p class="note" style="margin:0 0 8px">Saving creates version ${p.version+1}. It applies to new applicants only: applicants already started keep version ${p.version}.</p>`:''}
      <div class="field" style="max-width:260px"><label for="pol-min">Stated minimum credit score (300 to 900)</label><input id="pol-min" type="number" min="300" max="900" value="${esc(p?p.criteria.minCredit:'')}"></div>
      <p class="hint" style="margin:0 0 6px">References and rental history are always required (O. Reg. 290/98 allows income questions only with them).</p>
      <fieldset style="border:0;padding:0;margin:0"><legend class="sec-no" style="margin-bottom:4px">Documents to ask every applicant for</legend>
      ${POLICY_DOC_TYPES.map(t=>`<label class="consent"><input type="checkbox" id="pol-doc-${t}"${docs.includes(t)?' checked':''}> ${esc(DOC_TYPES[t]||t)}</label>`).join('')}</fieldset>
      <div class="actions" style="margin-top:8px"><button class="primary" data-onclick="saveUnitPolicy('${esc(u.id)}')">${p?'Save as version '+(p.version+1):'Lock policy (version 1)'}</button>${p?`<button data-onclick="ui.unitForm=null;render()">Cancel</button>`:''}</div></div>`:'';
  return `<div class="panel" id="unit-policy"><div class="sec-no">Screening policy</div>${view}${form}</div>`;
}
function saveUnitPolicy(unitId){
  const docs=POLICY_DOC_TYPES.filter(t=>val('pol-doc-'+t)===true);
  try{ const p=lockUnitPolicy(data,unitId,{minCredit:val('pol-min'),requiredDocs:docs},nowISO()); save(); ui.unitForm=null; render(); toast('Policy version '+p.version+' locked. It applies to new applicants only.'); }
  catch(e){ rentalFail(e); }
}
function screenForUnit(unitId){
  const u=data.units.find(x=>x.id===unitId); if(!u) return;
  const s=blankScreening(); s.rental.property=unitAddress(u); s.unitId=u.id; applyUnitPolicy(data,s); data.screenings.unshift(s); save();
  ui={view:'edit',id:s.id,confirmDelete:null}; render();
}
// Leases are written in the 2229E editor, which reads a screening record. A tenancy added directly gets a
// hidden lease-only record (never listed under Applicants) so the lease has one home.
function openTenancyLease(tid){
  const t=data.tenancies.find(x=>x.id===tid); if(!t) return;
  let s=t.screeningId&&data.screenings.find(x=>x.id===t.screeningId);
  if(!s){
    const u=data.units.find(x=>x.id===t.unitId)||{label:''};
    s=blankScreening(); s.leaseOnly=true; s.tenancyId=t.id; s.unitId=t.unitId;
    const f=t.tenants[0]||{}; s.applicant.name=t.tenants.map(x=>x.name).join(', '); s.applicant.email=f.email||''; s.applicant.phone=f.phone||'';
    s.rental.property=unitAddress(u); s.rental.rent=String(rentOn(t,t.start)||''); s.rental.moveIn=t.start;
    s.agreement.termType=t.term==='fixed'?'fixed':'monthly'; s.agreement.termEnd=t.fixedTermEnd||''; s.agreement.rentDay=String(t.rentDueDay||1);
    data.screenings.push(s); t.screeningId=s.id; save();
  }
  ui={view:'agreement',id:s.id,confirmDelete:null}; render(); window.scrollTo(0,0);
}
function noticeBaseFor(t){
  const o=data.owner, u=data.units.find(x=>x.id===t.unitId)||{label:''};
  return {landlordName:o.name||'', landlordAddress:o.address||'', landlordPhone:o.phone||'', tenantName:t.tenants.map(x=>x.name).join(', '),
    rentalUnit:unitAddress(u), rentAmount:String(rentOn(t,todayISO())||''), noticeDate:todayISO(), periodFrom:'', periodTo:'', amountOwed:'',
    incidentDate:'', incidentDescription:'', latePaymentHistory:'', whoMovesIn:'landlord', moveInRelationship:'', workReason:'demolition'};
}
function startNoticeForTenancy(tid){
  const t=data.tenancies.find(x=>x.id===tid); if(!t) return;
  ui.noticeTenancyId=tid; go('notices',{noticeForm:null,noticeQ1:'',noticeQ2:'',noticeData:noticeBaseFor(t)});
}
function startN4ForTenancy(tid){
  const t=data.tenancies.find(x=>x.id===tid); if(!t) return;
  const f=n4Fields(t,data.ledger||[],todayISO()); const nd=noticeBaseFor(t);
  if(f) Object.assign(nd,{periodFrom:f.periodFrom, periodTo:f.periodTo, amountOwed:String(f.amountOwed), rentAmount:String(f.rentAmount)});
  ui.noticeTenancyId=tid; go('notices',{noticeForm:'n4',noticeData:nd});
}
function recordNoticeDraft(formKey){
  const tid=ui.noticeTenancyId; if(!tid||!data.tenancies.some(t=>t.id===tid)) return;
  const nd=ui.noticeData||{}; const term=formKey==='n4'?n4TermDate(nd.noticeDate):'';
  data.notices.push({id:uid(), tenancyId:tid, form:formKey, noticeDate:nd.noticeDate||todayISO(), terminationDate:term, amounts:formKey==='n4'?{owed:nd.amountOwed||''}:null, createdAt:nowISO()});
  save();
}
