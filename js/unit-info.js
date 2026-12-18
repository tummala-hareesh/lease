/* ======================= ABOUT THE UNIT (asked once, used in every lease) ======================= */
// Parking, services, utilities, smoking and house rules belong to the rental, so they are asked on the unit page and
// saved as unit.leaseInfo. Tested in tests/unit-info.test.js.
//
//   unit.leaseInfo ─▶ unitLeaseFields(info) ─▶ applyUnitInfo(agreement, info): fills the lease's own answers
//   An answer changed on one lease (agreement.edited) wins there and never changes the unit. A lease already
//   generated or signed is left alone. Unanswered questions stay unanswered.
const UNIT_RULES=[
  ['noAdhesive','No adhesives on the walls','The tenant will not use adhesives on the walls, such as tape, adhesive hooks or mounting strips.'],
];
function unitLeaseFields(info){
  const i=info||{}, f={}, has=k=>i[k]!=null&&String(i[k]).trim()!=='';
  ['parkingSpaces','parkingCost','parkingDescription','storageDescription','unitOther','condo','gas','airConditioning','laundry','guestParking','utilityDetails','keyDescription','smokingAllowed','smokingDetails'].forEach(k=>{ if(has(k)) f[k]=String(i[k]).trim(); });
  ['includesHeat','includesWater','includesElectricity','insuranceRequired'].forEach(k=>{ if(has(k)) f[k]=i[k]==='yes'; });
  const other=[i.internet==='yes'?'High-speed internet':'',String(i.otherServices||'').trim()].filter(Boolean).join(', '); if(other) f.otherServices=other;
  const rules=UNIT_RULES.filter(([k])=>i[k]==='yes').map(x=>x[2]).concat(String(i.houseRules||'').split('\n').map(x=>x.trim()).filter(Boolean)); if(rules.length) f.additionalTerms=rules.join('\n');
  return f;
}
// Returns true when something changed. `defaults` are the lease's blank answers.
function applyUnitInfo(ag,info,defaults){
  const f=unitLeaseFields(info), was=ag.fromUnit||{}, edited=ag.edited||{}, same=(a,b)=>String(a==null?'':a)===String(b==null?'':b); let changed=false;
  new Set([...Object.keys(f),...Object.keys(was)]).forEach(k=>{
    const next=k in f?f[k]:defaults[k];
    if(edited[k]||same(ag[k],next)||!(same(ag[k],defaults[k])||(k in was&&same(ag[k],was[k])))) return;
    ag[k]=next; changed=true;
  });
  if(JSON.stringify(was)!==JSON.stringify(f)){ ag.fromUnit=f; changed=true; }
  return changed;
}
function unitInfoLine(info){
  const f=unitLeaseFields(info), inc=[['includesHeat','heat'],['includesWater','water'],['includesElectricity','electricity']].filter(x=>f[x[0]]).map(x=>x[1]).concat(f.otherServices?[f.otherServices]:[]);
  return [f.parkingSpaces!=null?(Number(f.parkingSpaces)?f.parkingSpaces+' parking':'No parking'):'',inc.length?'Included: '+inc.join(', '):'',f.smokingAllowed==='false'?'No smoking':'',f.additionalTerms?f.additionalTerms.split('\n').length+' house rule'+(f.additionalTerms.includes('\n')?'s':''):''].filter(Boolean).join(' · ');
}
function setUnitInfo(unitId,key,v){
  const u=(data.units||[]).find(x=>x.id===unitId); if(!u) return;
  u.leaseInfo=Object.assign({},u.leaseInfo,{[key]:v===true?'yes':v===false?'no':v}); save();
  const el=document.getElementById('unit-info-line'); if(el) el.textContent=unitInfoLine(u.leaseInfo);
  toast('Saved. New leases for this unit start with it.');
}
function unitInfoHtml(u){
  const i=u.leaseInfo||{}, id=k=>'ui-'+k, on=k=>`data-onchange="setUnitInfo('${esc(u.id)}','${k}',this.value)"`;
  const sel=(k,l,opts)=>`<div class="field"><label for="${id(k)}">${l}</label><select id="${id(k)}" ${on(k)}>${[['','Not answered yet']].concat(opts||[['yes','Yes'],['no','No']]).map(([v,t])=>`<option value="${v}"${String(i[k]||'')===v?' selected':''}>${t}</option>`).join('')}</select></div>`;
  const inp=(k,l,ph,type)=>`<div class="field"><label for="${id(k)}">${l}</label><input id="${id(k)}" type="${type||'text'}" ${type==='number'?'min="0" step="0.01" ':''}value="${esc(i[k]||'')}" placeholder="${esc(ph||'')}" ${on(k)}></div>`;
  const chk=(k,l)=>`<label class="check-row"><input type="checkbox" id="${id(k)}" ${i[k]==='yes'?'checked':''} data-onchange="setUnitInfo('${esc(u.id)}','${k}',this.checked)" style="width:auto"> ${l}</label>`;
  const use=[['free','Yes, no charge'],['paid','Yes, pay per use'],['no','No']], who=[['yes','Included in the rent'],['no','Tenant pays']], h=t=>`<div class="sec-no" style="margin:14px 0 4px">${t}</div>`;
  return `<details class="unit-more" id="unit-info"${u.leaseInfo?'':' open'}><summary>About this unit: parking, services and house rules <span class="hint" id="unit-info-line">${esc(unitInfoLine(i))}</span></summary>
    <div class="panel" style="margin-top:8px"><p class="hint" style="margin:0">Answer once. Every new lease for this unit starts with these answers, and you can still change them on a lease.</p>
    ${h('Parking and storage')}
    <div class="row">${sel('parkingSpaces','Parking spaces',[['0','None'],['1','1 space'],['2','2 spaces'],['3','3 spaces']])}${inp('parkingDescription','Which spaces','e.g. Stall 3, outdoor')}</div>
    <div class="row">${inp('parkingCost','Parking cost, if not in the rent ($ a month)','0 if included','number')}${sel('guestParking','Guest parking',use)}</div>
    <div class="row">${inp('storageDescription','Storage','e.g. Locker B2')}${inp('unitOther','Other spaces included','e.g. Shared backyard')}</div>
    ${h('Utilities')}
    <div class="row">${sel('includesHeat','Heat',who)}${sel('includesWater','Water',who)}${sel('includesElectricity','Electricity',who)}</div>
    ${inp('utilityDetails','Utilities the tenant pays: how it works','e.g. Tenant opens an account with the hydro company')}
    ${h('Services included in the rent')}
    <div class="row">${sel('internet','High-speed internet')}${sel('gas','Gas')}${sel('airConditioning','Air conditioning')}</div>
    <div class="row">${sel('laundry','On-site laundry',use)}${inp('otherServices','Anything else included','e.g. Cable TV, snow removal')}</div>
    ${h('Building')}
    <div class="row">${sel('condo','Is it in a condominium?')}${sel('insuranceRequired','Tenant liability insurance',[['yes','Required'],['no','Not required']])}${inp('keyDescription','Keys, fobs and cards','e.g. 2 unit keys, 1 fob')}</div>
    ${h('House rules')}
    <div class="row">${sel('smokingAllowed','Smoking and vaping',[['false','No smoking or vaping anywhere'],['true','Allowed only in some places']])}${inp('smokingDetails','If allowed, where','e.g. Back patio only')}</div>
    ${UNIT_RULES.map(([k,l])=>chk(k,l)).join('')}
    <div class="field" style="margin-top:8px"><label for="${id('houseRules')}">Other house rules, one per line</label><textarea id="${id('houseRules')}" rows="3" placeholder="e.g. The shared laundry room is open from 8 a.m. to 10 p.m." ${on('houseRules')}>${esc(i.houseRules||'')}</textarea></div>
    <p class="hint" style="margin:0">House rules print as additional terms on the lease attachment. Rules that ban pets or guests, or ask for a damage deposit, are void in Ontario.</p></div></details>`;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { UNIT_RULES, unitLeaseFields, applyUnitInfo, unitInfoLine };
