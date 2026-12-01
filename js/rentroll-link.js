/* ======================= LINK TO RENT ROLL ======================= */
/* Rent Roll opens this page with the applicant and its locked criteria in the URL hash (#rr=...).
   The result goes back by message to the window that opened us, or as a downloaded .json file. */
function handleRentRollRequest(){
  const m=/[#&]rr=([^&]+)/.exec(location.hash||''); if(!m) return;
  try{
    const req=JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(m[1])))));
    if(!req||req.type!=='rentroll.screeningRequest'||req.version!==1||!req.requestId||!req.criteria) throw new Error('bad request');
    let s=data.screenings.find(x=>x.source&&x.source.requestId===req.requestId);
    if(!s){
      s=blankScreening();
      s.applicant={name:(req.applicant&&req.applicant.name)||'',email:(req.applicant&&req.applicant.email)||'',phone:(req.applicant&&req.applicant.phone)||'',address:''};
      s.rental={property:(req.rental&&req.rental.property)||'',rent:(req.rental&&req.rental.rent!==''&&req.rental.rent!=null)?String(req.rental.rent):'',moveIn:''};
      s.criteria={minCredit:Number(req.criteria.minCredit),refRequired:!!req.criteria.refRequired,lockedAt:req.criteria.lockedAt};
      s.source={requestId:req.requestId,applicantId:req.applicantId,unitId:req.unitId,criteriaVersionId:req.criteriaVersionId,criteriaVersion:req.criteria.version};
      data.screenings.unshift(s);
    }
    ui={view:'edit',id:s.id,confirmDelete:null}; save();
    history.replaceState(null,'',location.pathname+location.search);
    setTimeout(()=>toast('Opened from Rent Roll. Criteria are already locked.'),400);
  }catch(e){ setTimeout(()=>toast('Could not read the request from Rent Roll.'),400); }
}
function buildRentRollPackage(s){
  const e=evaluate(s); const checks={}; DIMS.forEach(d=>{ checks[d.key]=dimStatus(s,d.key); });
  return {type:'rentroll.screeningResult',version:1,ref:s.id.toUpperCase(),exportedAt:nowISO(),createdAt:s.createdAt,decidedAt:nowISO(),
    source:s.source?{requestId:s.source.requestId,applicantId:s.source.applicantId,unitId:s.source.unitId,criteriaVersionId:s.source.criteriaVersionId}:null,
    applicant:{name:s.applicant.name,email:s.applicant.email,phone:s.applicant.phone,address:s.applicant.address},
    rental:{property:s.rental.property,rent:s.rental.rent,moveIn:s.rental.moveIn},
    criteria:{minCredit:Number(s.criteria.minCredit),refRequired:!!s.criteria.refRequired,lockedAt:s.criteria.lockedAt},
    consents:s.consents||{},
    report:{creditScore:(s.credit.score===''||s.credit.score==null)?null:Number(s.credit.score),income:(s.income.monthly===''||s.income.monthly==null)?null:Number(s.income.monthly),incomeSufficient:s.income.sufficient||'',r2i:r2i(s),refOutcome:checks.references,checks},
    authenticity:s.docCheck?{tier:s.docCheck.tier,sha256:s.docCheck.sha256,fileName:s.docCheck.fileName}:null,
    attested:!!(s.attestation&&s.attestation.given),
    verifiedAtSource:isSourceVerified(s)?s.sourceVerified.method:null,
    ltb:s.ltbAuto?{flagged:!!s.ltbAuto.flagged,summary:s.ltbAuto.summary,total:s.ltbAuto.total}:null,
    outcome:{computed:e.computed,final:e.final,overridden:e.overridden,reasons:e.reasons,flags:e.flags,missing:e.missing,justification:e.overridden?s.override.justification:''},
    documents:(s.docs||[]).map(d=>({type:d.type,sha256:d.sha256,read:d.method,confidence:docScore(s,d),edited:Object.keys(d.over||{})})),manualVerification:s.manual||{},employmentVerification:{method:(s.checks&&s.checks.employment&&s.checks.employment.prelim)?'preliminary':((s.docConfirm&&s.docConfirm.employer)?'direct':null),prelimResult:s.prelim?s.prelim.result:null,prelimScore:s.prelim?s.prelim.score:null},applicantResponse:s.applicantResponse||''};
}
function canSendToRentRoll(s){ try{ return !!(window.opener && !window.opener.closed && s.source); }catch(e){ return false; } }
function sendToRentRoll(){
  const s=cur(); if(!s) return; const e=evaluate(s);
  if(e.final==='incomplete'){ toast('Finish the screening first'); return; }
  if(!canSendToRentRoll(s)){ downloadResultFile(); return; }
  const pkg=buildRentRollPackage(s);
  try{ window.opener.postMessage({type:'rentroll.screeningResult',payload:pkg},'*'); s.sentAt=nowISO(); s.ackAt=null; s.updatedAt=nowISO(); save(); render(); toast('Sent. Rent Roll will confirm.'); }
  catch(err){ downloadResultFile(); }
}
function downloadResultFile(){
  const s=cur(); if(!s) return; const e=evaluate(s);
  if(e.final==='incomplete'){ toast('Finish the screening first'); return; }
  const pkg=buildRentRollPackage(s);
  const nm=(s.applicant.name||'applicant').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([JSON.stringify(pkg,null,2)],{type:'application/json'})); a.download='screening-result-'+nm+'-'+todayISO()+'.json';
  document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },500);
  s.downloadedAt=nowISO(); s.updatedAt=nowISO(); save(); render(); toast('Result file downloaded. Import it in Rent Roll (Screening tab).');
}
function rrPanelHtml(s){
  const e=evaluate(s); const ok=e.final!=='incomplete'; const link=canSendToRentRoll(s);
  return `<div class="panel"><div class="sec-no">6 · Rent Roll</div><h3>Send the result to Rent Roll</h3>
    <p class="hint">Sends the outcome, score, check results and consents. The credit PDF, your notes and the PDF report stay in this tool.</p>
    ${s.source?`<p class="hint">Linked to a Rent Roll applicant (criteria v${esc(s.source.criteriaVersion)}).</p>`:`<p class="hint">Not opened from Rent Roll, so this downloads a file. In Rent Roll, open the Screening tab and choose "Import a screening result".</p>`}
    ${ok?'':`<div class="note">Finish the screening first${e.missing.length?': '+esc(e.missing.join(', ')):''}.</div>`}
    <div class="actions noprint"><button class="primary" ${ok?'':'disabled'} onclick="sendToRentRoll()">${link?'Send to Rent Roll':'Download result file'}</button>${link?`<button ${ok?'':'disabled'} onclick="downloadResultFile()">Download file instead</button>`:''}</div>
    ${s.ackAt?`<p class="hint">Rent Roll confirmed it received this on ${esc(fmtDT(s.ackAt))}.</p>`:(s.sentAt?`<p class="hint">Sent ${esc(fmtDT(s.sentAt))}. Waiting for Rent Roll to confirm. If nothing happens, use "Download file instead".</p>`:(s.downloadedAt?`<p class="hint">File downloaded ${esc(fmtDT(s.downloadedAt))}.</p>`:''))}
    ${e.final==='review'?'<div class="note">Flagged for review. Rent Roll will bring it in undecided so you choose pass or fail there, or record your own decision above first.</div>':''}</div>`;
}
if(typeof window.addEventListener==='function'){
  window.addEventListener('message',ev=>{
    const d=ev.data; if(!d||d.type!=='rentroll.ack') return;
    if(window.opener&&ev.source!==window.opener) return;
    const s=data.screenings.find(x=>x.id.toUpperCase()===d.ref); if(!s) return;
    if(d.ok){ s.ackAt=nowISO(); save(); render(); toast('Rent Roll confirmed it received the result.'); }
    else toast('Rent Roll could not import it: '+(d.message||'unknown reason'));
  });
}
