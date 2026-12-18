/* ======================= AGREEMENT (Ontario Standard Lease) ======================= */
const LEASE_DEFAULTS={termType:'fixed',termEnd:'',rentDay:'1',rentMethod:'',rentPayableTo:'',firstRentDate:'',firstRentAmount:'',includesHeat:false,includesWater:false,includesElectricity:false,otherServices:'',parkingSpaces:'0',parkingCost:'',parkingDescription:'',storageDescription:'',unitOther:'',landlordNoticeAddress:'',coLandlord:'',additionalTenants:'',hasDiscount:false,discountAmount:'',discountDescription:'',depositHeld:false,depositAmount:'',depositDate:'',keyDeposit:false,keyDepositAmount:'',keyReplacementCost:'',smokingAllowed:false,smokingDetails:'',insuranceRequired:true,changesNotes:'',additionalTerms:'',generatedAt:null,condo:'',emailNotices:'',nsfCharge:'',gas:'',airConditioning:'',laundry:'',guestParking:'',utilityDetails:'',keyDescription:''};
function fillLeaseDefaults(ag){ Object.keys(LEASE_DEFAULTS).forEach(k=>{ if(!(k in ag)) ag[k]=LEASE_DEFAULTS[k]; }); if(!Array.isArray(ag.coTenants)) ag.coTenants=[]; return ag; }
function changeLease(fn){ const s=cur(); if(!s) return; if(!s.agreement) s.agreement={}; fillLeaseDefaults(s.agreement); fn(s,s.agreement); s.updatedAt=nowISO(); save(); render(); }
// Corrections to how LEASE split a name or an address into the form's separate boxes.
function setTenantLast(i,v){ changeLease((s,ag)=>{ const p=leaseTenants(data,s)[i]; if(p) ag.lastNames=Object.assign({},ag.lastNames,{[p.name]:String(v).trim()}); }); }
function setLeaseAddress(which,part,v){ changeLease((s,ag)=>{ const line=which==='unit'?(s.rental.property||''):leaseNoticeAddress(data.owner,s), key=which==='unit'?'unitAddr':'noticeAddr';
  ag[key]={for:line, parts:Object.assign(leaseAddress(line,ag[key]),{[part]:String(v).trim()})}; }); }
