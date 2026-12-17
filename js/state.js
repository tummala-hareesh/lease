/* ======================= STATE ======================= */
let data = { screenings:[], owner:{name:'',address:'',phone:'',email:''}, ownerProfiles:[] };
let ui = { view:'home', id:null, confirmDelete:null, ownerTab:'edit', editingProfileId:null, noticeForm:null, noticeData:null, noticeQ1:'', noticeQ2:'' };
const STEPS=[{n:1,l:'Setup'},{n:2,l:'Documents'},{n:3,l:'Checks'},{n:4,l:'Result'}];
function stepInfo(s){
  const e=evaluate(s); const done=DIMS.filter(d=>dimStatus(s,d.key)!=='unchecked').length; const anyConcern=DIMS.some(d=>dimStatus(s,d.key)==='concern');
  const a=!!(s.applicant.name&&s.rental.property&&s.rental.rent);
  const docs=(s.docs||[]).length;
  return {
    1:{c:(a&&s.criteria.lockedAt)?'done':(a?'part':''),t:s.criteria.lockedAt?'Criteria locked':(a?'Lock criteria':'Applicant needed')},
    2:{c:docs?'done':(done?'skip':''),t:docs?docs+' read':(done?'Skipped':'Optional')},
    3:{c:DIMS.filter(d=>isMust(s,d)).every(d=>dimStatus(s,d.key)!=='unchecked')?(anyConcern?'warn':'done'):(done?'part':''),t:(()=>{ const mu=DIMS.filter(d=>isMust(s,d)); const md=mu.filter(d=>dimStatus(s,d.key)!=='unchecked').length; return 'Must haves '+md+'/'+mu.length+(anyConcern?' · concern':''); })()},
    4:{c:e.missing.length?'':(e.signalsToReview?'part':'done'),t:evidenceText(e,true)}
  };
}
function smartStep(s){ const i=stepInfo(s); if(!s.applicant.name||!s.rental.property||!s.criteria.lockedAt) return 1; if(i[3].c===''||i[3].c==='part') return (s.docs||[]).length?3:2; return 4; }
const LINE_ICONS={
  rent:'<rect x="3" y="6" width="18" height="12" rx="1"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9v6M18 9v6"/>',
  damage:'<path d="M3 21h18"/><path d="M5 21V9l7-5 7 5v12"/><path d="M10 21v-6h4v6"/><path d="M14 9l-3 3"/>',
  home:'<path d="M4 10l8-6 8 6v10H4z"/><path d="M10 14h4M12 12l2 2-2 2"/>',
  calendar:'<rect x="4" y="5" width="16" height="16" rx="1"/><path d="M4 10h16M9 3v4M15 3v4M8 14h2M14 14h2M8 17h2"/>',
  alert:'<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>',
  lock:'<rect x="4" y="11" width="16" height="10" rx="1"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'
};
function lineIcon(name,size){ const z=size||24; return `<svg width="${z}" height="${z}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${LINE_ICONS[name]}</svg>`; }
function stepperHtml(s){
  const i=stepInfo(s);
  return `<ol class="steps" role="list">${STEPS.map(st=>`<li><button class="stbtn ${i[st.n].c} ${ui.step===st.n?'on':''}" aria-current="${ui.step===st.n?'step':'false'}" data-onclick="goStep(${st.n})"><span class="n">${i[st.n].c==='done'?'✓':(i[st.n].c==='skip'?'–':st.n)}</span> <span class="l">${st.l}</span><span class="s">${esc(i[st.n].t)}</span></button></li>`).join('')}</ol>`;
}
function goStep(n){ ui.step=Math.max(1,Math.min(4,n)); render(); window.scrollTo({top:0,behavior:'smooth'}); }
function goDim(k){ ui.dim=k; render(); }
function stp(n){ return ui.step===n?'on':''; }
function stepWrap(n,html){ return `<div class="stp ${stp(n)}" data-step="${n}">${html}</div>`; }
function dimOrder(s){ return DIMS.filter(d=>isMust(s,d)).concat(DIMS.filter(d=>!isMust(s,d))); }
function dimNavHtml(s){
  const cur=ui.dim||'identity'; const btn=d=>`<button role="tab" class="${cur===d.key?'on':''}" data-onclick="goDim('${d.key}')"><span class="dot c-${dimStatus(s,d.key)}" data-dimdot="${d.key}"></span>${d.short}</button>`;
  const must=DIMS.filter(d=>isMust(s,d)), nice=DIMS.filter(d=>!isMust(s,d));
  const mDone=must.filter(d=>dimStatus(s,d.key)!=='unchecked').length;
  return `<div class="dimgrp"><div class="sec-no">Must haves <span class="badge" style="margin-left:4px">${mDone} of ${must.length} recorded</span></div><div class="dimnav" role="tablist">${must.map(btn).join('')}</div>
    <div class="sec-no" style="margin-top:6px">Nice to haves <span class="badge" style="margin-left:4px">optional</span></div><div class="dimnav" role="tablist">${nice.map(btn).join('')}<button class="${cur==='all'?'on':''}" data-onclick="goDim('all')">Show all</button></div></div>`;
}
function dimCardsHtml(s){
  if(ui.dim!=='all') return DIMS.filter(d=>d.key===ui.dim).map(d=>dimCard(s,d)).join('');
  const must=DIMS.filter(d=>isMust(s,d)), nice=DIMS.filter(d=>!isMust(s,d));
  return `<h4 style="margin:6px 0 8px;font-family:var(--sans)">Must haves</h4>${must.map(d=>dimCard(s,d)).join('')}<h4 style="margin:14px 0 8px;font-family:var(--sans)">Nice to haves</h4>${nice.map(d=>dimCard(s,d)).join('')}`;
}
function dimNextHtml(s){
  const cur=ui.dim||'identity'; if(cur==='all') return ''; const O=dimOrder(s); const i=O.findIndex(d=>d.key===cur);
  return i<O.length-1?`<div class="dimnext"><button class="small" data-onclick="goDim('${O[i+1].key}')">Next check: ${O[i+1].short} →</button></div>`:`<div class="dimnext"><button class="small primary" data-onclick="goStep(4)">All checks reviewed: see the result →</button></div>`;
}
function stepFootHtml(){
  const n=ui.step; const prev=STEPS[n-2], next=STEPS[n];
  return `<div class="stfoot noprint"><div>${prev?`<button data-onclick="goStep(${n-1})">← ${prev.l}</button>`:''}</div><div style="display:flex;gap:8px;flex-wrap:wrap">${n===4?`<button class="${needsReview(cur())?'primary':''}" data-onclick="ui.view='report';render();window.scrollTo(0,0)">View report (evidence file)</button>`:''}${next?`<button class="primary" data-onclick="goStep(${n+1})">Next: ${next.l} →</button>`:''}</div></div>`;
}
function uid(){ return Math.random().toString(36).slice(2,10); }
function nowISO(){ return new Date().toISOString(); }
function todayISO(){ const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function fmtDate(iso){ if(!iso) return '-'; const d=new Date(iso.length===10?iso+'T12:00:00':iso); return d.toLocaleDateString('en-CA',{year:'numeric',month:'short',day:'numeric'}); }
function fmtDT(iso){ if(!iso) return '-'; const d=new Date(iso); return fmtDate(iso)+' '+d.toLocaleTimeString('en-CA',{hour:'2-digit',minute:'2-digit'}); }
function money(n){ return '$'+Number(n||0).toLocaleString('en-CA',{minimumFractionDigits:0,maximumFractionDigits:2}); }
function toast(m){ const t=document.getElementById('toast'); t.textContent=m; t.classList.add('show'); clearTimeout(toast._h); toast._h=setTimeout(()=>t.classList.remove('show'),2200); }
function cur(){ return data.screenings.find(s=>s.id===ui.id); }

function blankScreening(){
  return { id:uid(), createdAt:nowISO(), updatedAt:nowISO(),
    applicant:{name:'',email:'',phone:'',address:''},
    rental:{property:'',rent:'',moveIn:''},
    criteria:{minCredit:'',refRequired:true,lockedAt:null},
    consents:{}, consentPurposes:{}, checks:{}, credit:{score:''}, income:{monthly:''},
    decision:{text:'',date:''}, applicantResponse:'', docCheck:null, sourceVerified:{method:'',date:'',steps:[]}, attestation:{given:false,at:null}, docs:[], docConfirm:{idPhoto:false,employer:false}, manual:{}, prelim:null, prelimIn:{}, source:null, sentAt:null, ackAt:null, downloadedAt:null,
    agreement:{termType:'fixed',termEnd:'',rentDay:'1',rentMethod:'',includesHeat:false,includesWater:false,includesElectricity:false,parkingSpaces:'0',parkingCost:'',smokingAllowed:false,insuranceRequired:true,additionalTerms:'',generatedAt:null} };
}
function newScreening(){ const s=blankScreening(); data.screenings.unshift(s); save(); ui={view:'edit',id:s.id,confirmDelete:null}; render(); }
function sampleScreening(){
  const s=blankScreening();
  s.applicant={name:'Sample Applicant',email:'sample@example.com',phone:'416-555-0100',address:'12 Example St, Mississauga ON'};
  s.rental={property:'45 Demo Ave, Unit 2, Toronto ON',rent:'2100',moveIn:''};
  s.criteria={minCredit:650,refRequired:true,lockedAt:nowISO()};
  ['credit','reference','public','employment'].forEach(k=>s.consents[k]={given:true,at:nowISO()});
  const t=todayISO();
  CONSENT_PURPOSES.forEach(p=>s.consentPurposes[p.key]={date:t,how:'paper',recordedAt:nowISO()});
  s.checks={identity:{status:'clear',source:'Government photo ID sighted in person',date:t,note:'Ontario driver licence, name matches.'},
    employment:{status:'clear',source:'Employment letter',date:t,note:'Employed 3 years.'},
    references:{status:'clear',source:'Previous landlord',date:t,note:'Rent paid on time, no complaints.'},
    ltb:{status:'clear',source:'LTB Open Data Catalogue',date:t,note:'No orders found.'},
    court:{status:'clear',source:'Ontario Courts Public Portal (Toronto region)',date:t,note:''},
    bankruptcy:{status:'clear',source:'OSB Bankruptcy and Insolvency search',date:t,note:''}};
  s.credit={score:'702'}; s.income={monthly:'6400'};
  s.sample=true;
  data.screenings.unshift(s); save(); ui={view:'edit',id:s.id,confirmDelete:null,step:1}; render();
}
function setPath(obj,path,val){ const p=path.split('.'); let o=obj; for(let i=0;i<p.length-1;i++){ if(o[p[i]]==null) o[p[i]]={}; o=o[p[i]]; } o[p[p.length-1]]=val; }
function setv(path,val){ const s=cur(); if(!s) return; setPath(s,path,val); s.updatedAt=nowISO(); save(); refreshLive(); }
function setvR(path,val){
  const s=cur(); if(!s) return; setPath(s,path,val);
  const m=path.match(/^checks\.(\w+)\.status$/); if(m && val!=='unchecked' && !(s.checks[m[1]].date)) s.checks[m[1]].date=todayISO();
  s.updatedAt=nowISO(); save(); render();
}
function toggleConsent(type,on){ const s=cur(); toggleV1Consent(data,s,type,on,nowISO()); s.updatedAt=nowISO(); save(); render(); }
// ADR-005 5d: a screening linked to a unit takes the unit's current policy; the first lock on a unit with no policy
// creates its version 1. A screening not linked to a unit locks its own criteria, as before.
function lockCriteria(){
  const s=cur(); const st=policyState(data,s);
  if(st.kind==='unit_policy_available'){ const p=applyUnitPolicy(data,s); s.updatedAt=nowISO(); save(); render(); toast('Screening under the unit policy, version '+p.version); return; }
  const mc=parseInt(s.criteria.minCredit,10);
  if(!(mc>=300 && mc<=900)){ toast('Enter a minimum credit score between 300 and 900'); setTimeout(()=>{const f=document.getElementById('criteria-min-credit');if(f){f.style.borderColor='var(--red)';f.style.boxShadow='0 0 0 2px rgba(154,51,36,.2)';f.focus();setTimeout(()=>{f.style.borderColor='';f.style.boxShadow='';},2500);}},0); return; }
  if(!s.applicant.name.trim()){ toast('Enter the applicant name first'); return; }
  if(st.kind==='unit_no_policy'){
    try{ lockUnitPolicy(data,s.unitId,{minCredit:mc},nowISO()); }catch(e){ toast(e.message); return; }
    applyUnitPolicy(data,s); s.updatedAt=nowISO(); save(); render(); toast('Criteria locked as version 1 of this unit\'s screening policy'); return;
  }
  s.criteria.minCredit=mc; s.criteria.refRequired=true; s.criteria.lockedAt=nowISO(); s.updatedAt=nowISO(); save(); render(); toast('Criteria locked');
}
function duplicateScreening(){
  const s=cur(); const n=blankScreening(); n.applicant=JSON.parse(JSON.stringify(s.applicant)); n.rental=JSON.parse(JSON.stringify(s.rental));
  if(s.unitId){ n.unitId=s.unitId; applyUnitPolicy(data,n); }
  data.screenings.unshift(n); save(); ui={view:'edit',id:n.id,confirmDelete:null}; render(); toast('New screening created with the same details');
}
function removeScreening(id){
  if(ui.confirmDelete!==id){ ui.confirmDelete=id; render(); return; }
  data.screenings=data.screenings.filter(s=>s.id!==id); save(); ui={view:'home',id:null,confirmDelete:null}; render(); toast('Deleted');
}
function openScreening(id){ ui={view:'edit',id,confirmDelete:null}; render(); }
