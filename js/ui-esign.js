/* ======================= E-SIGNING SCREENS (#31) ======================= */
// Rules are in js/esign.js. Shown on the lease page (renderAgreement) and, once signed, on the unit page.
//   Sign on this device ─▶ startSigning: terms fingerprint, ui.esign = session (memory only)
//   each party: consent tick + draw (canvas pad) or type their name ─▶ signAs(key)
//   everyone signed ─▶ finishSigning: terms unchanged? ─▶ generateLease(..., session) ─▶ sha256 ─▶ IndexedDB
//     'signed-lease:<tenancy id>' ─▶ tenancy.signedLease (hashes, times, methods) ─▶ audit 'lease_signed' ─▶ download
//   Signed somewhere else ─▶ attachSignedLease(file): the PDF and its hash, the same way
// The signed PDF lives in this browser's IndexedDB, not in the saved data or backups (too large for localStorage):
// the landlord also gets it as a download, and the screen says to keep that copy.
const esignPads={};

function esignTenancy(s){ return s&&s.tenancyId?(data.tenancies||[]).find(t=>t.id===s.tenancyId)||null:null; }
function esignSession(s){ return ui.esign&&s&&ui.esign.sid===s.id?ui.esign.session:null; }
function esignCrypto(){ const c=typeof crypto!=='undefined'?crypto:null; if(!c||!c.subtle) throw esignError('insecure','Signing needs the app opened from its web address (https).'); return c; }

function signedLeaseRowHtml(t){
  const m=t&&t.signedLease; if(!m) return '';
  const who=m.parties&&m.parties.length?' by '+m.parties.map(p=>esc(p.name)).join(', '):'';
  return `<div class="note ok-note" style="margin:8px 0"><b>Signed lease</b> · ${m.source==='attached'?'attached':'signed here'} ${esc(fmtDate(m.completedAt.slice(0,10)))}${who}.
    <button class="small" data-onclick="downloadSignedLease('${esc(t.id)}')">Download signed lease</button>
    <div class="hint" style="margin:4px 0 0">SHA-256 ${esc(m.sha256.slice(0,16))}… · kept in this browser only: keep the downloaded copy too${m.attachmentSha256?' (two PDFs: the lease and its attachment)':''}.</div></div>`;
}
function esignPanelHtml(s){
  const t=esignTenancy(s);
  if(t&&t.signedLease) return `<div class="panel noprint" id="esign"><h2 class="panel-h">Signatures</h2>${signedLeaseRowHtml(t)}
    <p class="hint">Give the tenant a copy of the signed lease within 21 days.</p></div>`;
  const sess=esignSession(s);
  const attach=`<label class="file-btn small">Signed somewhere else? Attach the signed PDF<input type="file" accept="application/pdf,.pdf" style="display:none" data-onchange="attachSignedLease(this.files[0]);this.value=''"></label>`;
  if(!sess) return `<div class="panel noprint" id="esign"><h2 class="panel-h">Sign the lease</h2>
    <p class="hint" style="margin:4px 0 10px">Everyone signs here, on this device: the landlord${(s.agreement||{}).coLandlord?', the co-landlord':''} and each tenant, by drawing a signature or typing their name. LEASE puts the signatures on the official form, adds a signing record as a second PDF, and keeps both with the tenancy. Nothing is sent anywhere.</p>
    <div class="actions" style="flex-wrap:wrap;align-items:center"><button class="primary" data-onclick="startSigning()">Sign on this device</button>${attach}</div></div>`;
  const st=signingStatus(sess);
  const card=p=>p.signedAt
    ?`<div class="es-party done"><div class="t">${esc(p.role)} · ${esc(p.name)}</div><div class="m">Signed ${esc(fmtDT(p.signedAt))} (${p.method==='drawn'?'drawn':'typed'})</div></div>`
    :`<div class="es-party"><div class="t">${esc(p.role)} · ${esc(p.name)}</div>
      <label class="check-row"><input type="checkbox" id="es-consent-${esc(p.key)}" style="width:auto"> ${esc(ESIGN_CONSENT)}</label>
      <div class="field"><label for="es-pad-${esc(p.key)}">Draw your signature</label><canvas class="es-pad" id="es-pad-${esc(p.key)}" data-es-pad="${esc(p.key)}" width="500" height="100" aria-label="Signature pad for ${esc(p.name)}"></canvas>
        <button class="small" data-onclick="clearSignaturePad('${esc(p.key)}')">Clear</button></div>
      <div class="field"><label for="es-typed-${esc(p.key)}">Or type your full name: ${esc(p.name)}</label><input type="text" id="es-typed-${esc(p.key)}" autocomplete="off"></div>
      <button class="primary" data-onclick="signAs('${esc(p.key)}')">Sign as ${esc(p.role.toLowerCase())}</button></div>`;
  return `<div class="panel noprint" id="esign"><h2 class="panel-h">Sign the lease · ${esc(st.label)}</h2>
    <p class="hint" style="margin:4px 0 10px">Generate the lease and read it before signing. Changing any term now means starting again.</p>
    ${sess.parties.map(card).join('')}
    <div class="actions" style="margin-top:10px">${st.complete?`<button class="primary" data-onclick="finishSigning()">Finish: save and download the signed lease</button>`:''}<button data-onclick="cancelSigning()">Cancel signing</button></div></div>`;
}

