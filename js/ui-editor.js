/* ======================= UI: EDITOR ======================= */
function inp(path,label,type,val,extra){ return `<div class="field"><label>${label}</label><input type="${type||'text'}" value="${esc(val)}" ${extra||''} data-onchange="setv('${path}',this.value)"></div>`; }
function renderMain(){
  const el=document.getElementById('main');
  if(ui.view==='settings'){ el.innerHTML=settingsPageHtml(); return; }
  if(ui.view==='applicants'){ el.innerHTML=applicantsPageHtml(); return; }
  if(ui.view==='rentals'){ const u=ui.unitId&&(data.units||[]).find(x=>x.id===ui.unitId); el.innerHTML=u?unitPageHtml(u):rentalsPageHtml(); return; }
  if(ui.view==='notices'){ renderNotices(el); return; }
  if(ui.view==='home'||!cur()){ el.innerHTML=homePageHtml(); return; }
  if(ui.view==='report'){ renderReport(el); return; }
  if(ui.view==='agreement'){ renderAgreement(el); return; }
  if(ui.view==='notices'){ renderNotices(el); return; }
  renderEditor(el);
}
// Section C. ADR-005 5d: a screening linked to a unit uses the unit's versioned policy; one not linked keeps its own.
function criteriaSectionHtml(s){
  const st=policyState(data,s), locked=!!s.criteria.lockedAt;
  const where=st.unit?esc(unitAddress(st.unit)):'';
  const docsLine=list=>list&&list.length?`<p style="margin:4px 0 0;font-size:14px">Documents asked of every applicant: <b>${list.map(t=>esc(DOC_TYPES[t]||t)).join(', ')}</b></p>`:'';
  const critLine=c=>`<p style="margin:8px 0 0;font-size:14px">Your stated minimum credit score: <b>${esc(c.minCredit)}</b> &nbsp;·&nbsp; References and rental history: <b>${c.refRequired!==false?'Required':'Not required'}</b></p>`;
  if(st.kind==='unit_policy'){
    const p=st.policy||{version:s.policyVersion,lockedAt:s.criteria.lockedAt}, n=p.version, newer=st.latest&&st.latest.version>n;
    return `<span class="stamp">Unit policy v${esc(n)} · locked ${esc(fmtDT(p.lockedAt))}</span>${critLine(s.criteria)}${docsLine(s.requiredDocs)}
      <p class="hint" style="margin:6px 0 0">Every applicant for ${where} is screened under the unit's policy. This applicant keeps version ${esc(n)}. Changing the policy on the <a href="#/rentals/${esc(st.unit.id)}">unit page</a> makes a new version for new applicants only.${newer?` The unit is now on version ${esc(st.latest.version)}.`:''}</p>`;
  }
  if(st.kind==='unit_policy_available'){
    const p=st.latest;
    return `<p class="hint" style="margin:0 0 8px">${where} has a screening policy (version ${esc(p.version)}, locked ${esc(fmtDT(p.lockedAt))}). Every applicant for this unit is screened under it; it applies to new applicants only and cannot be changed for this one.</p>
      ${critLine(p.criteria)}${docsLine(p.requiredDocs)}<div style="margin-top:10px"><button class="primary" data-onclick="lockCriteria()">Start screening under policy v${esc(p.version)}</button></div>`;
  }
  const scope=st.kind==='unlinked'?`<p class="hint" style="margin:0 0 8px"><span class="badge">Not linked to a unit</span> These criteria apply to this screening only. Screen from a unit (Rentals) to use one policy for every applicant.</p>`:'';
  if(locked) return `${scope}<span class="stamp">LOCKED ${esc(fmtDT(s.criteria.lockedAt))}</span>${critLine(s.criteria)}
        ${st.kind==='own_criteria'?`<p class="hint" style="margin:4px 0 0">Locked with its own criteria before ${where} had a screening policy. Kept as locked.</p>`:''}
        ${s.criteria.refRequired===false?`<p class="hint" style="margin:4px 0 0">These criteria were locked without references and rental history, so income cannot be recorded for this applicant (O. Reg. 290/98). Start a new screening to include income.</p>`:''}`;
  return `${scope}<p class="hint" style="margin:0 0 8px">Lock criteria before any check — every applicant is measured against the same standard. Once locked they cannot be changed.</p>
      ${st.kind==='unit_no_policy'?`<p class="hint" style="margin:0 0 8px">${where} has no screening policy yet. What you lock here becomes version 1 of the screening policy for this unit, with the usual document list; every later applicant for the unit gets the same.</p>`:''}
      <div class="row">${inp('criteria.minCredit','Minimum credit score','number',s.criteria.minCredit,'id="criteria-min-credit" min="300" max="900"')}
        <div class="field"><label>References and rental history</label><p style="margin:6px 0 0"><b>Always required</b></p></div></div>
       <p class="hint" style="margin:0 0 8px">Ontario lets you ask about income only together with a credit check, references and rental history (O. Reg. 290/98), so every screening includes all three. The minimum score is your stated preference: LEASE records the score next to it and never turns it into a pass or a fail.</p>
       <button class="primary" data-onclick="lockCriteria()">Lock criteria &amp; start screening</button>`;
}
function renderEditor(el){
  const s=cur(); const locked=!!s.criteria.lockedAt;
  if(!ui.step) ui.step=smartStep(s); if(!ui.dim) ui.dim='identity'; if(!DOC_ST.docTab) DOC_ST.docTab='all';
  el.innerHTML = `
  ${screeningHeaderHtml(s)}
  <div class="stepper noprint"><div id="stepper">${stepperHtml(s)}</div></div>

  <div class="stp ${stp(1)}" data-step="1"><div class="panel">
    <div class="sec-no">1 · Setup</div><h2 class="panel-h">Applicant, property &amp; criteria</h2>

    ${/* ── A: Applicant ─────────────────────────────── */``}
    <div style="border-left:3px solid var(--accent);padding-left:12px;margin:14px 0 10px">
      <div style="font-family:'IBM Plex Mono',monospace;font-size:12px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">A · Applicant</div>
      <div class="row">${inp('applicant.name','Full name','text',s.applicant.name)}${inp('applicant.email','Email','email',s.applicant.email)}${inp('applicant.phone','Phone','tel',s.applicant.phone)}</div>
      <p class="hint" style="margin:4px 0 0">Do not record age, family status, disability, source of income, or other protected grounds.</p>
    </div>

    ${/* ── B: Rental Property & Owner ────────────────── */``}
    <div style="border-left:3px solid var(--ink);padding-left:12px;margin:14px 0 10px">
      <div style="font-family:'IBM Plex Mono',monospace;font-size:12px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">B · Rental property &amp; owner</div>
      ${(()=>{
        const profs=data.ownerProfiles; const activeId=data.owner._id||null;
        const pickerHtml=profs.length?`<div style="margin-bottom:10px">
          <div style="font-size:12px;font-weight:600;color:var(--muted);margin-bottom:6px">SELECT OWNER PROFILE</div>
          <div style="display:flex;flex-direction:column;gap:5px">${profs.map(p=>{
            const isActive=activeId&&activeId===p.id;
            return `<div style="display:flex;align-items:center;gap:8px;padding:7px 10px;border:1px solid ${isActive?'var(--ink)':'var(--line)'};border-left:3px solid ${isActive?'var(--ink)':'var(--line)'};border-radius:3px;background:${isActive?'#fff':'var(--raised)'}">
              <div style="flex:1;min-width:0"><div style="font-weight:600;font-size:14px">${esc(p.name||'(unnamed)')}${isActive?` <span style="font-family:'IBM Plex Mono',monospace;font-size:12px;color:var(--green);font-weight:700">✓ Active</span>`:''}</div><div style="font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.address||'—')}</div></div>
              ${isActive?'':`<button class="small primary" data-onclick="useOwnerForScreening('${p.id}')">Use</button>`}
            </div>`;
          }).join('')}</div>
        </div>`:`<p class="hint" style="margin:0 0 8px">No saved owner profiles. <button class="small" data-onclick="ui.view='settings';ui.ownerTab='saved';render()">Add a profile →</button></p>`;
        return pickerHtml;
      })()}
      <div class="row">${inp('rental.property','Rental property / unit address','text',s.rental.property)}${inp('rental.rent','Asking monthly rent ($)','number',s.rental.rent,'min="0" step="0.01"')}${inp('rental.moveIn','Intended move-in','date',s.rental.moveIn)}</div>
    </div>

    ${/* ── C: Screening Criteria ─────────────────────── */``}
    <div style="border-left:3px solid ${locked?'var(--green)':'var(--red)'};padding-left:12px;margin:14px 0 0">
      <div style="font-family:'IBM Plex Mono',monospace;font-size:12px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">C · Screening criteria</div>
      ${criteriaSectionHtml(s)}
    </div>

    ${/* ── D: Applicant consent (ADR-005 5f) ─────────── */``}
    <div style="border-left:3px solid var(--accent);padding-left:12px;margin:14px 0 0">
      <div style="font-family:'IBM Plex Mono',monospace;font-size:12px;letter-spacing:.07em;text-transform:uppercase;color:var(--muted);margin-bottom:8px">D · Applicant consent</div>
      ${consentPanelHtml(s)}
    </div>
  </div></div>

  ${stepWrap(2,docsPanelHtml(s))}
  <div class="stp ${stp(3)}" data-step="3"><div class="panel"><div class="sec-no">3 · Checks</div><h2 class="panel-h">Checks, one at a time</h2>
    <p class="hint">${locked?'Record each check. Tick the consent first where one is needed.':'Lock the criteria in Setup to unlock the checks.'}</p>
    ${locked?'':`<div class="note">Criteria are not locked yet. <button class="small" data-onclick="goStep(1)">Go to Setup</button></div>`}
    ${dimNavHtml(s)}
    <fieldset ${locked?'':'disabled'}>${dimCardsHtml(s)}</fieldset>${dimNextHtml(s)}</div></div>

  <div class="stp ${stp(4)}" data-step="4">${riskCardHtml(s)}<div class="panel"><div class="sec-no">4 · Result</div><h2 class="panel-h">Evidence and your decision</h2><div id="evidence"></div></div></div>
  ${stepFootHtml()}
  ${screeningToolsHtml(s)}`;
  refreshLive();
}
function refsBodyHtml(s){
  const D=s.docs||[];
  const leases=D.filter(d=>d.type==='lease');
  const consentOk=!!(s.consents&&s.consents.reference&&s.consents.reference.given);

  // stat pill (same pattern as income)
  const stat=(label,val)=>val?`<div style="background:var(--raised);border:1px solid var(--line);border-radius:4px;padding:6px 10px;min-width:110px">
    <div class="hint" style="margin:0 0 2px;font-size:12px">${esc(label)}</div>
    <b style="font-size:14px">${esc(String(val))}</b>
  </div>`:'';

  // ── Part 1: docs ──
  let docsHtml='';
  if(leases.length){
    docsHtml=leases.map(ls=>{
      const f=ls.f;
      return `<div class="doccheck" style="border-style:solid;margin-bottom:8px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px">
          <b style="font-size:14px">Previous lease</b>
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
  const part2Btn=`<button class="small" style="margin-top:10px" data-onclick="toggleRefsPart2()">${part2Open?'Hide contact outreach ▴':'Contact previous landlord (optional) ▾'}</button>`;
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
    <p class="hint" style="margin:0 0 6px"><b>Your call</b> — record what the reference check found, after reviewing the lease and any landlord contact:</p>
    <div class="row"><div class="field"><label>Reference check result</label>
      <select data-onchange="setvR('checks.references.status',this.value)">
        ${['unchecked','clear','concern','na'].map(v=>`<option value="${v}" ${(ck.status||'unchecked')===v?'selected':''}>${STATUS_LABEL[v]}</option>`).join('')}
      </select>
    </div></div>
  </div>`;

  return `<div style="margin-bottom:4px"><b style="font-size:14px">Part 1 — From uploaded documents</b></div>`
    +docsHtml+part2Btn+part2Html+resultRow;
}
function toggleRefsPart2(){ const s=cur(); if(!s) return; s.refs=s.refs||{}; s.refs.part2Open=!s.refs.part2Open; s.updatedAt=nowISO(); save(); render(); }

function employmentBodyHtml(s){
  const D=s.docs||[];
  const lt=D.find(d=>d.type==='letter');
  const ps=D.filter(d=>d.type==='paystub');
  const consentOk=!!(s.consents&&s.consents.employment&&s.consents.employment.given);

  const stat=(label,val,sub)=>val?`<div style="background:var(--raised);border:1px solid var(--line);border-radius:4px;padding:6px 10px;min-width:110px">
    <div class="hint" style="margin:0 0 2px;font-size:12px">${esc(label)}</div>
    <b style="font-size:14px">${esc(String(val))}</b>${sub?`<span class="hint" style="margin:0 0 0 5px;font-size:12px">${esc(sub)}</span>`:''}
  </div>`:'';

  // ── Part 1: docs summary ──
  let docsHtml='';
  if(lt||ps.length){
    const ltCard=lt?`<div class="doccheck" style="border-style:solid;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px">
        <b style="font-size:14px">${esc(lt.f.employer||'Employer not read')} — Employment letter</b>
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
          <b style="font-size:14px">${esc(f.employer||'Employer not read')} — Paystub</b>
          <span class="badge">${esc(p.fileName)}${f.payDate?' · '+f.payDate:''}</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${stat('Employee',f.employee||null)}
          ${stat('Frequency',f.freq?FREQ_LABEL[f.freq]:null)}
          ${stat('Gross',f.gross!=null?fmtMoney(f.gross):null,'per period')}
          ${stat('Net pay',f.net!=null?fmtMoney(f.net):null)}
          ${stat('Monthly gross',f.monthly!=null?fmtMoney(f.monthly):null,'est.')}
        </div>
        ${flags.length?`<div class="hint" style="margin:4px 0 0;color:var(--amber)">${lineIcon('alert',14)} Payroll: ${flags.map(([k])=>k.toUpperCase()).join(', ')} deduction(s) differ from expected.</div>`:''}
      </div>`;
    }).join('');

    // cross-check: employer name agreement
    let crossCheck='';
    if(lt&&ps.length){
      const same=orgSame(lt.f.employer,ps[0].f.employer);
      const color=same===true?'var(--green)':same===false?'var(--red)':'var(--muted)';
      crossCheck=`<div class="hint" style="margin:0 0 8px;color:${color}">${same===true?'✓ Employer name agrees on letter and paystub':same===false?lineIcon('alert',14)+' Employer name differs between letter and paystub':'○ Employer names not compared'}</div>`;
    }

    docsHtml=`<div style="margin-bottom:4px"><b style="font-size:14px">Part 1 — From uploaded documents</b></div>`+ltCard+psCards+crossCheck;
  } else {
    docsHtml=`<div style="margin-bottom:4px"><b style="font-size:14px">Part 1 — From uploaded documents</b></div>
      <div class="hint" style="margin:0 0 8px">No employment letter or paystubs uploaded yet. Upload them in Documents (step 2).</div>`;
  }

  // ── preliminary check ──
  const prelimHtml=prelimPanelHtml(s);

  // ── Part 2: direct contact (consent-gated, collapsible) ──
  const part2Open=!!(s.employ&&s.employ.part2Open);
  const part2Btn=`<button class="small" style="margin-top:10px" data-onclick="toggleEmployPart2()">${part2Open?'Hide employer contact ▴':'Contact employer directly (optional) ▾'}</button>`;
  let part2Html='';
  if(part2Open){
    part2Html=`<div style="margin-top:10px;border-top:1px solid var(--line);padding-top:10px">
      <p class="hint" style="margin:0 0 8px"><b>Part 2 — Direct employer contact</b><br>Only if preliminary check is inconclusive or you want certainty. Requires applicant consent below.</p>
      ${consentOk?'':`<div class="note" style="margin-bottom:8px">Tick the consent at the top of this section first.</div>`}
      ${mailPanelHtml(s,'employer')}
      <label class="consent" style="margin-top:8px"><input type="checkbox" ${(s.docConfirm&&s.docConfirm.employer)?'checked':''} data-onchange="setvR('docConfirm.employer',this.checked)"> I confirmed the employer directly (call or email to a number I looked up myself).</label>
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
  if(!incomeAllowed(s)) return `<div class="note">Income cannot be recorded for this applicant: the criteria were locked without references and rental history. Ontario lets you ask about income only together with a credit check, references and rental history (O. Reg. 290/98). Start a new screening to include income.</div>`;

  // helper: read-only stat pill
  const stat=(label,val,sub)=>val!=null?`<div style="background:var(--raised);border:1px solid var(--line);border-radius:4px;padding:6px 10px;min-width:120px">
    <div class="hint" style="margin:0 0 2px;font-size:12px">${esc(label)}</div>
    <b style="font-size:14px">${esc(String(val))}</b>${sub?`<span class="hint" style="margin:0 0 0 5px;font-size:12px">${esc(sub)}</span>`:''}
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
          <b style="font-size:14px">${esc(f.employer||'Employer not read')} — Paystub</b>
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
          ${stat('CPP deducted',f.cpp!=null?fmtMoney(f.cpp):null,plaus.cpp&&plaus.cpp.st==='off'?'Check: expected ~'+fmtMoney(plaus.cpp.exp):null)}
          ${stat('EI deducted',f.ei!=null?fmtMoney(f.ei):null,plaus.ei&&plaus.ei.st==='off'?'Check: expected ~'+fmtMoney(plaus.ei.exp):null)}
          ${stat('Income tax',f.tax!=null?fmtMoney(f.tax):null)}
        </div>
        ${flags.length?`<div class="hint" style="margin:0;color:var(--amber)">${lineIcon('alert',14)} Payroll plausibility: ${flags.join(', ')} deduction(s) differ from expected. Check the original.</div>`:''}
      </div>`;
    }).join('');
    psHtml=`<div style="margin-bottom:4px"><b style="font-size:14px">Paystubs (${ps.length})</b></div>${rows}`;
  }

  // ── employment letter section ──
  let ltHtml='';
  if(lt){
    const f=lt.f;
    ltHtml=`<div class="doccheck" style="border-style:solid;margin-bottom:8px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px">
        <b style="font-size:14px">${esc(f.employer||'Employer not read')} — Employment letter</b>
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
      <b style="font-size:14px">${kind}${f.year?' ('+f.year+')':''}</b>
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
      <span class="hint" style="margin:0;flex-basis:100%">Source: ${esc(est.basis)}</span>
    </div>`;
  }

  // ── recorded amount (evidence, not a pass/fail) ──
  const decisionRow=`<div style="border-top:1px solid var(--line);padding-top:10px;margin-top:4px">
    <div class="row">
      ${inp('income.monthly','Monthly income from the documents ($)','number',s.income.monthly,'min="0" placeholder="'+(est?String(Math.round(est.monthly)):'enter amount')+'"')}
    </div>
    <p class="hint" style="margin:2px 0 0">Recorded as evidence. LEASE does not compare income with the rent or set any income threshold.</p>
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
      <label class="check-row"><input type="radio" name="creditMode_${s.id}" value="applicant" ${mode==='applicant'?'checked':''} data-onchange="setCreditMode('applicant')"> Use this option</label>
    </div>
    <p class="hint" style="margin:4px 0 8px">Ask the applicant to upload their own Equifax or TransUnion PDF from Documents (step 2). No cost. Authenticity is checked in-browser.</p>
    ${autoDoc?`<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px">
      <span class="chip ${autoScore!=null?'c-recorded':'c-unchecked'}">${autoScore!=null?'Score read: '+autoScore:'Score not read'}</span>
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
      <label class="check-row"><input type="radio" name="creditMode_${s.id}" value="owner" ${mode==='owner'?'checked':''} data-onchange="setCreditMode('owner')"> Use this option</label>
    </div>
    <p class="hint" style="margin:4px 0 8px">You pull directly from a bureau or screening provider. Requires applicant consent and your own account with the provider. Average cost ~$25 per applicant.</p>
    <div class="row"><div class="field"><label>Provider</label><select data-onchange="setCreditProvider(this.value)">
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
    common=`<div class="row"><div class="field"><label>Result</label><select data-onchange="setvR('checks.${d.key}.status',this.value)">
      ${['unchecked','clear','concern','na'].map(v=>`<option value="${v}" ${(ck.status||'unchecked')===v?'selected':''}>${STATUS_LABEL[v]}</option>`).join('')}</select></div></div>`;
  }
  const srcRow = ok ? `<div class="row"><div class="field"><label>Source used</label><input list="src-${d.key}" value="${esc(ck.source)}" data-onchange="setv('checks.${d.key}.source',this.value)"><datalist id="src-${d.key}">${d.sources.map(x=>`<option value="${esc(x)}">`).join('')}</datalist></div>
    ${inp('checks.'+d.key+'.date','Date checked','date',ck.date)}</div>
    <div class="field"><label>Note (facts only)</label><textarea rows="2" data-onchange="setv('checks.${d.key}.note',this.value)">${esc(ck.note)}</textarea></div>` : '';
  return `<div class="dim"><div class="dim-h"><div><b>${d.name}</b>${isMust(s,d)?'<span class="badge">required</span>':(d.key==='income'?'<span class="badge">locked</span>':'<span class="badge">optional</span>')}</div><span data-chip="${d.key}"></span></div>
    <p class="hint" style="margin:4px 0">${d.desc}${d.link?` <a href="${d.link[1]}" target="_blank" rel="noopener">${d.link[0]} ↗</a>`:''}</p>
    ${d.consent&&!['references','employment'].includes(d.key)?`<label class="consent"><input type="checkbox" ${ok?'checked':''} data-onchange="toggleConsent('${d.consent}',this.checked)"> Applicant consent: ${CONSENTS[d.consent]}${ok&&s.consents[d.consent]?` <span class="badge">${esc(fmtDT(s.consents[d.consent].at))}</span>`:''}</label>`:''}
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
    `<div style="background:#fff;border:1px solid var(--line);border-radius:3px;padding:8px 10px;margin-bottom:8px;font-size:14px">
      <div><span class="sec-no">Search these names</span></div>${names.length?names.map(n=>`<div style="font-family:'IBM Plex Mono',monospace">${esc(n)}</div>`).join(''):'<div class="hint">Add the applicant name in step 1.</div>'}
      <div class="row" style="margin-top:8px">${inp('pack.prev','Previous names or spellings (separate with ;)','text',(s.pack&&s.pack.prev)||'')}${inp('pack.dob','Date of birth (to compare on records)','date',(s.pack&&s.pack.dob)||'')}</div></div>`}
    <ol style="margin:0 0 8px;padding-left:18px;font-size:14px">${p.steps.map(x=>`<li>${x}</li>`).join('')}</ol>
    <div class="actions noprint" style="margin:6px 0">
      <button data-onclick="copyPack('${key}')">${key==='police'?'Copy request to applicant':'Copy search details'}</button>
      ${dm.link?`<button class="primary" data-onclick="openSearch('${key}','${dm.link[1]}')">Open ${esc(dm.link[0])} ↗</button>`:''}
      <label class="file-btn">Add the result file<input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/*" style="display:none" data-onchange="packAddFiles(this.files);this.value=''"></label></div>
    <div style="font-size:14px">${done(true)}Consent recorded ${s.consents&&s.consents[dm.consent]&&s.consents[dm.consent].at?esc(fmtDT(s.consents[dm.consent].at)):''}<br>${key==='police'?'':done(opened)+(opened?'Official search opened '+esc(fmtDT(opened)):'Official search not opened yet')+'<br>'}${done(has)}${has?'Result added':'Result not added yet'}</div>
    <p class="hint" style="margin:8px 0 0"><b>Reminder:</b> ${p.use}</p></div>`;
}
function refreshLive(){
  const s=cur(); if(!s) return;
  document.querySelectorAll('[data-chip]').forEach(n=>{ n.innerHTML=chip(dimStatus(s,n.dataset.chip)); });
  document.querySelectorAll('[data-dimdot]').forEach(n=>{ n.className='dot c-'+dimStatus(s,n.dataset.dimdot); });
  const sp=document.getElementById('stepper'); if(sp) sp.innerHTML=stepperHtml(s);
  const o=document.getElementById('evidence'); if(o) o.innerHTML=evidenceStatusHtml(s);
  renderList();
}
function screeningHeaderHtml(s){
  const name=s.applicant.name||'New applicant';
  const rent=Number(s.rental.rent);
  const meta=[s.rental.property, rent>0?'$'+rent.toLocaleString('en-CA')+'/month':'', s.criteria.lockedAt?'Criteria locked '+fmtDate(s.criteria.lockedAt):'Criteria not locked yet'].filter(Boolean);
  return `<div class="scr-head">
    <nav class="crumbs noprint" aria-label="Breadcrumb"><a class="tap-link" href="#/applicants">Applicants</a> <span aria-hidden="true">›</span> <span>${esc(name)}</span></nav>
    <h1 class="page-h" style="margin:2px 0 2px">${esc(name)}</h1>
    <div class="hint" style="margin:0 0 10px">${meta.map(esc).join(' · ')}</div>
    ${s.sample?`<div class="note noprint">Sample applicant: every step is filled in so you can see how it works. Delete it when you are done.</div>`:''}
  </div>`;
}
function screeningToolsHtml(s){
  const go="ui.view='notices';ui.noticeForm=null;ui.noticeQ1='';ui.noticeQ2='';render();window.scrollTo(0,0)";
  return `<div class="tools-row noprint"><span class="sec-no">During the tenancy</span>
    <div class="tools-links"><button class="link-btn" data-onclick="${go}">LTB notices</button><button class="link-btn" data-onclick="downloadRealtorPdf()">Realtor summary</button><button class="link-btn" data-onclick="duplicateScreening()">Copy to a new screening</button></div></div>
  <div class="danger-row noprint"><button class="small danger" data-onclick="removeScreening('${s.id}')">${ui.confirmDelete===s.id?'Click again to delete':'Delete this screening'}</button></div>`;
}
// ADR-005 5a: evidence status, never a verdict. The decision and its reason are the landlord's own words.
function evidenceStatusHtml(s){
  const e=evaluate(s); const dec=s.decision||{};
  const tiles=DIMS.map(d=>{ const st=dimStatus(s,d.key); return `<div class="tile c-${st}">${d.short}<small>${STATUS_LABEL[st]}</small></div>`; }).join('');
  let h=`<div class="tiles">${tiles}</div><div class="outcome o-evidence"><div style="font-size:12px;color:var(--muted)">Evidence status. LEASE does not decide; you do.</div>
    <div style="font-family:var(--sans);font-size:22px;font-weight:600">${esc(evidenceText(e))}</div>`;
  if(e.missing.length) h+=`<p style="margin:6px 0 0">Still needed: ${e.missing.map(esc).join(', ')}</p>`;
  if(e.flags.length) h+=`<p style="margin:6px 0 0">To review: ${e.flags.map(esc).join(', ')}</p>`;
  if(e.docSignals) h+=`<p style="margin:6px 0 0">${e.docSignals} point${e.docSignals===1?'':'s'} to verify in the documents (listed above).</p>`;
  if(s.credit&&s.credit.score!==''&&s.credit.score!=null) h+=`<p style="margin:6px 0 0">Credit: ${esc(creditFactLine(s))}</p>`;
  h+=`</div>`;
  if(e.signalsToReview) h+=`<div class="field" style="margin-top:12px"><label>Applicant's response to the points above (offer them a chance to explain before deciding)</label><textarea rows="2" data-onchange="setv('applicantResponse',this.value)">${esc(s.applicantResponse)}</textarea></div>`;
  h+=`<div style="margin-top:12px"><div class="field"><label>Landlord's decision and reason (yours, in your own words)</label><textarea rows="3" data-onchange="setDecision('decision.text',this.value)">${esc(dec.text||'')}</textarea></div>
    <div class="row"><div class="field"><label>Date of your decision</label><input type="date" value="${esc(dec.date||'')}" data-onchange="setDecision('decision.date',this.value)"></div></div>
    <p class="hint" style="margin:2px 0 0">This is your decision, not LEASE's. Apply the same criteria to every applicant and record facts only. It appears in the report labelled as yours.</p></div>`;
  if(!e.missing.length){
    const ag=s.agreement; const hasLease=!!(ag&&ag.generatedAt);
    h+=`<div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line)"><div class="sec-no">Next step</div>
      <h4 style="margin:4px 0 6px;font-family:var(--sans)">If you offer the unit: prepare the lease</h4>
      <p class="hint">Generate the Ontario Standard Lease (Form 2229E) pre-filled with applicant and property details.</p>
      ${hasLease?`<span class="hint">Lease generated ${esc(fmtDT(ag.generatedAt))}. </span>`:''}
      <div class="actions"><button class="${e.signalsToReview?'':'primary'}" data-onclick="ui.view='agreement';render();window.scrollTo(0,0)">${hasLease?'Edit lease agreement':'Generate lease agreement →'}</button></div></div>`;
  }
  return h;
}