function toggleCoTenant(id,on){ changeLease((s,ag)=>{ if(on&&!leaseCandidates(data,s).some(x=>x.id===id)) return; ag.coTenants=ag.coTenants.filter(x=>x!==id).concat(on?[id]:[]); }); }
function setAgreement(field, val){
  const s=cur(); if(!s) return;
  if(!s.agreement) s.agreement={};
  const ag=s.agreement;
  fillLeaseDefaults(ag);
  ag.edited=Object.assign({},ag.edited,{[field]:true});
  ag[field]=val; s.updatedAt=nowISO(); save(); refreshAgreementLive();
}
function refreshAgreementLive(){
  const s=cur(); if(!s) return; const ag=s.agreement||{};
  const show=(id,v)=>{ const el=document.getElementById(id); if(el) el.style.display=v?'':'none'; };
  show('ag-term-end', ag.termType==='fixed');
  show('ag-discount-detail', ag.hasDiscount);
  show('ag-deposit-detail', ag.depositHeld);
  show('ag-keydeposit-detail', ag.keyDeposit);
  show('ag-smoking-detail', isYes(ag.smokingAllowed));
  show('ag-parking-cost', Number(ag.parkingSpaces||0)>0);
}
// The 17 sections of Form 2229E as one line each (what is filled in) with Edit; signing sits beside them.
function leaseSummaries(s){
  const ag=s.agreement||{}, o=data.owner, a=s.applicant, r=s.rental, yes=v=>v===true||v==='true';
  const inc=[['includesHeat','heat'],['includesWater','water'],['includesElectricity','electricity']].filter(([k])=>ag[k]).map(x=>x[1]).concat(ag.otherServices?[ag.otherServices]:[]);
  return {1:[[o.name||'Landlord not set',ag.coLandlord].filter(Boolean).join(' and '),leaseTenants(data,s).map(p=>p.name).filter(Boolean).join(', ')||'Tenant not set'].join(' · '),
    2:(r.property||'No address')+(Number(ag.parkingSpaces)>0?' · '+ag.parkingSpaces+' parking':''),
    3:ag.landlordNoticeAddress||o.address||'Address for notices not set',
    4:(r.moveIn?'From '+fmtDate(r.moveIn):'Start date not set')+' · '+(ag.termType==='fixed'?(ag.termEnd?'fixed to '+fmtDate(ag.termEnd):'fixed term'):'month to month'),
    5:(r.rent?money2(r.rent):'Rent not set')+' due on day '+(ag.rentDay||1)+(ag.rentMethod?' · '+ag.rentMethod:''),
    6:inc.length?'Included: '+inc.join(', '):'No utilities included',
    7:ag.hasDiscount?'Discount '+money2(ag.discountAmount||0):'No discount', 8:ag.depositHeld?'Deposit '+money2(ag.depositAmount||r.rent||0):'No rent deposit',
    9:ag.keyDeposit?'Key deposit '+money2(ag.keyDepositAmount||0):'No key deposit', 10:yes(ag.smokingAllowed)?'Smoking allowed: '+(ag.smokingDetails||'where?'):'No smoking or vaping',
    11:ag.insuranceRequired?'Tenant insurance required':'Insurance not required', 12:ag.changesNotes||'Standard wording', 13:'Standard wording', 14:'Standard wording',
    15:(ag.additionalTerms||'').trim()?(ag.additionalTerms.trim().split('\n').length+' additional term'+(ag.additionalTerms.trim().split('\n').length===1?'':'s')):'None', 16:'Standard wording', 17:'On paper, or sign on this device (beside)'};
}
function leaseLayout(s,html){
  const rx=/<h3 style="margin-top:\d+px">Section (\d+) — ([^<]+)<\/h3>/g; const sum=leaseSummaries(s);
  const parts=html.split(rx); // [head, n, title, body, n, title, body, ...]
  let out=parts[0];
  for(let i=1;i<parts.length;i+=3){
    let body=parts[i+2], tail='';
    const cut=body.indexOf('<div class="note" style="margin-top:24px">'); if(cut>=0){ tail=body.slice(cut); body=body.slice(0,cut); }
    out+=`<details class="lsec"><summary><span class="lsec-t"><b>${esc(parts[i+1])}</b><span>${esc(sum[parts[i]]||'')}</span></span><span class="lsec-e">Edit</span></summary><div class="lsec-b">${body}</div></details>`+tail;
  }
  return `<div class="lease-grid"><div class="lease-main">${out}</div><aside class="lease-side">${esignPanelHtml(s)}</aside></div>`;
}
function renderAgreement(el){
  const s=cur(); if(!s){ el.innerHTML='<p>No screening selected.</p>'; return; }
  // ensure all defaults present without triggering a save
  if(!s.agreement) s.agreement={};
  fillLeaseDefaults(s.agreement);
  const unit=s.unitId&&(data.units||[]).find(x=>x.id===s.unitId), ten0=esignTenancy(s);
  if(unit&&!s.agreement.generatedAt&&!esignSession(s)&&!(ten0&&ten0.signedLease)&&applyUnitInfo(s.agreement,unit.leaseInfo,LEASE_DEFAULTS)) save();
  const ag=s.agreement; const o=data.owner; const a=s.applicant; const r=s.rental;
  const ownerMissing=!(o.name&&o.address), people=leaseTenants(data,s), open=leaseOpenQuestions(o,s,people), leadS=leadLeaseOf(data,s);
  const ask=(k,lbl,opts)=>`<div class="field"><label>${lbl}</label>${sel(k,[['','Not answered yet']].concat(opts||[['yes','Yes'],['no','No']]))}</div>`;
  const addrRow=(which,ad)=>`<p class="hint" style="margin:8px 0 4px">How it goes on the form. Correct any box that is wrong.</p><div class="row addr-split">${[['unit','Unit'],['no','Street number'],['street','Street name'],['city','City'],['prov','Province'],['pc','Postal code']].filter(x=>which!=='unit'||x[0]!=='prov').map(([p,l])=>`<div class="field"><label>${l}</label><input type="text" value="${esc(ad[p])}" data-onchange="setLeaseAddress('${which}','${p}',this.value)"></div>`).join('')}</div>`;
  const chk=(k,lbl)=>`<label class="check-row"><input type="checkbox" ${ag[k]?'checked':''} data-onchange="setAgreement('${k}',this.checked)" style="width:auto"> ${lbl}</label>`;
  const sel=(k,opts)=>`<select data-onchange="setAgreement('${k}',this.value)">${opts.map(([v,t])=>`<option value="${v}" ${String(ag[k])===String(v)?'selected':''}>${t}</option>`).join('')}</select>`;
  const lastGen=ag.generatedAt?`<span style="font-size:12px;color:var(--muted);margin-left:12px">Last generated ${esc(fmtDT(ag.generatedAt))}</span>`:'';
  const wasOpen=el.querySelectorAll&&ui.leaseOpenFor===s.id?[...el.querySelectorAll('.lsec')].map(x=>x.open):[]; ui.leaseOpenFor=s.id; // keep sections open across a redraw
  el.innerHTML=leaseLayout(s,`
  <div class="actions noprint" style="align-items:center;flex-wrap:wrap;gap:8px">
    ${s.leaseOnly&&s.unitId?`<a class="button-link" href="#/rentals/${esc(s.unitId)}">← Back to rental</a>`:`<button data-onclick="ui.view='edit';goStep(4);render()">← Back to result</button>`}
    <button class="primary" data-onclick="downloadLeasePdf()" title="Fill in the official Ontario form with these details">${ag.generatedAt?'Generate the lease again':'Generate lease'} (Form 2229E)</button>
    ${lastGen}
  </div>
  <div class="panel">
    <div class="sec-no">Ontario Standard Lease · Form 2229E (December 2020) · O. Reg. 9/18</div>
    <h2 style="font-size:22px;margin:2px 0 6px">Residential Tenancy Agreement</h2>
    <p class="hint">${esc(r.property||'No property entered')} · ${a.name||'Unnamed applicant'}</p>
    <p class="hint" style="margin-top:2px">Official blank form: <a href="https://forms.mgcs.gov.on.ca/en/dataset/047-2229" target="_blank" rel="noopener noreferrer">forms.mgcs.gov.on.ca/en/dataset/047-2229</a></p>
    ${ownerMissing?`<div class="note" style="margin-top:10px">Owner profile is incomplete — landlord fields will be blank. <button class="small" data-onclick="go('settings',{ownerTab:'edit'})">Fill in owner details</button></div>`:''}
    ${leadS?`<div class="note" style="margin-top:10px"><b>${esc(a.name||'This applicant')} is on ${esc(leadS.applicant.name||'another applicant')}'s lease.</b> Everyone signs that one. <a href="#/applicants/${esc(leadS.id)}/lease">Open that lease</a></div>`:''}
    ${unit?`<p class="hint" style="margin-top:8px">Parking, services and house rules start from <a href="#/rentals/${esc(unit.id)}">this unit's answers</a>. Changes here apply to this lease only.</p>`:''}
    ${open.length?`<div class="note" id="lease-open" style="margin-top:10px"><b>Blank on the form until you answer:</b> ${open.map(q=>esc(q.text)+' (section '+q.sec+')').join(', ')}.</div>`:''}

    <h3 style="margin-top:22px">Section 1 — Parties to the Agreement</h3>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:8px">
      <div>
        <div class="sec-no" style="margin-bottom:6px">Landlord</div>
        <div><b>${esc(o.name||'—')}</b></div>
        <div style="font-size:14px;color:var(--muted)">${esc(o.address||'—')}</div>
        <div style="font-size:14px;color:var(--muted)">${[o.phone,o.email].filter(Boolean).map(esc).join(' · ')||'—'}</div>
        <p class="hint" style="margin-top:4px"><button class="small" data-onclick="go('settings',{ownerTab:'edit'})">Edit owner profile ↑</button></p>
        <div class="field" style="margin-top:8px"><label>Co-landlord name (if any)</label><input type="text" value="${esc(ag.coLandlord||'')}" placeholder="Optional" data-onchange="setAgreement('coLandlord',this.value)"></div>
      </div>
      <div>
        <div class="sec-no" style="margin-bottom:6px">Tenant</div>
        <div><b>${esc(a.name||'—')}</b></div>
        <div style="font-size:14px;color:var(--muted)">${esc(a.email||'—')}</div>
        <div style="font-size:14px;color:var(--muted)">${esc(a.phone||'—')}</div>
        <p class="hint" style="margin-top:4px">From applicant section (Step 1).</p>
        <div class="field" style="margin-top:8px"><label>Anyone else renting who was not screened in LEASE (one name per line)</label><textarea rows="2" placeholder="Optional" data-onchange="setAgreement('additionalTenants',this.value)">${esc(ag.additionalTenants||'')}</textarea></div>
      </div>
    </div>
    ${coTenantsHtml(s)}
    <div class="sec-no" style="margin:12px 0 4px">Last names on the form</div>
    <div class="row">${people.map((p,i)=>p.name?`<div class="field"><label>Last name of ${esc(p.name)}</label><input type="text" value="${esc(splitPersonName(p.name,(ag.lastNames||{})[p.name]).last)}" data-onchange="setTenantLast(${i},this.value)"></div>`:'').join('')}</div>

    <h3 style="margin-top:20px">Section 2 — Rental Unit</h3>
    <p style="margin:4px 0 2px">${esc(r.property||'—')}</p>
    <p class="hint">Address entered in Step 1 of screening.</p>
    ${addrRow('unit',leaseAddress(r.property||'',ag.unitAddr))}
    ${ask('condo','Is the unit in a condominium?')}
    <div class="row" style="margin-top:8px">
      <div class="field"><label>Parking space(s) included</label>${sel('parkingSpaces',[['0','None'],['1','1 space'],['2','2 spaces'],['3','3 spaces']])}</div>
      <div class="field" id="ag-parking-cost" style="display:${Number(ag.parkingSpaces||0)>0?'':'none'}"><label>Parking cost if not in rent ($)</label><input type="number" value="${esc(ag.parkingCost||'')}" min="0" step="0.01" placeholder="0 if included" data-onchange="setAgreement('parkingCost',this.value)"></div>
    </div>
    <div class="row">
      <div class="field"><label>Parking description (stall #, etc.)</label><input type="text" value="${esc(ag.parkingDescription||'')}" placeholder="e.g. Stall 3, outdoor" data-onchange="setAgreement('parkingDescription',this.value)"></div>
      <div class="field"><label>Storage locker / unit</label><input type="text" value="${esc(ag.storageDescription||'')}" placeholder="e.g. Locker B2, or None" data-onchange="setAgreement('storageDescription',this.value)"></div>
    </div>
    <div class="field"><label>Other spaces included (e.g. yard, garage)</label><input type="text" value="${esc(ag.unitOther||'')}" placeholder="Optional" data-onchange="setAgreement('unitOther',this.value)"></div>

    <h3 style="margin-top:20px">Section 3 — Contact Information for Landlord</h3>
    <p class="hint">Address where the landlord can receive notices from the tenant. Defaults to the owner profile address.</p>
    <div class="field"><label>Address for serving notices</label><input type="text" value="${esc(ag.landlordNoticeAddress||o.address||'')}" placeholder="Street address for notices" data-onchange="setAgreement('landlordNoticeAddress',this.value)"></div>
    ${addrRow('notice',leaseAddress(leaseNoticeAddress(o,s),ag.noticeAddr))}
    ${ask('emailNotices','Do the landlord and every tenant agree to get notices by email?')}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
      <div><div class="sec-no" style="margin-bottom:4px">Phone</div><div style="font-size:14px">${esc(o.phone||'—')}</div></div>
      <div><div class="sec-no" style="margin-bottom:4px">Email</div><div style="font-size:14px">${esc(o.email||'—')}</div></div>
    </div>
    <p class="hint" style="margin-top:4px">Phone and email are from the owner profile.</p>

    <h3 style="margin-top:20px">Section 4 — Term of Tenancy Agreement</h3>
    <div class="row">
      <div class="field"><label>Start date</label><input type="date" value="${esc(r.moveIn||'')}" data-onchange="setv('rental.moveIn',this.value)"></div>
      <div class="field"><label>Tenancy type</label>${sel('termType',[['fixed','Fixed term — ends on end date'],['monthly','Month-to-month — continues until notice']])}</div>
    </div>
    <div class="field" id="ag-term-end" style="display:${ag.termType==='fixed'?'':'none'}">
      <label>End date (fixed term)</label><input type="date" value="${esc(ag.termEnd||'')}" data-onchange="setAgreement('termEnd',this.value)">
      <p class="hint">After the fixed term ends, the tenancy automatically becomes month-to-month unless both parties agree to a new fixed term.</p>
    </div>

    <h3 style="margin-top:20px">Section 5 — Rent</h3>
    <div class="row">
      <div class="field"><label>Base rent ($/month)</label><input type="number" value="${esc(r.rent||'')}" min="0" step="0.01" data-onchange="setv('rental.rent',this.value)"></div>
      <div class="field"><label>Due on day of month</label><input type="number" value="${esc(ag.rentDay||'1')}" min="1" max="31" data-onchange="setAgreement('rentDay',this.value)"></div>
    </div>
    <div class="row">
      <div class="field"><label>Payment method</label><input type="text" value="${esc(ag.rentMethod||'')}" placeholder="e.g. e-Transfer, cheque, cash" data-onchange="setAgreement('rentMethod',this.value)"></div>
      <div class="field"><label>Payable to (name)</label><input type="text" value="${esc(ag.rentPayableTo||o.name||'')}" placeholder="Landlord name or company" data-onchange="setAgreement('rentPayableTo',this.value)"></div>
    </div>
    <div class="row">
      <div class="field"><label>First payment date</label><input type="date" value="${esc(ag.firstRentDate||r.moveIn||'')}" data-onchange="setAgreement('firstRentDate',this.value)"></div>
      <div class="field"><label>First payment amount ($)</label><input type="number" value="${esc(ag.firstRentAmount||r.rent||'')}" min="0" step="0.01" placeholder="May differ if partial month" data-onchange="setAgreement('firstRentAmount',this.value)"></div>
    </div>
    <div class="field" style="max-width:320px"><label>Charge for a bounced (NSF) cheque ($, at most 20)</label><input type="number" value="${esc(ag.nsfCharge||'')}" min="0" max="20" step="0.01" placeholder="Optional" data-onchange="setAgreement('nsfCharge',this.value)"></div>

    <h3 style="margin-top:20px">Section 6 — Services and Utilities</h3>
    <p class="hint">Check each item that is included in the rent amount above.</p>
    <div style="display:flex;flex-wrap:wrap;gap:8px 24px;margin:6px 0">
      ${[['includesHeat','Heat'],['includesWater','Water and hot water'],['includesElectricity','Electricity']].map(([k,lbl])=>chk(k,lbl)).join('')}
    </div>
    <div class="field" style="margin-top:8px"><label>Other services included (e.g. internet, air conditioning)</label><input type="text" value="${esc(ag.otherServices||'')}" placeholder="None, or describe" data-onchange="setAgreement('otherServices',this.value)"></div>
    <div class="row">${ask('gas','Gas included?')}${ask('airConditioning','Air conditioning included?')}</div>
    <div class="row">${[['laundry','On-site laundry'],['guestParking','Guest parking']].map(([k,l])=>ask(k,l,[['free','Yes, no charge'],['paid','Yes, pay per use'],['no','No']])).join('')}</div>
    <div class="field"><label>Utilities the tenant pays: how it works</label><input type="text" value="${esc(ag.utilityDetails||'')}" placeholder="e.g. Tenant opens an account with the hydro company" data-onchange="setAgreement('utilityDetails',this.value)"></div>

    <h3 style="margin-top:20px">Section 7 — Rent Discounts</h3>
    <p class="hint">A rent discount reduces what the tenant pays. The discount amount is included in the base rent above; describe it here if applicable.</p>
    ${chk('hasDiscount','A rent discount applies')}
    <div id="ag-discount-detail" style="display:${ag.hasDiscount?'':'none'}">
      <div class="row" style="margin-top:6px">
        <div class="field"><label>Discount amount ($/month)</label><input type="number" value="${esc(ag.discountAmount||'')}" min="0" step="0.01" data-onchange="setAgreement('discountAmount',this.value)"></div>
        <div class="field"><label>Discount description</label><input type="text" value="${esc(ag.discountDescription||'')}" placeholder="e.g. Lawn maintenance discount" data-onchange="setAgreement('discountDescription',this.value)"></div>
      </div>
    </div>

    <h3 style="margin-top:20px">Section 8 — Rent Deposit</h3>
    <p class="hint">A landlord may collect a last month's rent deposit. It earns annual interest at the rent increase guideline rate.</p>
    ${chk('depositHeld','A rent deposit has been collected')}
    <div id="ag-deposit-detail" style="display:${ag.depositHeld?'':'none'}">
      <div class="row" style="margin-top:6px">
        <div class="field"><label>Deposit amount ($)</label><input type="number" value="${esc(ag.depositAmount||r.rent||'')}" min="0" step="0.01" data-onchange="setAgreement('depositAmount',this.value)"></div>
        <div class="field"><label>Date deposit paid</label><input type="date" value="${esc(ag.depositDate||'')}" data-onchange="setAgreement('depositDate',this.value)"></div>
      </div>
    </div>

    <h3 style="margin-top:20px">Section 9 — Key Deposit</h3>
    <p class="hint">A key deposit can be collected only if it does not exceed the cost to replace the key. It must be returned when the tenancy ends.</p>
    ${chk('keyDeposit','A key deposit has been collected')}
    <div id="ag-keydeposit-detail" style="display:${ag.keyDeposit?'':'none'}">
      <div class="row" style="margin-top:6px">
        <div class="field"><label>Deposit amount ($)</label><input type="number" value="${esc(ag.keyDepositAmount||'')}" min="0" step="0.01" data-onchange="setAgreement('keyDepositAmount',this.value)"></div>
        <div class="field"><label>Cost to replace key ($)</label><input type="number" value="${esc(ag.keyReplacementCost||'')}" min="0" step="0.01" data-onchange="setAgreement('keyReplacementCost',this.value)"></div>
      </div>
      <div class="field"><label>Keys, fobs and cards: what and how many</label><input type="text" value="${esc(ag.keyDescription||'')}" placeholder="e.g. 2 unit keys, 1 fob" data-onchange="setAgreement('keyDescription',this.value)"></div>
    </div>

    <h3 style="margin-top:20px">Section 10 — Smoking</h3>
    ${sel('smokingAllowed',[['false','Smoking and vaping are not permitted anywhere on the property'],['true','Smoking is permitted — describe where below']])}
    <div id="ag-smoking-detail" style="display:${isYes(ag.smokingAllowed)?'':'none'}">
      <div class="field" style="margin-top:8px"><label>Where smoking/vaping is permitted</label><input type="text" value="${esc(ag.smokingDetails||'')}" placeholder="e.g. Outdoor designated area only" data-onchange="setAgreement('smokingDetails',this.value)"></div>
    </div>

    <h3 style="margin-top:20px">Section 11 — Tenant's Insurance</h3>
    ${chk('insuranceRequired','Tenant is required to obtain and maintain liability insurance throughout the tenancy')}
    <p class="hint">Landlord insurance does not cover the tenant's possessions. Even if not required, insurance is strongly recommended for tenants.</p>

    <h3 style="margin-top:20px">Section 12 — Changes to the Rental Unit</h3>
    <p style="font-size:14px;color:var(--muted);line-height:1.5;margin:6px 0">The tenant may install decorative items, such as pictures or window coverings, subject to any reasonable restrictions in the additional terms. The tenant cannot make other changes to the rental unit without the landlord's permission.</p>
    <div class="field"><label>Additional terms about changes (optional)</label><input type="text" value="${esc(ag.changesNotes||'')}" placeholder="e.g. Tenant may paint with landlord approval and must repaint on vacating" data-onchange="setAgreement('changesNotes',this.value)"></div>

    <h3 style="margin-top:20px">Section 13 — Maintenance and Repairs</h3>
    <p style="font-size:14px;color:var(--muted);line-height:1.5;margin:6px 0">The landlord must keep the rental unit and property in good repair and comply with all health, safety and maintenance standards. The tenant must repair or pay for any undue damage caused by the wilful or negligent conduct of the tenant, a guest or another person who lives in the unit. The tenant is responsible for ordinary cleanliness, except for any cleaning the landlord agreed to do.</p>

    <h3 style="margin-top:20px">Section 14 — Assignment and Subletting</h3>
    <p style="font-size:14px;color:var(--muted);line-height:1.5;margin:6px 0">The tenant may assign or sublet the rental unit to another person only with the consent of the landlord. The landlord cannot arbitrarily or unreasonably withhold consent to a sublet or potential assignee.</p>

    <h3 style="margin-top:20px">Section 15 — Additional Terms</h3>
    <p class="hint">Both parties agree to the additional terms below. Additional terms cannot take away any rights or responsibilities under the <i>Residential Tenancies Act, 2006</i>. Any such terms are void. Terms that ban pets or guests, or ask for a damage deposit, are void. They print on an attachment to the form.</p>
    <div class="field"><textarea rows="5" placeholder="One term per line, e.g. The landlord will repaint the second bedroom before the move-in date." data-onchange="setAgreement('additionalTerms',this.value)">${esc(ag.additionalTerms||'')}</textarea></div>

    <h3 style="margin-top:20px">Section 16 — Changes to this Agreement</h3>
    <p style="font-size:14px;color:var(--muted);line-height:1.5;margin:6px 0">After this agreement is signed, it can be changed only if the landlord and tenant agree to the changes in writing.</p>

    <h3 style="margin-top:20px">Section 17 — Signatures</h3>
    <p class="hint">Both parties must sign. The landlord must provide the tenant with a copy of the signed lease within 21 days. Each party must retain a copy.</p>
    <p style="margin:6px 0">${signingParties(o,s,people).map(p=>esc(p.name||'(no name yet)')+' <span class="hint">('+esc(p.role.toLowerCase().replace('additional ',''))+')</span>').join('<br>')}</p>

    <div class="note" style="margin-top:24px">LEASE fills in the official Ontario form (2229E, December 2020) with the details above. Read the PDF before anyone signs. Additional terms, and anything too long for its box, download as a second PDF: keep the two together. Information, not legal advice. Blank form: <a href="https://forms.mgcs.gov.on.ca/en/dataset/047-2229" target="_blank" rel="noopener noreferrer">forms.mgcs.gov.on.ca/en/dataset/047-2229</a></div>
    <div class="actions noprint" style="margin-top:16px;align-items:center;flex-wrap:wrap;gap:8px">
      <button class="primary" data-onclick="downloadLeasePdf()">${ag.generatedAt?'Generate the lease again':'Generate lease'} (Form 2229E)</button>
      ${ag.generatedAt?`<span style="font-size:12px;color:var(--muted)">Last generated ${esc(fmtDT(ag.generatedAt))}</span>`:''}
    </div>
  </div>`);
  if(wasOpen.length) el.querySelectorAll('.lsec').forEach((x,i)=>{ x.open=!!wasOpen[i]; });
  refreshAgreementLive(); mountSignaturePads();
}
// Section 1: put other screened applicants on this lease.
function coTenantsHtml(s){
  const t=esignTenancy(s), signed=!!(t&&t.signedLease), busy=!!esignSession(s), on=(s.agreement||{}).coTenants||[], list=leaseCandidates(data,s);
  const waiting=(data.screenings||[]).filter(x=>x.id!==s.id&&!x.leaseOnly&&!x.tenancyId&&s.unitId&&x.unitId===s.unitId&&x.applicant.name&&!isDecided(x));
  return `<div id="co-tenants" style="margin-top:14px"><div class="sec-no" style="margin-bottom:4px">Other screened applicants on this lease</div>
    ${list.length?list.map(x=>`<label class="check-row"><input type="checkbox" ${on.includes(x.id)?'checked':''} ${signed||busy?'disabled':''} data-onchange="toggleCoTenant('${esc(x.id)}',this.checked)" style="width:auto"> ${esc(x.applicant.name)} <span class="hint">${esc([x.applicant.email,x.rental.property].filter(Boolean).join(' · '))}</span></label>`).join('')
      :`<p class="hint" style="margin:0">To add a roommate or partner, screen them as their own applicant and choose "Offer the unit". They then appear here.</p>`}
    ${waiting.length?`<p class="hint" style="margin:4px 0 0">Not decided yet: ${waiting.map(x=>`<a href="#/applicants/${esc(x.id)}/step/4">${esc(x.applicant.name)}</a>`).join(', ')}</p>`:''}
    ${signed?'<p class="hint" style="margin:4px 0 0">This lease is signed, so the people on it cannot change here.</p>':''}</div>`;
}
let leaseBusy=false;
async function downloadLeasePdf(){
  const s=cur(); if(!s||leaseBusy) return;
  leaseBusy=true; toast('Filling in the official form...');
  try{
    const out=await generateLease(data.owner,s,leaseTenants(data,s)), at=nowISO();
    if(!s.agreement) s.agreement={};
    s.agreement.generatedAt=at; s.updatedAt=at;
    const hadTenancy=!!s.tenancyId; const t=ensureTenancyForScreening(data,s,uid);
    if(t&&!t.signedLease) syncLeaseTenants(data,s,t);
    save(); renderList(); render();
    const nm=leaseFileName(s);
    esignDownload(out.form,nm+'.pdf'); if(out.attachment) esignDownload(out.attachment,nm+'-attachment.pdf');
    toast((out.attachment?'Lease and its attachment downloaded':'Lease downloaded')+(t&&!hadTenancy?'. Added to Rentals':''));
    sendPulse('lease_downloaded');
  }catch(e){ toast(e.message); }
  finally{ leaseBusy=false; }
}
