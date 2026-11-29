/* ======================= UI: EDITOR ======================= */
function inp(path,label,type,val,extra){ return `<div class="field"><label>${label}</label><input type="${type||'text'}" value="${esc(val)}" ${extra||''} onchange="setv('${path}',this.value)"></div>`; }
function renderMain(){
  const el=document.getElementById('main');
  if(ui.view==='settings'){ el.innerHTML=settingsPageHtml(); return; }
  if(ui.view==='applicants'){ el.innerHTML=applicantsPageHtml(); return; }
  if(ui.view==='rentals'){ el.innerHTML=rentalsPageHtml(); return; }
  if(ui.view==='notices'){ renderNotices(el); return; }
  if(ui.view==='home'||!cur()){
    const ownerSet=!!(data.owner.name||data.owner.address);
    el.innerHTML = `
    <div class="panel" style="border-left:4px solid var(--gold);margin-bottom:16px">
      <div style="font-family:'Source Serif 4',Georgia,serif;font-size:20px;font-weight:700;margin-bottom:8px">LEASE — Landlord Essentials</div>
      <div style="font-size:14px;color:var(--muted);margin-bottom:14px">Built by an Ontario small landlord, for Ontario small landlords. No account. No fees. Your data never leaves this browser.</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:14px">
        <div style="background:var(--raised);border:1px solid var(--line);border-radius:3px;padding:11px">
          <div style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:3px">Screen</div>
          <div style="font-weight:600;font-size:13px;margin-bottom:3px">Screen applicants</div>
          <div style="font-size:12px;color:var(--muted)">Upload documents, auto-fill checks, get a PDF decision report.</div>
        </div>
        <div style="background:var(--raised);border:1px solid var(--line);border-radius:3px;padding:11px">
          <div style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:3px">Lease</div>
          <div style="font-weight:600;font-size:13px;margin-bottom:3px">Generate the lease</div>
          <div style="font-size:12px;color:var(--muted)">Ontario Standard Lease Form 2229E, pre-filled. Download as PDF.</div>
        </div>
        <div style="background:var(--raised);border:1px solid var(--line);border-radius:3px;padding:11px">
          <div style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:3px">Notices</div>
          <div style="font-weight:600;font-size:13px;margin-bottom:3px">File LTB notices</div>
          <div style="font-size:12px;color:var(--muted)">N4, N5, N7, N8, N12, N13 — wizard with official Tribunals Ontario links.</div>
        </div>
      </div>
    </div>
    ${!ownerSet?`<div class="panel" style="border-left:4px solid var(--amber);margin-bottom:16px">
      <div class="sec-no" style="margin-bottom:4px">Step 1 — Before you begin</div>
      <div style="font-family:'Source Serif 4',Georgia,serif;font-size:16px;font-weight:600;margin-bottom:6px">Add your Owner Profile</div>
      <p style="font-size:13px;color:var(--muted);margin:0 0 10px">Your Owner Profile stores your legal name, property address, phone and email. It pre-fills your lease and notices. <strong style="color:var(--ink)">Create one profile per rental unit</strong> — if you own multiple properties, each unit gets its own profile.</p>
      <button class="primary" onclick="go('settings',{ownerTab:'edit'})">Add Owner Profile →</button>
    </div>`:''}
    <div class="panel">${privacyBannerHtml()}<h3>Start a new screening</h3>
      <p class="hint">Add the applicant, upload their documents, lock your criteria, record each check, and download a PDF report.</p>
      <div class="actions"><button class="primary" onclick="newScreening()">+ New screening</button><button onclick="sampleScreening()">Try a sample</button></div></div>`;
    return;
  }
  if(ui.view==='report'){ renderReport(el); return; }
  if(ui.view==='agreement'){ renderAgreement(el); return; }
  if(ui.view==='notices'){ renderNotices(el); return; }
  renderEditor(el);
}
function renderEditor(el){
  const s=cur(); const locked=!!s.criteria.lockedAt;
  if(!ui.step) ui.step=smartStep(s); if(!ui.dim) ui.dim='identity'; if(!DOC_ST.docTab) DOC_ST.docTab='all';
  el.innerHTML = `
  <div class="stepper noprint"><div id="stepper">${stepperHtml(s)}</div></div>

  <div class="stp ${stp(1)}" data-step="1"><div class="panel">
    <div class="sec-no">1 · Setup</div><h3>Applicant, property &amp; criteria</h3>

    ${/* ── A: Applicant ─────────────────────────────── */``}
    <div style="border-left:3px solid var(--gold);padding-left:12px;margin:14px 0 10px">
      <div style="font-family:'IBM Plex Mono',monospace;font-size:11px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">A · Applicant</div>
      <div class="row">${inp('applicant.name','Full name','text',s.applicant.name)}${inp('applicant.email','Email','email',s.applicant.email)}${inp('applicant.phone','Phone','tel',s.applicant.phone)}</div>
      <p class="hint" style="margin:4px 0 0">Do not record age, family status, disability, source of income, or other protected grounds.</p>
    </div>

    ${/* ── B: Rental Property & Owner ────────────────── */``}
    <div style="border-left:3px solid var(--ink);padding-left:12px;margin:14px 0 10px">
      <div style="font-family:'IBM Plex Mono',monospace;font-size:11px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">B · Rental property &amp; owner</div>
      ${(()=>{
        const profs=data.ownerProfiles; const activeId=data.owner._id||null;
        const pickerHtml=profs.length?`<div style="margin-bottom:10px">
          <div style="font-size:12px;font-weight:600;color:var(--muted);margin-bottom:6px">SELECT OWNER PROFILE</div>
          <div style="display:flex;flex-direction:column;gap:5px">${profs.map(p=>{
            const isActive=activeId&&activeId===p.id;
            return `<div style="display:flex;align-items:center;gap:8px;padding:7px 10px;border:1px solid ${isActive?'var(--ink)':'var(--line)'};border-left:3px solid ${isActive?'var(--ink)':'var(--line)'};border-radius:3px;background:${isActive?'#fff':'var(--raised)'}">
              <div style="flex:1;min-width:0"><div style="font-weight:600;font-size:13px">${esc(p.name||'(unnamed)')}${isActive?` <span style="font-family:'IBM Plex Mono',monospace;font-size:10px;color:var(--green);font-weight:700">✓ Active</span>`:''}</div><div style="font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.address||'—')}</div></div>
              ${isActive?'':`<button class="small primary" onclick="useOwnerForScreening('${p.id}')">Use</button>`}
            </div>`;
          }).join('')}</div>
        </div>`:`<p class="hint" style="margin:0 0 8px">No saved owner profiles. <button class="small" onclick="ui.view='settings';ui.ownerTab='saved';render()">Add a profile →</button></p>`;
        return pickerHtml;
      })()}
      <div class="row">${inp('rental.property','Rental property / unit address','text',s.rental.property)}${inp('rental.rent','Asking monthly rent ($)','number',s.rental.rent,'min="0" step="0.01"')}${inp('rental.moveIn','Intended move-in','date',s.rental.moveIn)}</div>
    </div>

    ${/* ── C: Screening Criteria ─────────────────────── */``}
    <div style="border-left:3px solid ${locked?'var(--green)':'var(--red)'};padding-left:12px;margin:14px 0 0">
      <div style="font-family:'IBM Plex Mono',monospace;font-size:11px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">C · Screening criteria</div>
      <p class="hint" style="margin:0 0 8px">Lock criteria before any check — every applicant is measured against the same standard. Once locked they cannot be changed.</p>
      ${locked?`<span class="stamp">LOCKED ${esc(fmtDT(s.criteria.lockedAt))}</span>
        <p style="margin:8px 0 0;font-size:14px">Min credit score: <b>${esc(s.criteria.minCredit)}</b> &nbsp;·&nbsp; References required: <b>${s.criteria.refRequired?'Yes':'No'}</b></p>`:
      `<div class="row">${inp('criteria.minCredit','Minimum credit score','number',s.criteria.minCredit,'id="criteria-min-credit" min="300" max="900"')}
        <div class="field"><label>References required</label><select onchange="setv('criteria.refRequired',this.value==='yes')"><option value="yes" ${s.criteria.refRequired?'selected':''}>Yes</option><option value="no" ${!s.criteria.refRequired?'selected':''}>No</option></select></div></div>
       <button class="primary" onclick="lockCriteria()">Lock criteria &amp; start screening</button>`}
    </div>
  </div></div>

  ${stepWrap(2,docsPanelHtml(s))}
  <div class="stp ${stp(3)}" data-step="3"><div class="panel"><div class="sec-no">3 · Checks</div><h3>Checks, one at a time</h3>
    <p class="hint">${locked?'Record each check. Tick the consent first where one is needed.':'Lock the criteria in Setup to unlock the checks.'}</p>
    ${locked?'':`<div class="note">Criteria are not locked yet. <button class="small" onclick="goStep(1)">Go to Setup</button></div>`}
    ${dimNavHtml(s)}
    <fieldset ${locked?'':'disabled'}>${dimCardsHtml(s)}</fieldset>${dimNextHtml(s)}</div></div>

  <div class="stp ${stp(4)}" data-step="4"><div class="panel"><div class="sec-no">4 · Result</div><h3>Outcome</h3><div id="outcome"></div></div></div>
  ${stepFootHtml()}
  <div class="actions noprint" style="justify-content:flex-end;opacity:.85"><button class="small" onclick="duplicateScreening()">Duplicate details into new screening</button>
    <button class="small danger" onclick="removeScreening('${s.id}')">${ui.confirmDelete===s.id?'Click again to delete':'Delete'}</button></div>`;
  refreshLive();
}
function refsBodyHtml(s){
  const D=s.docs||[];
  const leases=D.filter(d=>d.type==='lease');
  const consentOk=!!(s.consents&&s.consents.reference&&s.consents.reference.given);

  // stat pill (same pattern as income)
  const stat=(label,val)=>val?`<div style="background:#F8F5EF;border:1px solid var(--line);border-radius:4px;padding:6px 10px;min-width:110px">
    <div class="hint" style="margin:0 0 2px;font-size:11px">${esc(label)}</div>
    <b style="font-size:13px">${esc(String(val))}</b>
  </div>`:'';

  // ── Part 1: docs ──
  let docsHtml='';
  if(leases.length){
    docsHtml=leases.map(ls=>{
      const f=ls.f;
      return `<div class="doccheck" style="border-style:solid;margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px">
          <b style="font-size:13px">Previous lease</b>
          <span class="badge">${esc(ls.fileName)}</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${stat('Landlord / company',f.landlord||null)}
          ${stat('Tenancy address',f.address||null)}
          ${stat('Rent',f.rent!=null?fmtMoney(f.rent)+'/mo':null)}
          ${stat('Start',f.start||null)}
          ${stat('End',f.end||null)}
          ${stat('Tenant name on lease',f.tenant||null)}
        </div>
      </div>`;
    }).join('');
  } else {
    docsHtml=`<div class="hint" style="margin:0 0 8px">No previous lease uploaded yet. Upload one in Documents (step 2) — landlord name, address, and tenancy dates will appear here automatically.</div>`;
  }

  // ── Part 2: contact outreach (consent-gated) ──
  const part2Open=!!(s.refs&&s.refs.part2Open);
  const part2Btn=`<button class="small" style="margin-top:10px" onclick="toggleRefsPart2()">${part2Open?'Hide contact outreach ▴':'Contact previous landlord (optional) ▾'}</button>`;
  let part2Html='';
  if(part2Open){
    part2Html=`<div style="margin-top:10px;border-top:1px solid var(--line);padding-top:10px">
      <p class="hint" style="margin:0 0 8px"><b>Part 2 — Direct landlord contact</b><br>Only if you need it. Requires applicant consent below. Contact each applicant the same way.</p>
      ${consentOk?'':`<div class="note" style="margin-bottom:8px">Tick the consent at the top of this section first.</div>`}
      ${mailPanelHtml(s,'landlord')}
    </div>`;
  }

  // ── owner result row ──
  const ck=s.checks.references||{};
  const resultRow=`<div style="border-top:1px solid var(--line);padding-top:10px;margin-top:8px">
    <p class="hint" style="margin:0 0 6px"><b>Your call</b> — record the outcome after reviewing the lease and any landlord contact:</p>
    <div class="row"><div class="field"><label>Reference outcome</label>
      <select onchange="setvR('checks.references.status',this.value)">
        ${['unchecked','clear','concern','na'].map(v=>`<option value="${v}" ${(ck.status||'unchecked')===v?'selected':''}>${STATUS_LABEL[v]}</option>`).join('')}
      </select>
    </div></div>
  </div>`;

  return `<div style="margin-bottom:4px"><b style="font-size:13px">Part 1 — From uploaded documents</b></div>`
    +docsHtml+part2Btn+part2Html+resultRow;
}
function toggleRefsPart2(){ const s=cur(); if(!s) return; s.refs=s.refs||{}; s.refs.part2Open=!s.refs.part2Open; s.updatedAt=nowISO(); save(); render(); }