async function startSigning(){
  const s=cur(); if(!s) return;
  try{
    const parties=signingParties(data.owner,s,leaseTenants(data,s));
    const sess=newSigning(parties, await termsHash(esignCrypto(),data.owner,s,leaseTenants(data,s)), nowISO());
    ui.esign={sid:s.id, session:sess}; render();
    const el=document.getElementById('esign'); if(el&&el.scrollIntoView) el.scrollIntoView();
  }catch(e){ toast(e.message); }
}
function cancelSigning(){ ui.esign=null; render(); }
function clearSignaturePad(key){ const p=esignPads[key]; if(p){ p.ctx.clearRect(0,0,p.canvas.width,p.canvas.height); p.drawn=false; } }
function signAs(key){
  const s=cur(), sess=esignSession(s); if(!sess) return;
  const val=id=>{ const el=document.getElementById(id); return el?el:{}; };
  const typed=String(val('es-typed-'+key).value||'').trim(), pad=esignPads[key];
  const sig={consent:!!val('es-consent-'+key).checked};
  if(typed){ sig.method='typed'; sig.typed=typed; }
  else{ sig.method='drawn'; sig.image=pad&&pad.drawn?pad.canvas.toDataURL('image/png'):null; }
  try{ ui.esign.session=signParty(sess,key,sig,nowISO()); delete esignPads[key]; render(); }
  catch(e){ toast(e.message); }
}
async function esignStoreLease(t,bytes,name,extra){
  const key='signed-lease:'+t.id;
  await idbSet(key,Object.assign({name, bytes},extra?{extra}:{}));
  return key;
}
function esignDownload(bytes,name){
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  const a=document.createElement('a'); a.href=url; a.download=name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
async function finishSigning(){
  const s=cur(), sess=esignSession(s); if(!sess||leaseBusy) return;
  leaseBusy=true;
  try{
    const c=esignCrypto();
    const people=leaseTenants(data,s);
    if(await termsHash(c,data.owner,s,people)!==sess.termsSha256) throw esignError('terms_changed','The lease changed after signing started. Cancel and sign again.');
    const out=await generateLease(data.owner,s,people,sess), at=nowISO(), extraSha=await bytesSha256(c,out.attachment);
    const t=ensureTenancyForScreening(data,s,uid); if(!t) throw esignError('no_tenancy','Enter the rental address first, so the lease can be kept with the tenancy.');
    syncLeaseTenants(data,s,t);
    const nm=leaseFileName(s), name=nm+'.pdf', extra={name:nm+'-attachment.pdf', bytes:out.attachment};
    const key=await esignStoreLease(t,out.form,name,extra);
    t.signedLease=signedLeaseMeta(sess,out.sha,key,at,extraSha);
    if(!s.agreement) s.agreement={}; s.agreement.signedAt=at; s.updatedAt=at;
    logAudit(leaseSignedEvent(t.id,t.signedLease)); save();
    ui.esign=null; render(); esignDownload(out.form,name); esignDownload(extra.bytes,extra.name); toast('Signed lease saved with the tenancy and downloaded');
  }catch(e){ toast(e.message); }
  finally{ leaseBusy=false; }
}
async function attachSignedLease(file){
  const s=cur(); if(!s||!file) return;
  try{
    const c=esignCrypto(); attachedLeaseMeta(file,'','',''); // checks type and size before reading
    const t=ensureTenancyForScreening(data,s,uid); if(!t) throw esignError('no_tenancy','Enter the rental address first, so the lease can be kept with the tenancy.');
    const bytes=await file.arrayBuffer(), at=nowISO();
    const key=await esignStoreLease(t,bytes,file.name||'signed-lease.pdf');
    t.signedLease=attachedLeaseMeta(file,await bytesSha256(c,bytes),key,at);
    logAudit(leaseSignedEvent(t.id,t.signedLease)); save(); ui.esign=null; render(); toast('Signed lease attached to the tenancy');
  }catch(e){ toast(e.message); }
}
async function downloadSignedLease(tid){
  const t=(data.tenancies||[]).find(x=>x.id===tid); if(!t||!t.signedLease) return;
  try{ const rec=await idbGet(t.signedLease.storeKey);
    if(!rec) throw esignError('missing','This browser no longer has the signed PDF. Use the copy you downloaded when it was signed.');
    esignDownload(rec.bytes,rec.name); if(rec.extra) esignDownload(rec.extra.bytes,rec.extra.name); }
  catch(e){ toast(e.message); }
}
// Pointer drawing on each pad. Called after the lease page renders; listeners are attached here (no inline handlers).
function mountSignaturePads(){
  document.querySelectorAll('canvas[data-es-pad]').forEach(cv=>{
    const key=cv.getAttribute('data-es-pad'), ctx=cv.getContext&&cv.getContext('2d'); if(!ctx) return;
    const pad={canvas:cv, ctx, drawn:false}; esignPads[key]=pad;
    ctx.lineWidth=2.5; ctx.lineCap='round'; ctx.lineJoin='round'; ctx.strokeStyle='#1a1a1a';
    let down=false;
    const pt=e=>{ const r=cv.getBoundingClientRect(); return [(e.clientX-r.left)*cv.width/r.width,(e.clientY-r.top)*cv.height/r.height]; };
    cv.addEventListener('pointerdown',e=>{ down=true; cv.setPointerCapture&&cv.setPointerCapture(e.pointerId); const [x,y]=pt(e); ctx.beginPath(); ctx.moveTo(x,y); e.preventDefault(); });
    cv.addEventListener('pointermove',e=>{ if(!down) return; const [x,y]=pt(e); ctx.lineTo(x,y); ctx.stroke(); pad.drawn=true; e.preventDefault(); });
    const up=()=>{ down=false; }; cv.addEventListener('pointerup',up); cv.addEventListener('pointercancel',up); cv.addEventListener('pointerleave',up);
  });
}
