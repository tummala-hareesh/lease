/* ======================= AGREEMENT (Ontario Standard Lease) ======================= */
function setAgreement(field, val){
  const s=cur(); if(!s) return;
  if(!s.agreement) s.agreement={};
  const ag=s.agreement;
  // defaults
  const D={termType:'fixed',termEnd:'',rentDay:'1',rentMethod:'',rentPayableTo:'',firstRentDate:'',firstRentAmount:'',includesHeat:false,includesWater:false,includesElectricity:false,otherServices:'',parkingSpaces:'0',parkingCost:'',parkingDescription:'',storageDescription:'',unitOther:'',landlordNoticeAddress:'',coLandlord:'',additionalTenants:'',hasDiscount:false,discountAmount:'',discountDescription:'',depositHeld:false,depositAmount:'',depositDate:'',keyDeposit:false,keyDepositAmount:'',keyReplacementCost:'',smokingAllowed:false,smokingDetails:'',insuranceRequired:true,changesNotes:'',additionalTerms:'',generatedAt:null};
  Object.keys(D).forEach(k=>{ if(!(k in ag)) ag[k]=D[k]; });
  ag[field]=val; s.updatedAt=nowISO(); save(); refreshAgreementLive();
}
function refreshAgreementLive(){
  const s=cur(); if(!s) return; const ag=s.agreement||{};
  const show=(id,v)=>{ const el=document.getElementById(id); if(el) el.style.display=v?'':'none'; };
  show('ag-term-end', ag.termType==='fixed');
  show('ag-discount-detail', ag.hasDiscount);
  show('ag-deposit-detail', ag.depositHeld);
  show('ag-keydeposit-detail', ag.keyDeposit);
  show('ag-smoking-detail', ag.smokingAllowed);
  show('ag-parking-cost', Number(ag.parkingSpaces||0)>0);
}
// The 17 sections of Form 2229E as one line each (what is filled in) with Edit; signing sits beside them.
function leaseSummaries(s){
  const ag=s.agreement||{}, o=data.owner, a=s.applicant, r=s.rental, yes=v=>v===true||v==='true';
  const inc=[['includesHeat','heat'],['includesWater','water'],['includesElectricity','electricity']].filter(([k])=>ag[k]).map(x=>x[1]);
  return {1:[o.name||'Landlord not set',a.name||'Tenant not set'].concat(ag.coLandlord?[ag.coLandlord]:[]).join(' · '),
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
  const D={termType:'fixed',termEnd:'',rentDay:'1',rentMethod:'',rentPayableTo:'',firstRentDate:'',firstRentAmount:'',includesHeat:false,includesWater:false,includesElectricity:false,otherServices:'',parkingSpaces:'0',parkingCost:'',parkingDescription:'',storageDescription:'',unitOther:'',landlordNoticeAddress:'',coLandlord:'',additionalTenants:'',hasDiscount:false,discountAmount:'',discountDescription:'',depositHeld:false,depositAmount:'',depositDate:'',keyDeposit:false,keyDepositAmount:'',keyReplacementCost:'',smokingAllowed:false,smokingDetails:'',insuranceRequired:true,changesNotes:'',additionalTerms:'',generatedAt:null};
  Object.keys(D).forEach(k=>{ if(!(k in s.agreement)) s.agreement[k]=D[k]; });
  const ag=s.agreement; const o=data.owner; const a=s.applicant; const r=s.rental;
  const ownerMissing=!(o.name&&o.address);
  const chk=(k,lbl)=>`<label class="check-row"><input type="checkbox" ${ag[k]?'checked':''} data-onchange="setAgreement('${k}',this.checked)" style="width:auto"> ${lbl}</label>`;
  const sel=(k,opts)=>`<select data-onchange="setAgreement('${k}',this.value)">${opts.map(([v,t])=>`<option value="${v}" ${String(ag[k])===String(v)?'selected':''}>${t}</option>`).join('')}</select>`;
  const lastGen=ag.generatedAt?`<span style="font-size:12px;color:var(--muted);margin-left:12px">Last generated ${esc(fmtDT(ag.generatedAt))}</span>`:'';
  el.innerHTML=leaseLayout(s,`
  <div class="actions noprint" style="align-items:center;flex-wrap:wrap;gap:8px">
    ${s.leaseOnly&&s.unitId?`<a class="button-link" href="#/rentals/${esc(s.unitId)}">← Back to rental</a>`:`<button data-onclick="ui.view='edit';goStep(4);render()">← Back to result</button>`}
    <button class="primary" data-onclick="downloadLeasePdf()" title="Generate PDF from current form data">${ag.generatedAt?'Re-generate PDF':'Generate PDF'} (Form 2229E)</button>
    ${ag.generatedAt?`<button data-onclick="window.print()">Print</button>`:''}
    ${lastGen}
  </div>
  <div class="panel">
    <div class="sec-no">Ontario Standard Lease · Form 2229E (December 2020) · O. Reg. 9/18</div>
    <h2 style="font-size:22px;margin:2px 0 6px">Residential Tenancy Agreement</h2>
    <p class="hint">${esc(r.property||'No property entered')} · ${a.name||'Unnamed applicant'}</p>
    <p class="hint" style="margin-top:2px">Official blank form: <a href="https://forms.mgcs.gov.on.ca/en/dataset/047-2229" target="_blank" rel="noopener noreferrer">forms.mgcs.gov.on.ca/en/dataset/047-2229</a></p>
    ${ownerMissing?`<div class="note" style="margin-top:10px">Owner profile is incomplete — landlord fields will be blank. <button class="small" data-onclick="go('settings',{ownerTab:'edit'})">Fill in owner details</button></div>`:''}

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
        <div class="field" style="margin-top:8px"><label>Additional tenants (names, one per line)</label><textarea rows="2" placeholder="Optional" data-onchange="setAgreement('additionalTenants',this.value)">${esc(ag.additionalTenants||'')}</textarea></div>
      </div>
    </div>

    <h3 style="margin-top:20px">Section 2 — Rental Unit</h3>
    <p style="margin:4px 0 2px">${esc(r.property||'—')}</p>
    <p class="hint">Address entered in Step 1 of screening.</p>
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

    <h3 style="margin-top:20px">Section 6 — Services and Utilities</h3>
    <p class="hint">Check each item that is included in the rent amount above.</p>
    <div style="display:flex;flex-wrap:wrap;gap:8px 24px;margin:6px 0">
      ${[['includesHeat','Heat'],['includesWater','Water and hot water'],['includesElectricity','Electricity']].map(([k,lbl])=>chk(k,lbl)).join('')}
    </div>
    <div class="field" style="margin-top:8px"><label>Other services included (e.g. internet, air conditioning)</label><input type="text" value="${esc(ag.otherServices||'')}" placeholder="None, or describe" data-onchange="setAgreement('otherServices',this.value)"></div>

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
    </div>

    <h3 style="margin-top:20px">Section 10 — Smoking</h3>
    ${sel('smokingAllowed',[['false','Smoking and vaping are not permitted anywhere on the property'],['true','Smoking is permitted — describe where below']])}
    <div id="ag-smoking-detail" style="display:${ag.smokingAllowed?'':'none'}">
      <div class="field" style="margin-top:8px"><label>Where smoking/vaping is permitted</label><input type="text" value="${esc(ag.smokingDetails||'')}" placeholder="e.g. Outdoor designated area only" data-onchange="setAgreement('smokingDetails',this.value)"></div>
    </div>

    <h3 style="margin-top:20px">Section 11 — Tenant's Insurance</h3>
    ${chk('insuranceRequired','Tenant is required to obtain and maintain liability insurance throughout the tenancy')}
    <p class="hint">Landlord insurance does not cover the tenant's possessions. Even if not required, insurance is strongly recommended for tenants.</p>

    <h3 style="margin-top:20px">Section 12 — Changes to the Rental Unit</h3>
    <p style="font-size:14px;color:var(--muted);line-height:1.5;margin:6px 0">Under the <i>Residential Tenancies Act</i>, a tenant may install decorative items such as pictures without the landlord's permission, but may not make other alterations, additions or repairs without consent. The tenant must restore the unit to the original condition on vacating, except for reasonable wear and tear.</p>
    <div class="field"><label>Additional terms about changes (optional)</label><input type="text" value="${esc(ag.changesNotes||'')}" placeholder="e.g. Tenant may paint with landlord approval and must repaint on vacating" data-onchange="setAgreement('changesNotes',this.value)"></div>

    <h3 style="margin-top:20px">Section 13 — Maintenance and Repairs</h3>
    <p style="font-size:14px;color:var(--muted);line-height:1.5;margin:6px 0">The landlord is responsible for maintaining the unit in a good state of repair, complying with health, safety, housing, and maintenance standards. The tenant must keep the unit clean and repair damage caused by the tenant or their guests. The tenant must notify the landlord of any repairs needed promptly.</p>

    <h3 style="margin-top:20px">Section 14 — Assignment and Subletting</h3>
    <p style="font-size:14px;color:var(--muted);line-height:1.5;margin:6px 0">The tenant may assign or sublet the rental unit only with the landlord's consent. The landlord may not arbitrarily or unreasonably withhold consent to a sublet. If the landlord does not respond within 7 days of a written sublet request, the landlord is deemed to have given consent.</p>

    <h3 style="margin-top:20px">Section 15 — Additional Terms</h3>
    <p class="hint">Both parties agree to the additional terms below. Additional terms cannot take away any rights or responsibilities under the <i>Residential Tenancies Act, 2006</i>. Any such terms are void. Both parties must sign or initial any handwritten additions.</p>
    <div class="field"><textarea rows="5" placeholder="e.g. No pets. Tenant responsible for snow removal on front walk. Tenant may not sublet." data-onchange="setAgreement('additionalTerms',this.value)">${esc(ag.additionalTerms||'')}</textarea></div>

    <h3 style="margin-top:20px">Section 16 — Changes to this Agreement</h3>
    <p style="font-size:14px;color:var(--muted);line-height:1.5;margin:6px 0">Changes to this agreement can only be made if both parties agree. Any agreed changes must be made in writing and signed by both parties. A change to this agreement that takes away a right or responsibility under the <i>Residential Tenancies Act, 2006</i> is void.</p>

    <h3 style="margin-top:20px">Section 17 — Signatures</h3>
    <p class="hint">Both parties must sign. The landlord must provide the tenant with a copy of the signed lease within 21 days. Each party must retain a copy.</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:10px">
      <div>
        <div class="sec-no">Landlord</div>
        <div style="border-bottom:1px solid var(--ink);height:48px;margin:10px 0 4px"></div>
        <div style="font-size:14px">${esc(o.name||'____________________')}</div>
        <div style="font-size:12px;color:var(--muted)">Date: ____________________</div>
        ${ag.coLandlord?`<div style="margin-top:10px"><div class="sec-no">Co-landlord</div><div style="border-bottom:1px solid var(--ink);height:48px;margin:10px 0 4px"></div><div style="font-size:14px">${esc(ag.coLandlord)}</div><div style="font-size:12px;color:var(--muted)">Date: ____________________</div></div>`:''}
      </div>
      <div>
        <div class="sec-no">Tenant</div>
        <div style="border-bottom:1px solid var(--ink);height:48px;margin:10px 0 4px"></div>
        <div style="font-size:14px">${esc(a.name||'____________________')}</div>
        <div style="font-size:12px;color:var(--muted)">Date: ____________________</div>
        ${ag.additionalTenants?(ag.additionalTenants.split('\n').filter(n=>n.trim()).map(n=>`<div style="margin-top:10px"><div class="sec-no">Additional tenant</div><div style="border-bottom:1px solid var(--ink);height:48px;margin:10px 0 4px"></div><div style="font-size:14px">${esc(n.trim())}</div><div style="font-size:12px;color:var(--muted)">Date: ____________________</div></div>`).join('')):''}
      </div>
    </div>

    <div class="note" style="margin-top:24px">This tool generates a draft based on Form 2229E (Ontario Standard Lease, December 2020, O. Reg. 9/18 under the <i>Residential Tenancies Act, 2006</i>). It does not constitute legal advice. Both parties must sign and each must receive a copy. Official blank form: <a href="https://forms.mgcs.gov.on.ca/en/dataset/047-2229" target="_blank" rel="noopener noreferrer">forms.mgcs.gov.on.ca/en/dataset/047-2229</a></div>
    <div class="actions noprint" style="margin-top:16px;align-items:center;flex-wrap:wrap;gap:8px">
      <button class="primary" data-onclick="downloadLeasePdf()">${ag.generatedAt?'Re-generate PDF':'Generate PDF'} (Form 2229E)</button>
      ${ag.generatedAt?`<button data-onclick="window.print()">Print</button>`:''}
      ${ag.generatedAt?`<span style="font-size:12px;color:var(--muted)">Last generated ${esc(fmtDT(ag.generatedAt))}</span>`:''}
    </div>
  </div>`);
  refreshAgreementLive(); mountSignaturePads();
}

// signing (#31, optional): a complete js/esign.js session. Its signatures go on the section 17 lines and an
// "Electronic signing record" page is added at the end.
function buildLeasePdf(signing){
  const s=cur(); if(!s) return null;
  const ag=s.agreement||{}; const o=data.owner; const a=s.applicant; const r=s.rental;
  const J=window.jspdf&&window.jspdf.jsPDF; if(!J) return null;
  const doc=new J({unit:'pt',format:'letter'});

  // Page geometry
  const W=612, H=792, ML=40, MR=40, MT=20, MB=30, CW=W-ML-MR;
  // Spacing constants
  const FBP=4;    // inner horizontal padding inside a form box
  const FBT=8;    // top padding — label baseline
  const FBV=20;   // value baseline offset from box top (first line)
  const FBLH=11;  // value line-height
  const FBB=6;    // bottom padding inside box (clearance below last line)
  const FBG=8;    // gap below a form-box row
  const CBH=16;   // checkbox row height (single line)
  const SHH=18;   // section header bar height
  const SHG=10;   // gap below section header before content
  const NLH=10;   // note line-height
  const NG=4;     // extra gap after a note block
  let y=MT;

  // Palette
  const NAVY=[0,51,102], BLUE=[0,84,166], LTBLUE=[220,234,248],
        GRAY=[110,110,110], FGRAY=[248,248,248], BLACK=[25,25,25],
        WHITE=[255,255,255], BORDER=[185,185,185], DBORDER=[140,140,140];

  // Page-break guard — always call BEFORE drawing a block of height h
  const need=h=>{ if(y+h>H-MB-8){ doc.addPage(); y=MT; } };

  function sf(f,st,sz,col){
    doc.setFont(f||'helvetica',st||'normal'); doc.setFontSize(sz||10);
    doc.setTextColor.apply(doc,col||BLACK);
  }

  // Compute how tall a form-box needs to be given its label+value content.
  // Returns height (never less than minH).
  function fbHeight(lbl,val,bw,minH){
    minH=minH||26;
    // label is always 1 line (6.5pt, fits in FBT)
    const vLines=doc.splitTextToSize(pdfClean(val||''),bw-FBP*2).length;
    return Math.max(minH, FBV + (vLines-1)*FBLH + FBB);
  }

  // Draw a labelled form-field box. Height auto-computed unless bh is given.
  // Always advances y to by+bh+FBG after drawing (caller sets y=by first via need).
  function fb(lbl,val,bx,by,bw,bh){
    if(!bh) bh=fbHeight(lbl,val,bw);
    doc.setFillColor.apply(doc,FGRAY); doc.setDrawColor.apply(doc,BORDER);
    doc.setLineWidth(0.4); doc.rect(bx,by,bw,bh,'FD');
    sf('helvetica','normal',6.5,GRAY);
    doc.text(pdfClean(lbl),bx+FBP,by+FBT);
    sf('helvetica','normal',9.5,BLACK);
    doc.splitTextToSize(pdfClean(val||''),bw-FBP*2).forEach((l,i)=>doc.text(l,bx+FBP,by+FBV+i*FBLH));
    y=by+bh+FBG;
  }

  // Row of N equally-spaced boxes. All boxes in the row share the same height
  // (the tallest computed height among them) so they align perfectly.
  function fbRow(cols,_by,minH){
    const gap=5; const n=cols.length; const bw=(CW-(n-1)*gap)/n;
    const rowH=cols.reduce((m,[lbl,val])=>Math.max(m,fbHeight(lbl,val,bw,minH||26)),26);
    need(rowH+FBG);
    const ry=y; // use y AFTER need() in case a page break reset it
    cols.forEach(([lbl,val],i)=>{
      const bx=ML+i*(bw+gap);
      doc.setFillColor.apply(doc,FGRAY); doc.setDrawColor.apply(doc,BORDER);
      doc.setLineWidth(0.4); doc.rect(bx,ry,bw,rowH,'FD');
      sf('helvetica','normal',6.5,GRAY); doc.text(pdfClean(lbl),bx+FBP,ry+FBT);
      sf('helvetica','normal',9.5,BLACK);
      doc.splitTextToSize(pdfClean(val||''),bw-FBP*2).forEach((l,j)=>doc.text(l,bx+FBP,ry+FBV+j*FBLH));
    });
    y=ry+rowH+FBG;
  }

  // Checkbox row. Handles label text that wraps (cy is the first-line baseline).
  // Returns total height consumed so caller can accumulate y.
  function chk(cx,_cy,ticked,lbl){
    const lblLines=doc.splitTextToSize(pdfClean(lbl),CW-16);
    need(lblLines.length*CBH+2);
    const cy=y; // use y AFTER need() in case a page break reset it
    doc.setFillColor.apply(doc,WHITE); doc.setDrawColor.apply(doc,DBORDER);
    doc.setLineWidth(0.5); doc.rect(cx,cy-8,9,9,'FD');
    if(ticked){ doc.setDrawColor.apply(doc,NAVY); doc.setLineWidth(1.5);
      doc.line(cx+1.5,cy-3.5,cx+3.5,cy-1.5); doc.line(cx+3.5,cy-1.5,cx+8,cy-7.5); }
    sf('helvetica','normal',9,BLACK);
    lblLines.forEach((l,i)=>doc.text(l,cx+13,cy+i*CBH));
    return lblLines.length*CBH;
  }

  // Section header — navy bar, blue number badge, white title
  function sh(num,title){
    need(SHH+SHG+30); y+=8;
    doc.setFillColor.apply(doc,NAVY); doc.rect(ML,y,CW,SHH,'F');
    doc.setFillColor.apply(doc,BLUE); doc.rect(ML,y,22,SHH,'F');
    sf('helvetica','bold',9,WHITE); doc.text(String(num),ML+11,y+SHH-4,{align:'center'});
    sf('helvetica','bold',8.5,WHITE); doc.text(pdfClean(title),ML+28,y+SHH-4);
    y+=SHH+SHG;
  }

  // Statutory note — gray italic, wraps to available width, page-safe
  function note(str,indent){
    const x=ML+(indent||0); const w=CW-(indent||0);
    sf('helvetica','italic',7.5,GRAY);
    doc.splitTextToSize(pdfClean(str),w).forEach(l=>{ need(NLH+2); doc.text(l,x,y); y+=NLH; });
    y+=NG;
  }

  // ── COVER HEADER ──────────────────────────────────────────────
  doc.setFillColor.apply(doc,NAVY);  doc.rect(0,0,W,10,'F');
  doc.setFillColor.apply(doc,BLUE);  doc.rect(0,10,W,3,'F');
  y=22;

  // Title block
  const TH=82;
  doc.setFillColor.apply(doc,LTBLUE); doc.setDrawColor.apply(doc,NAVY);
  doc.setLineWidth(0.8); doc.rect(ML,y,CW,TH,'FD');
  // Ontario label
  sf('helvetica','bold',8.5,NAVY); doc.text('ONTARIO',ML+8,y+14);
  sf('helvetica','normal',7,GRAY);  doc.text('Government of Ontario',ML+8,y+23);
  doc.setDrawColor.apply(doc,BORDER); doc.setLineWidth(0.3); doc.line(ML+76,y+5,ML+76,y+TH-5);
  // Centre title
  const cx=ML+76+(CW-76)/2;
  sf('helvetica','bold',17,NAVY);  doc.text('Standard Form of Lease',cx,y+22,{align:'center'});
  sf('helvetica','normal',9,BLACK);doc.text('(Residential Tenancy Agreement)',cx,y+36,{align:'center'});
  sf('helvetica','normal',7.5,GRAY);
  doc.text('Residential Tenancies Act, 2006  |  Ontario Regulation 9/18',cx,y+50,{align:'center'});
  doc.text('Form 2229E  —  December 2020',cx,y+61,{align:'center'});
  // Right: meta
  sf('helvetica','normal',7,GRAY);
  doc.text(pdfClean('Prepared: '+fmtDate(nowISO())),W-MR-4,y+14,{align:'right'});
  doc.text(pdfClean('Ref: '+s.id.toUpperCase()),W-MR-4,y+24,{align:'right'});
  y+=TH+10;

  // Preamble box
  const preamble='This standard lease is required for most private residential tenancies in Ontario entered into on or after April 30, 2018. '+
    'If a landlord and tenant agree to additional rules or terms, they must not contradict or take away any right or responsibility under the '+
    'Residential Tenancies Act, 2006. Landlords must provide a copy of the signed lease within 21 days.';
  const pLines=doc.splitTextToSize(pdfClean(preamble),CW-14);
  const pH=pLines.length*9+18;
  doc.setFillColor(250,250,246); doc.setDrawColor.apply(doc,BORDER); doc.setLineWidth(0.4);
  doc.rect(ML,y,CW,pH,'FD');
  sf('helvetica','bold',8,NAVY); doc.text('About this Lease',ML+6,y+10);
  sf('helvetica','normal',7.5,GRAY); pLines.forEach((l,i)=>doc.text(l,ML+6,y+20+i*9));
  y+=pH+12;

  // ── SECTION 1: PARTIES ────────────────────────────────────────
  sh(1,'Parties to the Agreement');
  const hw=(CW-8)/2;
  const partyH=88;
  need(partyH);
  [[o,'LANDLORD',ML],[a,'TENANT',ML+hw+8]].forEach(([obj,lbl,px])=>{
    doc.setFillColor.apply(doc,FGRAY); doc.setDrawColor.apply(doc,BORDER);
    doc.setLineWidth(0.4); doc.rect(px,y,hw,partyH,'FD');
    doc.setFillColor.apply(doc,LTBLUE); doc.rect(px,y,hw,14,'F');
    sf('helvetica','bold',8,NAVY); doc.text(lbl,px+4,y+10);
    sf('helvetica','bold',10,BLACK); doc.text(pdfClean(obj.name||''),px+4,y+25);
    sf('helvetica','normal',8,GRAY);
    [obj.address,obj.phone,obj.email].filter(Boolean).forEach((line,i)=>{
      doc.splitTextToSize(pdfClean(line),hw-10).forEach((ln,j)=>doc.text(ln,px+4,y+37+i*13+j*10));
    });
  });
  y+=partyH+FBG;
  if(ag.coLandlord){ const _clH=fbHeight('Co-landlord / additional landlord name',ag.coLandlord,hw); need(_clH+FBG); fb('Co-landlord / additional landlord name',ag.coLandlord,ML,y,hw,_clH); }
  if(ag.additionalTenants){
    ag.additionalTenants.split('\n').filter(n=>n.trim()).forEach(n=>{
      const _atH=fbHeight('Additional tenant',n.trim(),hw); need(_atH+FBG); fb('Additional tenant',n.trim(),ML+hw+8,y,hw,_atH);
    });
  }

  // ── SECTION 2: RENTAL UNIT ────────────────────────────────────
  sh(2,'Rental Unit');
  {const _h=fbHeight('Address of rental unit (unit number, street, municipality, province, postal code)',r.property||'',CW,32); need(_h+FBG); fb('Address of rental unit (unit number, street, municipality, province, postal code)',r.property||'',ML,y,CW,_h);}
  const ps=Number(ag.parkingSpaces||0);
  fbRow([
    ['Parking spaces included',ps>0?ps+' space'+(ps>1?'s':''):'None'],
    ['Parking stall / description',ag.parkingDescription||'n/a'],
    ['Storage locker',ag.storageDescription||'None']
  ],y);
  if(ag.unitOther){ const _uoH=fbHeight('Other spaces or facilities included',ag.unitOther,CW); need(_uoH+FBG); fb('Other spaces or facilities included',ag.unitOther,ML,y,CW,_uoH); }

  // ── SECTION 3: CONTACT ────────────────────────────────────────
  sh(3,'Contact Information for Landlord');
  {const _naH=fbHeight('Address where landlord can receive notices (if different from rental unit)',ag.landlordNoticeAddress||o.address||'',CW,32); need(_naH+FBG); fb('Address where landlord can receive notices (if different from rental unit)',ag.landlordNoticeAddress||o.address||'',ML,y,CW,_naH);}
  fbRow([['Landlord phone',o.phone||''],['Landlord email',o.email||'']],y);

  // ── SECTION 4: TERM ───────────────────────────────────────────
  sh(4,'Term of Tenancy Agreement');
  {const _tsH=fbHeight('Tenancy start date',r.moveIn?fmtDate(r.moveIn):'',hw); need(_tsH+FBG); fb('Tenancy start date',r.moveIn?fmtDate(r.moveIn):'',ML,y,hw,_tsH);}
  note('After a fixed-term tenancy ends it automatically becomes month-to-month unless both parties agree to a new fixed term.');
  need(CBH*2+4);
  y+=chk(ML,y,ag.termType!=='monthly','Fixed term ending on:')+4;
  if(ag.termType!=='monthly'){
    const _endH=fbHeight('End date of fixed-term tenancy',ag.termEnd?fmtDate(ag.termEnd):'',160); need(_endH+FBG+4); y+=2;
    fb('End date of fixed-term tenancy',ag.termEnd?fmtDate(ag.termEnd):'',ML+18,y,160,_endH);
    y+=4;
  }
  need(CBH+4); y+=chk(ML,y,ag.termType==='monthly','Month-to-month — continues until notice given by either party')+6;

  // ── SECTION 5: RENT ───────────────────────────────────────────
  doc.addPage(); y=MT;
  sh(5,'Rent');
  fbRow([
    ['Base rent (per month)',money(r.rent)],
    ['Rent due on (day of month)',ag.rentDay?'Day '+ag.rentDay:'Day 1'],
    ['Payment method',ag.rentMethod||''],
    ['Rent payable to',ag.rentPayableTo||o.name||'']
  ],y);
  const frd=ag.firstRentDate||r.moveIn||''; const fra=ag.firstRentAmount||r.rent||'';
  fbRow([['Date of first rent payment',frd?fmtDate(frd):''],['Amount of first payment (if partial month differs)',money(fra)]],y);

  // ── SECTION 6: SERVICES ───────────────────────────────────────
  sh(6,'Services and Utilities');
  note('Check each item that is included in the rent. Anything not checked is the tenant\'s responsibility to arrange and pay separately.');
  need(CBH*3+12);
  [['Heat',ag.includesHeat],['Water and hot water',ag.includesWater],['Electricity',ag.includesElectricity]].forEach(([lbl,inc])=>{
    need(CBH+4); y+=chk(ML,y,inc,lbl+(inc?' — included in rent':' — not included, tenant responsible'))+2;
  });
  y+=4;
  if(ps>0&&ag.parkingCost&&Number(ag.parkingCost)>0){
    {const _pcH=fbHeight('Parking charge (separate from rent, $/month)',money(ag.parkingCost)+'/month',CW); need(_pcH+FBG); fb('Parking charge (separate from rent, $/month)',money(ag.parkingCost)+'/month',ML,y,CW,_pcH);}
  }
  if(ag.otherServices){ const _osH=fbHeight('Other services included in rent',ag.otherServices,CW); need(_osH+FBG); fb('Other services included in rent',ag.otherServices,ML,y,CW,_osH); }

  // ── SECTION 7: DISCOUNTS ──────────────────────────────────────
  sh(7,'Rent Discounts');
  note('A discount reduces what the tenant pays. Must be described here even if already reflected in the rent amount above.');
  need(CBH*2+8);
  y+=chk(ML,y,!ag.hasDiscount,'No rent discount applies')+4;
  y+=chk(ML,y,!!ag.hasDiscount,'A rent discount applies:')+4;
  if(ag.hasDiscount){
    fbRow([['Discount amount ($/month)',money(ag.discountAmount||'')],['Description of discount',ag.discountDescription||'']],y);
  }

  // ── SECTION 8: RENT DEPOSIT ───────────────────────────────────
  sh(8,'Rent Deposit');
  note('A landlord may collect a last month\'s rent deposit. It is held and applied to the last month\'s rent. Interest accrues annually at the Ontario rent increase guideline rate.');
  need(CBH*2+8);
  y+=chk(ML,y,!ag.depositHeld,'No rent deposit has been collected')+4;
  y+=chk(ML,y,!!ag.depositHeld,'A rent deposit has been collected')+4;
  if(ag.depositHeld){
    fbRow([['Deposit amount',money(ag.depositAmount||r.rent||'')],['Date deposit was paid',ag.depositDate?fmtDate(ag.depositDate):'']],y);
  }

  // ── SECTION 9: KEY DEPOSIT ────────────────────────────────────
  sh(9,'Key Deposit');
  note('A key deposit may only be charged if it does not exceed the cost of replacing the key, fob, or card. It must be returned when the tenancy ends.');
  need(CBH*2+8);
  y+=chk(ML,y,!ag.keyDeposit,'No key deposit has been collected')+4;
  y+=chk(ML,y,!!ag.keyDeposit,'A key deposit has been collected')+4;
  if(ag.keyDeposit){
    fbRow([['Key deposit amount',money(ag.keyDepositAmount||'')],['Replacement cost of key/fob',money(ag.keyReplacementCost||'')]],y);
  }

  // ── SECTION 10: SMOKING ───────────────────────────────────────
  sh(10,'Smoking');
  need(CBH*2+10);
  y+=chk(ML,y,!ag.smokingAllowed,'Smoking and vaping are not permitted anywhere on the property (including balconies, patios, and indoor common areas)')+4;
  y+=chk(ML,y,!!ag.smokingAllowed,'Smoking or vaping is permitted in the following areas:')+4;
  if(ag.smokingAllowed){ const _smH=fbHeight('Areas where smoking/vaping is permitted',ag.smokingDetails||'',CW-18); need(_smH+FBG); fb('Areas where smoking/vaping is permitted',ag.smokingDetails||'',ML+18,y,CW-18,_smH); }
  else { y+=4; }

  // ── SECTION 11: INSURANCE ─────────────────────────────────────
  sh(11,"Tenant's Insurance");
  need(CBH*2+10);
  y+=chk(ML,y,!!ag.insuranceRequired,'The tenant is required to obtain and maintain tenant liability insurance for the duration of the tenancy')+4;
  y+=chk(ML,y,!ag.insuranceRequired,'Tenant insurance is not required by this agreement')+4;
  note('Even when not required, tenants are strongly encouraged to purchase content and liability insurance. The landlord\'s insurance does not cover the tenant\'s possessions or personal liability.');

  // ── SECTION 12: CHANGES TO UNIT ──────────────────────────────
  doc.addPage(); y=MT;
  sh(12,'Changes to the Rental Unit');
  note('The tenant agrees not to alter, add to, or renovate the rental unit (including changing the locks) without the written consent of the landlord. If changes are made without consent, the landlord may require the tenant to restore the unit to its original condition. On vacating, the tenant must leave the unit as received at the start of the tenancy, except for reasonable wear and tear.');
  if(ag.changesNotes){ const _cnH=fbHeight('Additional agreed terms regarding changes to the unit',ag.changesNotes,CW); need(_cnH+FBG); fb('Additional agreed terms regarding changes to the unit',ag.changesNotes,ML,y,CW,_cnH); }

  // ── SECTION 13: MAINTENANCE ───────────────────────────────────
  sh(13,'Maintenance and Repairs');
  note('The landlord is responsible for maintaining the rental property in a good state of repair and fit for habitation, and for complying with health, safety, housing, and maintenance standards, even if the tenant was aware of a problem before entering the tenancy. The tenant is responsible for ordinary cleanliness and for repairing any damage caused by the wilful or negligent conduct of the tenant or their guests.');

  // ── SECTION 14: ASSIGNMENT AND SUBLETTING ────────────────────
  sh(14,'Assignment and Subletting');
  note('The tenant may assign or sublet the rental unit only with the written consent of the landlord. The landlord may not arbitrarily or unreasonably withhold consent to a sublet. If the landlord does not respond in writing within 7 days of a written sublet request, the landlord is deemed to have consented.');

  // ── SECTION 15: ADDITIONAL TERMS ─────────────────────────────
  sh(15,'Additional Terms (Schedule A)');
  note('The landlord and tenant may agree to additional terms below. These terms cannot take away any right or responsibility under the Residential Tenancies Act, 2006 — any such term is void. Both parties must sign or initial any handwritten additions.');
  const atText=ag.additionalTerms||'';
  const atLines=doc.splitTextToSize(pdfClean(atText||' '),CW-10);
  const atH=Math.min(H-MB-y-10,Math.max(55,atLines.length*11+20));
  need(atH+FBG);
  doc.setFillColor(255,255,255); doc.setDrawColor.apply(doc,BORDER); doc.setLineWidth(0.5);
  doc.rect(ML,y,CW,atH,'FD');
  sf('helvetica','normal',6.5,GRAY); doc.text('Additional terms — if none, leave blank',ML+3,y+8);
  if(atText){ sf('helvetica','normal',9,BLACK);
    atLines.slice(0,Math.floor((atH-14)/11)).forEach((l,i)=>doc.text(l,ML+3,y+19+i*11)); }
  y+=atH+FBG;

  // ── SECTION 16: CHANGES TO AGREEMENT ─────────────────────────
  sh(16,'Changes to this Agreement');
  note('Changes to this agreement can only be made if both parties agree. Any changes must be made in writing and signed by both the landlord and tenant. Any change that takes away a right or responsibility under the Residential Tenancies Act, 2006 is void.');

  // ── SECTION 17: SIGNATURES ────────────────────────────────────
  sh(17,'Signatures');
  note('The landlord must give the tenant a copy of the signed lease within 21 days of signing. Each party must keep a copy of this agreement.');
  y+=4;

  const sigParties=[[o.name,'Landlord'],[a.name,'Tenant']];
  if(ag.coLandlord) sigParties.splice(1,0,[ag.coLandlord,'Co-landlord']);
  if(ag.additionalTenants) ag.additionalTenants.split('\n').filter(n=>n.trim()).forEach(n=>sigParties.push([n.trim(),'Additional Tenant']));

  // sigH=96: role header 0-14, name 23-43, sig line at 54, date line at 76 (always inside box)
  const sigH=96;
  for(let i=0;i<sigParties.length;i+=2){
    const pair=sigParties.slice(i,i+2);
    need(sigH+10); y+=6;
    pair.forEach(([name,role],pi)=>{
      const sx=ML+pi*(hw+8), sw=hw, signed=signing&&signing.parties[i+pi];
      doc.setFillColor.apply(doc,FGRAY); doc.setDrawColor.apply(doc,BORDER);
      doc.setLineWidth(0.4); doc.rect(sx,y,sw,sigH,'FD');
      doc.setFillColor.apply(doc,LTBLUE); doc.rect(sx,y,sw,14,'F');
      sf('helvetica','bold',8,NAVY); doc.text(pdfClean(role.toUpperCase()),sx+5,y+10);
      sf('helvetica','normal',7,GRAY); doc.text('Print name:',sx+5,y+23);
      sf('helvetica','normal',9.5,BLACK);
      doc.splitTextToSize(pdfClean(name||''),sw-10).slice(0,2).forEach((l,j)=>doc.text(l,sx+5,y+33+j*11));
      doc.setDrawColor(90,90,90); doc.setLineWidth(0.5);
      doc.line(sx+5,y+54,sx+sw-5,y+54);
      sf('helvetica','normal',6.5,GRAY); doc.text('Signature',sx+5,y+62);
      doc.setDrawColor(90,90,90); doc.setLineWidth(0.5);
      doc.line(sx+5,y+76,sx+sw-5,y+76);
      sf('helvetica','normal',6.5,GRAY); doc.text('Date signed (YYYY-MM-DD)',sx+5,y+84);
      if(signed&&signed.signedAt){
        if(signed.method==='drawn'&&signed.image) doc.addImage(signed.image,'PNG',sx+5,y+37,80,16);
        else { sf('times','italic',13,BLACK); doc.text(pdfClean(signed.typed||signed.name),sx+7,y+51); }
        sf('helvetica','normal',9,BLACK); const sd=new Date(signed.signedAt), d2=n=>String(n).padStart(2,'0'); // the local date, as on paper
        doc.text(sd.getFullYear()+'-'+d2(sd.getMonth()+1)+'-'+d2(sd.getDate())+'  (signed electronically)',sx+5,y+73);
      }
    });
    y+=sigH+10;
  }

  // ── FOOTER NOTE ───────────────────────────────────────────────
  need(28); y+=6;
  doc.setFillColor(245,248,252); doc.setDrawColor.apply(doc,BORDER); doc.setLineWidth(0.3);
  doc.rect(ML,y,CW,24,'FD');
  sf('helvetica','italic',7,GRAY);
  doc.text(pdfClean('LEASE — Landlord Essentials: Applicants, Screening & Evictions  |  Screen. Lease. Done.'),ML+4,y+9);
  doc.text(pdfClean('Built by an Ontario small landlord, for Ontario small landlords — completely free, always.  |  forms.mgcs.gov.on.ca/en/dataset/047-2229'),ML+4,y+19);
  y+=30;

  // ── ELECTRONIC SIGNING RECORD (#31) ───────────────────────────
  if(signing){
    doc.addPage(); y=MT+14;
    sh('','Electronic signing record');
    signingRecordLines(signing).forEach(l=>{ const ls=doc.splitTextToSize(pdfClean(l),CW); need(ls.length*12+4);
      sf(/^[0-9a-f]{64}$/.test(l)?'courier':'helvetica','normal',9,BLACK); ls.forEach(x=>{ doc.text(x,ML,y); y+=12; }); y+=4; });
  }

  // ── PAGE HEADERS / FOOTERS ────────────────────────────────────
  const pages=doc.getNumberOfPages();
  for(let p=1;p<=pages;p++){
    doc.setPage(p);
    doc.setFillColor.apply(doc,NAVY); doc.rect(0,0,W,10,'F');
    doc.setFillColor.apply(doc,BLUE); doc.rect(0,10,W,3,'F');
    doc.setFillColor(240,240,240); doc.rect(0,H-MB,W,MB,'F');
    doc.setDrawColor(210,210,210); doc.setLineWidth(0.3); doc.line(0,H-MB,W,H-MB);
    sf('helvetica','normal',7,GRAY);
    doc.text(pdfClean('LEASE — Landlord Essentials: Applicants, Screening & Evictions  |  Form 2229E  |  '+s.id.toUpperCase()),ML,H-MB+11);
    doc.text('Page '+p+' of '+pages,W-MR,H-MB+11,{align:'right'});
  }
  return doc;
}
function downloadLeasePdf(){
  const s=cur(); if(!s) return;
  const doc=buildLeasePdf(); if(!doc){ toast('PDF library not loaded (offline?)'); return; }
  if(!s.agreement) s.agreement={};
  s.agreement.generatedAt=nowISO(); s.updatedAt=nowISO();
  const hadTenancy=!!s.tenancyId; const t=ensureTenancyForScreening(data,s,uid);
  save(); renderList(); render();
  if(t&&!hadTenancy) toast('Added to Rentals: '+(s.rental.property||'rental'));
  const nm=fileSlug(s.applicant.name,'tenant');
  doc.save('lease-'+nm+'-'+todayISO()+'.pdf'); toast('Lease PDF downloaded');
  sendPulse('lease_downloaded');
}