function employmentBodyHtml(s){
  const D=s.docs||[];
  const lt=D.find(d=>d.type==='letter');
  const ps=D.filter(d=>d.type==='paystub');
  const consentOk=!!(s.consents&&s.consents.employment&&s.consents.employment.given);

  const stat=(label,val,sub)=>val?`<div style="background:#F8F5EF;border:1px solid var(--line);border-radius:4px;padding:6px 10px;min-width:110px">
    <div class="hint" style="margin:0 0 2px;font-size:11px">${esc(label)}</div>
    <b style="font-size:13px">${esc(String(val))}</b>${sub?`<span class="hint" style="margin:0 0 0 5px;font-size:11px">${esc(sub)}</span>`:''}
  </div>`:'';

  // ── Part 1: docs summary ──
  let docsHtml='';
  if(lt||ps.length){
    const ltCard=lt?`<div class="doccheck" style="border-style:solid;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px">
        <b style="font-size:13px">${esc(lt.f.employer||'Employer not read')} — Employment letter</b>
        <span class="badge">${esc(lt.fileName)}${lt.f.letterDate?' · '+lt.f.letterDate:''}</span>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${stat('Employee',lt.f.employee||null)}
        ${stat('Title / role',lt.f.title||null)}
        ${stat('Type',lt.f.type?lt.f.type.charAt(0).toUpperCase()+lt.f.type.slice(1):null)}
        ${stat('Start date',lt.f.start||null)}
        ${stat('Stated salary',lt.f.payText||null)}
        ${lt.f.phone?`<div class="hint" style="margin:4px 0 0;flex-basis:100%">Phone on letter: ${esc(lt.f.phone)} — look up the employer's published number yourself; do not rely on this.</div>`:''}
      </div>
    </div>`:'';

    const psCards=ps.map(p=>{
      const f=p.f; const plaus=payrollPlausibility(f);
      const flags=[['cpp',plaus.cpp],['ei',plaus.ei],['tax',plaus.tax]].filter(([,x])=>x&&x.st==='off');
      return `<div class="doccheck" style="border-style:solid;margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px">
          <b style="font-size:13px">${esc(f.employer||'Employer not read')} — Paystub</b>
          <span class="badge">${esc(p.fileName)}${f.payDate?' · '+f.payDate:''}</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${stat('Employee',f.employee||null)}
          ${stat('Frequency',f.freq?FREQ_LABEL[f.freq]:null)}
          ${stat('Gross',f.gross!=null?fmtMoney(f.gross):null,'per period')}
          ${stat('Net pay',f.net!=null?fmtMoney(f.net):null)}
          ${stat('Monthly gross',f.monthly!=null?fmtMoney(f.monthly):null,'est.')}
        </div>
        ${flags.length?`<div class="hint" style="margin:4px 0 0;color:var(--amber)">⚠ Payroll: ${flags.map(([k])=>k.toUpperCase()).join(', ')} deduction(s) differ from expected.</div>`:''}
      </div>`;
    }).join('');

    // cross-check: employer name agreement
    let crossCheck='';
    if(lt&&ps.length){
      const same=orgSame(lt.f.employer,ps[0].f.employer);
      const color=same===true?'var(--green)':same===false?'var(--red)':'var(--muted)';
      crossCheck=`<div class="hint" style="margin:0 0 8px;color:${color}">${same===true?'✓ Employer name agrees on letter and paystub':same===false?'⚠ Employer name differs between letter and paystub':'○ Employer names not compared'}</div>`;
    }

    docsHtml=`<div style="margin-bottom:4px"><b style="font-size:13px">Part 1 — From uploaded documents</b></div>`+ltCard+psCards+crossCheck;
  } else {
    docsHtml=`<div style="margin-bottom:4px"><b style="font-size:13px">Part 1 — From uploaded documents</b></div>
      <div class="hint" style="margin:0 0 8px">No employment letter or paystubs uploaded yet. Upload them in Documents (step 2).</div>`;
  }

  // ── preliminary check ──
  const prelimHtml=prelimPanelHtml(s);

  // ── Part 2: direct contact (consent-gated, collapsible) ──
  const part2Open=!!(s.employ&&s.employ.part2Open);
  const part2Btn=`<button class="small" style="margin-top:10px" onclick="toggleEmployPart2()">${part2Open?'Hide employer contact ▴':'Contact employer directly (optional) ▾'}</button>`;
  let part2Html='';
  if(part2Open){
    part2Html=`<div style="margin-top:10px;border-top:1px solid var(--line);padding-top:10px">
      <p class="hint" style="margin:0 0 8px"><b>Part 2 — Direct employer contact</b><br>Only if preliminary check is inconclusive or you want certainty. Requires applicant consent below.</p>
      ${consentOk?'':`<div class="note" style="margin-bottom:8px">Tick the consent at the top of this section first.</div>`}
      ${mailPanelHtml(s,'employer')}
      <label class="consent" style="margin-top:8px"><input type="checkbox" ${(s.docConfirm&&s.docConfirm.employer)?'checked':''} onchange="setvR('docConfirm.employer',this.checked)"> I confirmed the employer directly (call or email to a number I looked up myself).</label>
    </div>`;
  }

  return docsHtml+prelimHtml+part2Btn+part2Html;
}
function toggleEmployPart2(){ const s=cur(); if(!s) return; s.employ=s.employ||{}; s.employ.part2Open=!s.employ.part2Open; s.updatedAt=nowISO(); save(); render(); }

function incomeBodyHtml(s){
  const D=s.docs||[];
  const ps=D.filter(d=>d.type==='paystub');
  const lt=D.find(d=>d.type==='letter');
  const noa=D.find(d=>d.type==='noa');
  const t4=D.find(d=>d.type==='t4');
  const est=incomeEstimate(s);
  const rent=Number(s.rental.rent)||0;
  const monthly=s.income.monthly!==''&&s.income.monthly!=null?Number(s.income.monthly):(est?est.monthly:null);
  const r2iVal=monthly&&rent?Math.round(rent/monthly*100):null;

  // helper: read-only stat pill
  const stat=(label,val,sub)=>val!=null?`<div style="background:#F8F5EF;border:1px solid var(--line);border-radius:4px;padding:6px 10px;min-width:120px">
    <div class="hint" style="margin:0 0 2px;font-size:11px">${esc(label)}</div>
    <b style="font-size:14px">${esc(String(val))}</b>${sub?`<span class="hint" style="margin:0 0 0 5px;font-size:11px">${esc(sub)}</span>`:''}
  </div>`:'';

  // ── paystub section ──
  let psHtml='';
  if(ps.length){
    const rows=ps.map(p=>{
      const f=p.f;
      const monthly_=f.monthly?fmtMoney(f.monthly):null;
      const annual=f.monthly?fmtMoney(Math.round(f.monthly*12)):null;
      const plaus=payrollPlausibility(f);
      const flags=[plaus.cpp,plaus.ei,plaus.tax].filter(x=>x&&x.st==='off').map(x=>Object.keys(plaus).find(k=>plaus[k]===x));
      return `<div class="doccheck" style="border-style:solid;margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px">
          <b style="font-size:13px">${esc(f.employer||'Employer not read')} — Paystub</b>
          <span class="badge">${esc(p.fileName)}${f.payDate?' · '+f.payDate:''}</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px">
          ${stat('Gross (period)',f.gross!=null?fmtMoney(f.gross):null)}
          ${stat('Net pay',f.net!=null?fmtMoney(f.net):null)}
          ${stat('Frequency',f.freq?FREQ_LABEL[f.freq]:null)}
          ${stat('Monthly gross (est.)',monthly_,annual?'('+annual+'/yr)':null)}
          ${stat('YTD gross',f.ytd!=null?fmtMoney(f.ytd):null)}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:${flags.length?'6':'0'}px">
          ${stat('Employee',f.employee||null)}
          ${stat('Period',f.periodStart&&f.periodEnd?f.periodStart+' → '+f.periodEnd:f.periodEnd||null)}
          ${stat('CPP deducted',f.cpp!=null?fmtMoney(f.cpp):null,plaus.cpp&&plaus.cpp.st==='off'?'⚠ expected ~'+fmtMoney(plaus.cpp.exp):null)}
          ${stat('EI deducted',f.ei!=null?fmtMoney(f.ei):null,plaus.ei&&plaus.ei.st==='off'?'⚠ expected ~'+fmtMoney(plaus.ei.exp):null)}
          ${stat('Income tax',f.tax!=null?fmtMoney(f.tax):null)}
        </div>
        ${flags.length?`<div class="hint" style="margin:0;color:var(--amber)">⚠ Payroll plausibility: ${flags.join(', ')} deduction(s) differ from expected. Check the original.</div>`:''}
      </div>`;
    }).join('');
    psHtml=`<div style="margin-bottom:4px"><b style="font-size:13px">Paystubs (${ps.length})</b></div>${rows}`;
  }

  // ── employment letter section ──
  let ltHtml='';
  if(lt){
    const f=lt.f;
    ltHtml=`<div class="doccheck" style="border-style:solid;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px">
        <b style="font-size:13px">${esc(f.employer||'Employer not read')} — Employment letter</b>
        <span class="badge">${esc(lt.fileName)}${f.letterDate?' · '+f.letterDate:''}</span>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${stat('Employee',f.employee||null)}
        ${stat('Title / role',f.title||null)}
        ${stat('Employment type',f.type?f.type.charAt(0).toUpperCase()+f.type.slice(1):null)}
        ${stat('Start date',f.start||null)}
        ${stat('Stated salary',f.payText||null)}
        ${stat('Annual (calc.)',f.annual!=null?fmtMoney(f.annual):null)}
        ${stat('Monthly (calc.)',f.annual!=null?fmtMoney(Math.round(f.annual/12)):null)}
      </div>
    </div>`;
  }

  // ── NOA / T4 ──
  let taxHtml='';
  if(noa||t4){
    const src=noa||t4; const f=src.f; const kind=noa?'CRA Notice of Assessment':'T4 slip';
    const inc=noa?f.totalIncome:f.employment;
    taxHtml=`<div class="doccheck" style="border-style:solid;margin-bottom:8px">
      <b style="font-size:13px">${kind}${f.year?' ('+f.year+')':''}</b>
      <span class="hint" style="margin:0 0 6px 8px">${esc(src.fileName)}</span>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">
        ${stat(noa?'Total income':'Employment income',inc!=null?fmtMoney(inc):null,'prior year')}
        ${stat('Monthly equiv.',inc!=null?fmtMoney(Math.round(inc/12)):null)}
        ${noa&&f.netIncome!=null?stat('Net income',fmtMoney(f.netIncome),'prior year'):''}
      </div>
    </div>`;
  }

  // ── no docs yet ──
  const noDocs=!ps.length&&!lt&&!noa&&!t4;

  // ── estimate banner ──
  let estBanner='';
  if(est){
    estBanner=`<div style="background:#EEF7EE;border:1px solid var(--green);border-radius:4px;padding:8px 12px;margin-bottom:10px;display:flex;gap:12px;align-items:center;flex-wrap:wrap">
      <span style="font-size:15px;font-weight:700">${fmtMoney(est.monthly)}<span style="font-size:12px;font-weight:400;color:var(--muted)">/month estimated gross</span></span>
      ${rent?`<span style="font-size:13px">Rent-to-income: <b id="r2i">${r2iVal!=null?r2iVal+'%  ('+money(rent)+' rent ÷ '+money(monthly)+' income / month)':'—'}</b> <span class="hint" style="margin:0">(information only)</span></span>`:'<span class="hint" style="margin:0" id="r2i"></span>'}
      <span class="hint" style="margin:0;flex-basis:100%">Source: ${esc(est.basis)}</span>
    </div>`;
  }

  // ── owner decision row ──
  const decisionRow=`<div style="border-top:1px solid var(--line);padding-top:10px;margin-top:4px">
    <p class="hint" style="margin:0 0 8px"><b>Your call</b> — review the figures above and answer:</p>
    <div class="row">
      ${inp('income.monthly','Confirmed monthly income ($)','number',s.income.monthly,'min="0" oninput="liveR2I()" placeholder="'+(est?String(Math.round(est.monthly)):'enter amount')+'"')}
      <div class="field"><label>Does income cover the rent?</label>
        <select onchange="setvR('income.sufficient',this.value)">
          <option value="">Select…</option>
          <option value="yes" ${s.income.sufficient==='yes'?'selected':''}>Yes</option>
          <option value="no" ${s.income.sufficient==='no'?'selected':''}>No</option>
        </select>
      </div>
    </div>
    <p class="hint" style="margin:2px 0 0">The confirmed amount is for the record. The yes/no is your assessment — it is the only thing that sets the check status.</p>
  </div>`;

  return (noDocs?`<div class="note">No paystubs, employment letter, or tax documents uploaded yet. Go to Documents (step 2) and upload them — fields here will fill in automatically.</div>`:'')
    +estBanner+psHtml+ltHtml+taxHtml+decisionRow;
}
const CREDIT_PROVIDERS=[
  {name:'Equifax Canada (direct)',url:'https://www.equifax.ca/personal/products/credit-report-score-monitoring/',cost:25},
  {name:'TransUnion Canada (direct)',url:'https://www.transunion.ca/product/credit-report',cost:25},
  {name:'FrontLobby',url:'https://frontlobby.com',cost:20},
  {name:'Certn',url:'https://certn.co',cost:25},
  {name:'Naborly',url:'https://naborly.com',cost:20},
  {name:'Other provider',url:'',cost:25}
];
function creditBodyHtml(s){
  const cr=(s.docs||[]).find(d=>d.type==='credit');
  const autoScore=cr&&cr.f&&cr.f.score!=null?cr.f.score:null;
  const autoDoc=cr?cr:null;
  const mode=s.credit.pullMode||'applicant'; // 'applicant' | 'owner'
  const providerIdx=s.credit.providerIdx!=null?s.credit.providerIdx:0;
  const provider=CREDIT_PROVIDERS[providerIdx]||CREDIT_PROVIDERS[0];

  // Part A — applicant-supplied (free)
  const partA=`<div class="doccheck" style="border-style:solid;margin-bottom:10px">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">
      <div><b>Option A — Applicant-supplied report</b> <span class="badge" style="background:var(--green);color:#fff">Free · $0</span></div>
      <label style="display:flex;align-items:center;gap:5px;cursor:pointer"><input type="radio" name="creditMode_${s.id}" value="applicant" ${mode==='applicant'?'checked':''} onchange="setCreditMode('applicant')"> Use this option</label>
    </div>
    <p class="hint" style="margin:4px 0 8px">Ask the applicant to upload their own Equifax or TransUnion PDF from Documents (step 2). No cost. Authenticity is checked in-browser.</p>
    ${autoDoc?`<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px">
      <span class="chip ${autoScore!=null?'c-clear':'c-warn'}">${autoScore!=null?'Score read: '+autoScore:'Score not read'}</span>
      <span class="badge">${esc(autoDoc.fileName)} · ${autoDoc.f.bureau||'bureau unknown'}${autoDoc.f.reportDate?' · '+autoDoc.f.reportDate:''}</span>
      ${autoScore!=null&&s.credit.autoFrom===autoDoc.id?`<span class="hint" style="margin:0">Auto-filled below</span>`:''}
    </div>`:'<div class="hint" style="margin:0 0 6px">No credit report uploaded yet — go to Documents (step 2) and upload the applicant\'s report PDF.</div>'}
    <div class="row">${inp('credit.score','Credit score','number',s.credit.score,'min="300" max="900"')}</div>
    ${docCheckHtml(s)}
  </div>`;

  // Part B — owner-initiated pull (paid)
  const costNote=`~$${provider.cost}/applicant`;
  const partB=`<div class="doccheck" style="border-style:solid">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap">
      <div><b>Option B — Owner-initiated credit pull</b> <span class="badge" style="background:var(--amber);color:#333">${costNote}</span></div>
      <label style="display:flex;align-items:center;gap:5px;cursor:pointer"><input type="radio" name="creditMode_${s.id}" value="owner" ${mode==='owner'?'checked':''} onchange="setCreditMode('owner')"> Use this option</label>
    </div>
    <p class="hint" style="margin:4px 0 8px">You pull directly from a bureau or screening provider. Requires applicant consent and your own account with the provider. Average cost ~$25 per applicant.</p>
    <div class="row"><div class="field"><label>Provider</label><select onchange="setCreditProvider(this.value)">
      ${CREDIT_PROVIDERS.map((p,i)=>`<option value="${i}" ${i===providerIdx?'selected':''}>${esc(p.name)} (~$${p.cost})</option>`).join('')}
    </select></div></div>
    ${provider.url?`<p class="hint" style="margin:2px 0 8px">Open your account: <a href="${esc(provider.url)}" target="_blank" rel="noopener">${esc(provider.name)} ↗</a></p>`:''}
    <div class="row">${inp('credit.score','Credit score (enter after you pull)','number',s.credit.score,'min="300" max="900"')}</div>
  </div>`;

  return partA+partB;
}
function setCreditMode(mode){ const s=cur(); if(!s) return; s.credit.pullMode=mode; s.updatedAt=nowISO(); save(); render(); }
function setCreditProvider(idx){ const s=cur(); if(!s) return; s.credit.providerIdx=Number(idx); s.updatedAt=nowISO(); save(); render(); }
function dimCard(s,d){
  const ck=s.checks[d.key]||{}; const ok=consentOK(s,d);
  let body='';
  if(d.key==='references'){
    body=refsBodyHtml(s);
  } else if(d.key==='employment'){
    body=employmentBodyHtml(s);
  } else if(!ok){ body=''; }
  else if(d.key==='credit'){
    body=creditBodyHtml(s);
  } else if(d.key==='income'){
    body=incomeBodyHtml(s);
  }
  let common='';
  if(ok && !['credit','income','references','employment'].includes(d.key)){
    common=`<div class="row"><div class="field"><label>Result</label><select onchange="setvR('checks.${d.key}.status',this.value)">
      ${['unchecked','clear','concern','na'].map(v=>`<option value="${v}" ${(ck.status||'unchecked')===v?'selected':''}>${STATUS_LABEL[v]}</option>`).join('')}</select></div></div>`;
  }
  const srcRow = ok ? `<div class="row"><div class="field"><label>Source used</label><input list="src-${d.key}" value="${esc(ck.source)}" onchange="setv('checks.${d.key}.source',this.value)"><datalist id="src-${d.key}">${d.sources.map(x=>`<option value="${esc(x)}">`).join('')}</datalist></div>
    ${inp('checks.'+d.key+'.date','Date checked','date',ck.date)}</div>
    <div class="field"><label>Note (facts only)</label><textarea rows="2" onchange="setv('checks.${d.key}.note',this.value)">${esc(ck.note)}</textarea></div>` : '';
  return `<div class="dim"><div class="dim-h"><div><b>${d.name}</b>${d.req?'<span class="badge">required</span>':(d.refDim?'<span class="badge">per criteria</span>':'<span class="badge">optional</span>')}</div><span data-chip="${d.key}"></span></div>
    <p class="hint" style="margin:4px 0">${d.desc}${d.link?` <a href="${d.link[1]}" target="_blank" rel="noopener">${d.link[0]} ↗</a>`:''}</p>
    ${d.consent&&!['references','employment'].includes(d.key)?`<label class="consent"><input type="checkbox" ${ok?'checked':''} onchange="toggleConsent('${d.consent}',this.checked)"> Applicant consent: ${CONSENTS[d.consent]}${ok&&s.consents[d.consent]?` <span class="badge">${esc(fmtDT(s.consents[d.consent].at))}</span>`:''}</label>`:''}
    ${ok||['references','employment'].includes(d.key)?'':'<div class="note">Awaiting consent. This check cannot be recorded without it.</div>'}
    ${(ok||['references','employment'].includes(d.key))?sectionChecksHtml(s,d.key)+manualBannerHtml(s,d.key):''}${d.key==='ltb'&&ok?ltbPanelHtml(s):''}${['bankruptcy','court','police'].includes(d.key)&&ok?searchPackHtml(s,d.key):''}${body}${common}${srcRow}</div>`;
}
const PACK={
  bankruptcy:{title:'Insolvency search pack',intro:'The federal OSB records search is run on the government site (a fee of about $8 applies). This pack gives you the details to enter and keeps a record that you searched.',
    steps:['Open the OSB search below and choose a search by individual name.','Enter the name exactly as shown, then try each previous name too. Pay the fee and download the result as PDF, or take a clear screenshot.','Add the result file here. The app reads it and sets the check. You confirm.'],
    use:'Search for the applicant by name only. A similar name is not a match: compare the date of birth and city on any record before you rely on it.'},
  court:{title:'Court records search pack',intro:'Ontario civil court records are searched on the official portal (Toronto region) or Justice Services Online (elsewhere in Ontario). The app cannot run these searches for you.',
    steps:['Open the court portal below and search civil cases by party name, using the name in the pack.','Look for judgments about rent, damage or debt. Take a screenshot or save the results page as PDF, including a search with no results.','Add the result file here. The app reads it and sets the check. You confirm.'],
    use:'Common names produce unrelated cases. Match the city and the type of case before you treat a result as the applicant.'},
  police:{title:'Police record check request',intro:'There is no landlord search for police records. Only the applicant can order a check from their own police service, and only with their signed consent. You ask them to share the result.',
    steps:['Send the applicant the request below. It asks for a standard police record check, not a vulnerable-sector check, and makes sharing optional.','The applicant orders it from their local police service and sends you the result.','Add the result here. The app reads it and sets the check. You confirm.'],
    use:'Sharing is the applicant\'s choice. Ask every applicant the same way, and use the result only against the criteria you wrote down before screening.'}
};
function packNames(s){
  const n=(s.applicant.name||'').trim().replace(/\s+/g,' '); if(!n) return [];
  const parts=n.split(' '); const out=[n];
  if(parts.length>1){ out.push(parts[parts.length-1]+', '+parts.slice(0,-1).join(' ')); if(parts.length>2) out.push(parts[0]+' '+parts[parts.length-1]); }
  (String((s.pack&&s.pack.prev)||'').split(/[;\n]+/).map(x=>x.trim()).filter(Boolean)).forEach(x=>out.push(x));
  return [...new Set(out)];
}
function packText(s,key){
  const p=PACK[key]; const names=packNames(s); const cons=s.consents&&s.consents[DIMS.find(d=>d.key===key).consent];
  if(key==='police') return 'Subject: Optional police record check for your rental application\n\nHi '+((s.applicant.name||'').split(' ')[0]||'')+',\n\nFor '+(s.rental.property||'the rental')+', we ask every applicant to consider sharing a standard police record check (not a vulnerable-sector check). Sharing is optional and is only used together with the other criteria we gave you. If you choose to, please order it from your local police service and send me the result. It should be no more than 30 days old.\n\nThank you.';
  return p.title+' for '+(s.applicant.name||'applicant')+'\nNames to search: '+names.join(' | ')+'\nDate of birth (to compare on any record): '+((s.pack&&s.pack.dob)||'not recorded')+'\nCurrent address: '+(s.applicant.address||'not recorded')+'\nConsent recorded: '+(cons&&cons.at?fmtDT(cons.at):'not recorded')+'\nSearch type: '+(key==='bankruptcy'?'OSB individual search':'Civil court cases by party name');
}
function copyPack(key){ const s=cur(); if(!s) return; const t=packText(s,key); const done=()=>toast(key==='police'?'Request copied':'Search details copied');
  if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(t).then(done,()=>fallbackCopy(t,done)); } else fallbackCopy(t,done); }
function openSearch(key,url){ const s=cur(); if(!s) return; setPath(s,'pack.opened.'+key,nowISO()); s.updatedAt=nowISO(); save(); window.open(url,'_blank','noopener'); render(); }
function packAddFiles(files){ if(!files||!files.length) return; const p=readDocFiles(files); Promise.resolve(p).then(()=>toast('Added. It now shows under Documents (step 3). Press Apply to the checks there.')); }
function searchPackHtml(s,key){
  const p=PACK[key]; if(!p) return ''; const dm=DIMS.find(d=>d.key===key); const names=packNames(s); const opened=s.pack&&s.pack.opened&&s.pack.opened[key];
  const has=(s.docs||[]).some(d=>(DIM_DOCS[key]||[]).includes(d.type));
  const done=n=>`<span class="badge" style="margin:0 6px 0 0;color:${n?'var(--green)':'var(--muted)'}">${n?'✓':'○'}</span>`;
  return `<div class="doccheck" style="border-style:solid"><b>${p.title}</b>
    <p class="hint" style="margin:4px 0 8px">${p.intro}</p>
    ${key==='police'?`<pre style="white-space:pre-wrap;font:12px/1.5 'IBM Plex Mono',monospace;background:#fff;border:1px solid var(--line);padding:10px;max-height:200px;overflow:auto;margin:0 0 8px">${esc(packText(s,key))}</pre>`:
    `<div style="background:#fff;border:1px solid var(--line);border-radius:3px;padding:8px 10px;margin-bottom:8px;font-size:13px">
      <div><span class="sec-no">Search these names</span></div>${names.length?names.map(n=>`<div style="font-family:'IBM Plex Mono',monospace">${esc(n)}</div>`).join(''):'<div class="hint">Add the applicant name in step 1.</div>'}
      <div class="row" style="margin-top:8px">${inp('pack.prev','Previous names or spellings (separate with ;)','text',(s.pack&&s.pack.prev)||'')}${inp('pack.dob','Date of birth (to compare on records)','date',(s.pack&&s.pack.dob)||'')}</div></div>`}
    <ol style="margin:0 0 8px;padding-left:18px;font-size:13px">${p.steps.map(x=>`<li>${x}</li>`).join('')}</ol>
    <div class="actions noprint" style="margin:6px 0">
      <button onclick="copyPack('${key}')">${key==='police'?'Copy request to applicant':'Copy search details'}</button>
      ${dm.link?`<button class="primary" onclick="openSearch('${key}','${dm.link[1]}')">Open ${esc(dm.link[0])} ↗</button>`:''}
      <label class="small" style="display:inline-block;border:1px solid var(--ink);border-radius:3px;padding:4px 9px;cursor:pointer">Add the result file<input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/*" style="display:none" onchange="packAddFiles(this.files);this.value=''"></label></div>
    <div style="font-size:13px">${done(true)}Consent recorded ${s.consents&&s.consents[dm.consent]&&s.consents[dm.consent].at?esc(fmtDT(s.consents[dm.consent].at)):''}<br>${key==='police'?'':done(opened)+(opened?'Official search opened '+esc(fmtDT(opened)):'Official search not opened yet')+'<br>'}${done(has)}${has?'Result added':'Result not added yet'}</div>
    <p class="hint" style="margin:8px 0 0"><b>Reminder:</b> ${p.use}</p></div>`;
}
function liveR2I(){ const s=cur(); const el=document.getElementById('r2i'); if(!el) return; const inp=document.querySelector('input[onchange*="income.monthly"]'); const i=Number(inp.value), r=Number(s.rental.rent); el.textContent=(r>0&&i>0)?Math.round(r/i*100)+'%  ('+money(r)+' rent ÷ '+money(i)+' income / month)':'enter monthly rent (step 1) and monthly income above'; }
function refreshLive(){
  const s=cur(); if(!s) return;
  document.querySelectorAll('[data-chip]').forEach(n=>{ n.innerHTML=chip(dimStatus(s,n.dataset.chip)); });
  document.querySelectorAll('[data-dimdot]').forEach(n=>{ n.className='dot c-'+dimStatus(s,n.dataset.dimdot); });
  const sp=document.getElementById('stepper'); if(sp) sp.innerHTML=stepperHtml(s);
  const r=document.getElementById('r2i'); if(r){ const v=r2i(s),rent=Number(s.rental.rent),inc=Number(s.income.monthly); r.textContent=v==null?'enter monthly rent (step 1) and monthly income above':v+'%  ('+money(rent)+' rent ÷ '+money(inc)+' income / month)'; }
  const o=document.getElementById('outcome'); if(o) o.innerHTML=outcomeHtml(s);
  renderList();
}
function outcomeHtml(s){
  const e=evaluate(s);
  const tiles=DIMS.map(d=>{ const st=dimStatus(s,d.key); return `<div class="tile c-${st}">${d.short}<small>${STATUS_LABEL[st]}</small></div>`; }).join('');
  let h=`<div class="tiles">${tiles}</div><div class="outcome o-${e.final}"><div style="font-size:12px;color:var(--muted)">${e.overridden?'Owner decision (override of computed result)':'Computed against locked criteria'}</div>
    <div style="font-family:'Source Serif 4',serif;font-size:22px;font-weight:600">${OUTCOME_LABEL[e.final]}</div>`;
  if(e.missing.length) h+=`<p style="margin:6px 0 0">Still needed: ${e.missing.map(esc).join(', ')}</p>`;
  if(e.reasons.length) h+=`<ul style="margin:6px 0 0;padding-left:18px">${e.reasons.map(c=>`<li>${REASONS[c]}</li>`).join('')}</ul>`;
  if(e.flags.length) h+=`<p style="margin:6px 0 0">Concerns to review: ${e.flags.map(esc).join(', ')}</p>`;
  h+=`</div>`;
  if(e.computed!=='incomplete'){
    const ov=s.override;
    h+=`<div style="margin-top:12px"><div class="field"><label>Owner decision</label><select onchange="setvR('override.outcome',this.value)"><option value="">Accept computed result</option><option value="met" ${ov.outcome==='met'?'selected':''}>Override: meets criteria</option><option value="not_met" ${ov.outcome==='not_met'?'selected':''}>Override: does not meet criteria</option></select></div>`;
    if(ov.outcome) h+=`<div class="field"><label>Justification (required, minimum 10 characters; facts only)</label><textarea rows="2" onchange="setv('override.justification',this.value)">${esc(ov.justification)}</textarea></div>${e.overridden?'':'<div class="note">The override only takes effect once a justification is entered.</div>'}`;
    if(e.flags.length||e.reasons.length) h+=`<div class="field"><label>Applicant's response to concerns (offer one before deciding)</label><textarea rows="2" onchange="setv('applicantResponse',this.value)">${esc(s.applicantResponse)}</textarea></div>`;
    h+=`</div>`;
  }
  if(e.final==='met'){
    const ag=s.agreement; const hasLease=!!(ag&&ag.generatedAt);
    h+=`<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line)"><div class="sec-no">Next step</div>
      <h4 style="margin:4px 0 6px;font-family:'Source Serif 4',serif">Applicant meets criteria — prepare the lease</h4>
      <p class="hint">Generate the Ontario Standard Lease (Form 2229E) pre-filled with applicant and property details.</p>
      ${hasLease?`<span class="hint">Lease generated ${esc(fmtDT(ag.generatedAt))}. </span>`:''}
      <div class="actions"><button class="primary" onclick="ui.view='agreement';render();window.scrollTo(0,0)">${hasLease?'Edit lease agreement':'Generate lease agreement →'}</button></div></div>`;
  }
  h+=`<div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line)"><div class="sec-no">If a problem arises during the tenancy</div>
    <p class="hint">Notices help you serve the right LTB form — N4 for unpaid rent, N5 for damage, N12 to move family in, and more.</p>
    <div class="actions"><button onclick="ui.view='notices';ui.noticeForm=null;ui.noticeQ1='';ui.noticeQ2='';render();window.scrollTo(0,0)">LTB Notices wizard →</button></div></div>`;
  return h;
}
