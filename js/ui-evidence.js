/* ======================= UI: AUDIT LOG, CONSENT, EVIDENCE FILE, APPLICANT COPY ======================= */
// Browser glue for js/audit.js (6a), js/consent.js (5f) and js/evidence.js (6b, 6c). Every event written here carries
// ids, types, hashes and counts only: never a name, address, amount or the text of a reason.

/* ---------- audit log: seal after save, verify for Settings, export ---------- */
let auditSealing=null; const AUDIT_UI={status:null, n:-1, text:''};
function logAudit(event){ return appendAudit(data, event, nowISO()); }
// Called by save(). Seals unsealed entries in the background, then saves once more (nothing to seal on that save).
function queueAuditSeal(){
  if(auditSealing) return auditSealing;
  if(storeReadOnly||!data||!auditPending(data.auditLog)||!auditCrypto()) return null;
  const d=data;
  auditSealing=sealAudit(d).then(r=>{ auditSealing=null; if(r&&r.sealed&&d===data) save(); return r; },
    e=>{ auditSealing=null; console.warn('LEASE: audit log not sealed:', e&&e.message); return null; });
  return auditSealing;
}
// Before an export: wait for any running seal, then seal whatever is left, so the head covers every event.
async function sealAuditNow(){
  if(auditSealing) await auditSealing;
  if(storeReadOnly) return null;
  const r=await sealAudit(data); if(r&&r.sealed) save(); return r;
}
async function refreshAuditStatus(){
  if(!storeReadOnly) await sealAuditNow();
  const v=await verifyAudit(data.auditLog); const n=(data.auditLog||[]).length;
  const text=auditStatusText(v,n)+(!v.ok||!v.pending||auditCrypto()?'':' (open LEASE from its web address to seal them)');
  const changed=text!==AUDIT_UI.text; Object.assign(AUDIT_UI,{status:v, n, text});
  if(changed&&ui.view==='settings') render();
  return v;
}
function auditPanelHtml(){
  const n=(data.auditLog||[]).length;
  if(AUDIT_UI.n!==n) setTimeout(()=>{ refreshAuditStatus().catch(()=>{}); },0);
  const v=AUDIT_UI.status, text=AUDIT_UI.n===n&&AUDIT_UI.text?AUDIT_UI.text:'Audit log: '+n+' event'+(n===1?'':'s')+' · checking…';
  const bad=v&&!v.ok&&AUDIT_UI.n===n;
  return `<div id="audit" style="margin-top:12px;border-top:1px solid var(--line);padding-top:10px">
      <h3 style="margin:0 0 4px">Audit log</h3>
      <p id="audit-status" style="margin:0 0 6px${bad?';color:var(--red);font-weight:600':''}">${esc(text)}</p>
      <p class="hint" style="margin:0 0 6px">LEASE records what was done (policy locked, consent received, document read, signals run, values corrected, decision recorded, files exported, retention receipts) with no personal data. Each event is chained to the one before by a SHA-256 hash, so a later change shows as a break. It is tamper-evident, not tamper-proof: the data lives in your browser, which you control. It is included in your encrypted backup.</p>
      <button class="small" data-onclick="exportAuditLog()">Export audit log (JSON)</button></div>`;
}
async function exportAuditLog(){
  logAudit({type:'evidence_exported', ref:'audit_log', format:'audit_json'});
  await sealAuditNow();
  downloadText(auditExportJSON(data.auditLog, nowISO()), 'lease-audit-log-'+todayISO()+'.json');
  toast('Audit log exported'); refreshAuditStatus().catch(()=>{});
}
// Signals run: ruleset version and rule ids fired/passed/abstained. Logged when the result changes.
function auditSignalsRun(s){
  let r; try{ r=riskOf(s); }catch(e){ return null; }
  const x=r.v2?r.rules:evRules(r,RISK_RULE_IDS,RULESET_VERSION), ref='screening:'+s.id;
  const last=[...(data.auditLog||[])].reverse().find(e=>e.type==='signals_run'&&e.ref===ref);
  const stages=r.v2?r.stages:undefined; // B11: the v2 stage versions that ran (ADR-006 6a "stage run (version)")
  if(last&&JSON.stringify([last.ruleset,last.fired,last.passed,last.abstained,last.stages])===JSON.stringify([x.ruleset,x.fired,x.passed,x.abstained,stages])) return null;
  const ev={type:'signals_run', ref, ruleset:x.ruleset, fired:x.fired, passed:x.passed, abstained:x.abstained};
  if(stages) ev.stages=stages;
  return logAudit(ev);
}
// The landlord's decision (text or date) changed: the event says that a reason exists, never what it says.
function setDecision(path,val){
  const s=cur(); if(!s) return;
  setv(path,val);
  const dec=s.decision||{};
  logAudit({type:'decision_recorded', ref:'screening:'+s.id, decisionDate:/^\d{4}-\d{2}-\d{2}$/.test(dec.date||'')?dec.date:null, reasonRecorded:!!String(dec.text||'').trim()});
  save();
}

/* ---------- consent first (5f) ---------- */
function consentUnit(s){ const st=policyState(data,s); return st.unit?unitAddress(st.unit):((s.rental&&s.rental.property)||''); }
function consentPanelHtml(s){
  const st=consentStatus(s);
  const rows=CONSENT_PURPOSES.map(p=>{
    const c=st[p.key];
    const status=c.given?(c.legacy?'Given before per-purpose consent'+(c.date?' · '+fmtDate(c.date):''):'Received '+fmtDate(c.date)+' · '+(CONSENT_HOW[c.how]||c.how))
      :(c.withdrawnAt?'Withdrawn '+fmtDate(c.withdrawnAt):'Not recorded');
    return `<div class="r" style="align-items:flex-start;gap:8px"><label class="consent" style="flex:1;margin:0"><input type="checkbox" id="cp-${p.key}"> <span><b>${esc(p.label)}</b><br><span class="hint">${esc(p.collects)}</span></span></label>
      <div style="text-align:right"><span class="chip ${c.given?'c-recorded':'c-unchecked'}">${esc(status)}</span>${c.given?`<div><button class="link-btn" data-onclick="withdrawConsentUI('${p.key}')">Record withdrawal</button></div>`:''}</div></div>`;
  }).join('');
  return `<div id="consent-panel"><p class="hint" style="margin:0 0 8px">Consent comes first: LEASE reads a document only once the applicant's consent for its purpose is recorded. Give the applicant the form, then record what they agreed to. The form asks for no SIN.</p>
    <div class="actions" style="margin:0 0 8px"><button class="small" data-onclick="downloadConsentForm()">Download consent form (PDF)</button></div>
    <div class="rowlist">${rows}</div>
    <div class="row" style="margin-top:8px"><div class="field"><label for="cp-date">Date received</label><input id="cp-date" type="date" value="${esc(todayISO())}"></div>
      <div class="field"><label for="cp-how">How it was received</label><select id="cp-how">${Object.keys(CONSENT_HOW).map(k=>`<option value="${k}">${esc(CONSENT_HOW[k])}</option>`).join('')}</select></div></div>
    <button class="small primary" data-onclick="recordConsentFromForm()">Record consent received for the ticked purposes</button></div>`;
}
function recordConsentFromForm(){
  const s=cur(); if(!s) return;
  const val=id=>{ const e=document.getElementById(id); return e?e:null; };
  const purposes=CONSENT_PURPOSES.map(p=>p.key).filter(k=>{ const e=val('cp-'+k); return !!(e&&e.checked); });
  const date=(val('cp-date')||{}).value||'', how=(val('cp-how')||{}).value||'';
  try{ recordConsent(data,s,{purposes,date,how},nowISO()); }catch(e){ toast(e.message); return; }
  s.updatedAt=nowISO(); save(); render(); toast('Consent recorded: '+purposes.map(consentLabel).join(', '));
}
function withdrawConsentUI(k){
  const s=cur(); if(!s) return;
  withdrawConsent(data,s,k,nowISO()); s.updatedAt=nowISO(); save(); render(); toast('Withdrawal recorded: '+consentLabel(k)+'. New documents for it will not be read.');
}
function downloadConsentForm(){
  const s=cur(); if(!s) return;
  const J=window.jspdf&&window.jspdf.jsPDF; if(!J){ toast('PDF library did not load (offline?).'); return; }
  const m=consentFormModel({applicant:s.applicant&&s.applicant.name, unit:consentUnit(s), landlord:data.owner&&data.owner.name, today:todayISO()});
  buildConsentPdf(m,J).save('consent-form-'+todayISO()+'.pdf'); toast('Consent form downloaded');
}
function pdfWriter(doc,M,CW,start){
  const INK=[28,43,57], MUT=[107,102,89]; const st={y:start};
  st.t=(s,o)=>{ o=o||{}; const x=o.x||M, w=o.w||(CW-(x-M)), size=o.size||10;
    doc.setFont('helvetica',o.bold?'bold':'normal'); doc.setFontSize(size); doc.setTextColor(...(o.color||INK));
    const ls=doc.splitTextToSize(pdfClean(s),w);
    if(st.y+ls.length*size*1.35>740){ doc.addPage(); st.y=60; }
    doc.text(ls,x,st.y); st.y+=ls.length*size*1.35+(o.gap==null?4:o.gap); };
  st.MUT=MUT; return st;
}
function buildConsentPdf(m,J){
  const doc=new J({unit:'pt',format:'letter'}); const M=54, W=612, CW=W-2*M; const w=pdfWriter(doc,M,CW,60);
  w.t(m.title,{size:15,bold:true,gap:8});
  w.t('Applicant: '+m.applicant,{gap:2}); w.t('Rental unit: '+m.unit,{gap:2}); w.t('Landlord: '+m.landlord,{gap:8});
  w.t(m.intro,{gap:8});
  w.t('I agree that the landlord may collect and use my information for:',{bold:true,gap:4});
  m.purposes.forEach(p=>{ if(w.y>700){ doc.addPage(); w.y=60; } doc.setDrawColor(28,43,57); doc.rect(M,w.y-9,10,10); w.t(p.label,{x:M+18,bold:true,gap:1}); w.t(p.collects,{x:M+18,size:9,color:w.MUT,gap:6}); });
  w.y+=4; m.notes.forEach(n=>w.t(n,{size:9.5,gap:3}));
  w.y+=4; w.t('How long your information is kept',{bold:true,gap:2}); w.t(m.retention,{size:9.5,gap:6});
  w.t('Your rights',{bold:true,gap:2}); m.rights.forEach(r=>w.t('- '+r,{size:9.5,gap:2}));
  w.y+=26; if(w.y>690){ doc.addPage(); w.y=80; }
  const half=(CW-24)/2;
  [[0,1],[2,3]].forEach(([a,b])=>{ doc.setDrawColor(28,43,57); doc.line(M,w.y,M+half,w.y); doc.line(M+half+24,w.y,W-M,w.y);
    doc.setFontSize(8.5); doc.setTextColor(...w.MUT); doc.text(pdfClean(m.signature[a]),M,w.y+11); doc.text(pdfClean(m.signature[b]),M+half+24,w.y+11); w.y+=44; });
  w.t('Prepared with LEASE, a free Ontario landlord toolkit. Form date: '+m.date,{size:8,color:w.MUT});
  return doc;
}

/* ---------- evidence file (6b) and applicant copy (6c) ---------- */
// B11: a screening with a v2 evidence file exports it (version 2: documents, fields, comparisons, assessment, band
// basis, versions, the run's own audit chain) with the sections every screen shows taken from the app: header,
// completeness (the app's count), signals (v2 fired + earlier checks), rules line, the landlord's decision, footer.
function evidenceModelFor(s,at){
  const risk=riskOf(s);
  const base=evidenceFileModel({ref:String(s.id).toUpperCase(), applicant:(s.applicant&&s.applicant.name)||'', unit:consentUnit(s),
    policyVersion:s.policyVersion!=null?s.policyVersion:null, generatedAt:at||nowISO(), evaluation:evaluate(s), risk,
    decision:s.decision, auditHead:auditHead(data.auditLog), auditEvents:(data.auditLog||[]).length});
  if(!risk.v2) return base;
  const v2=pipelineEvidence(s), out={};
  for(const k of Object.keys(v2)) out[k]=v2[k];
  return Object.assign(out, {header:base.header, disclaimer:base.disclaimer, completeness:base.completeness, signals:base.signals,
    rules:Object.assign({}, risk.rules, {line:risk.rules.line}), decision:base.decision, footer:base.footer});
}
async function logEvidenceExport(s,format){ logAudit({type:'evidence_exported', ref:'screening:'+s.id, format}); await sealAuditNow(); }
function evidenceSlug(s){ return ((s.applicant&&s.applicant.name)||'applicant').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''); }
async function downloadEvidenceJson(){
  const s=cur(); if(!s) return;
  await logEvidenceExport(s,'json');
  downloadText(JSON.stringify(evidenceModelFor(s),null,2), 'evidence-file-'+evidenceSlug(s)+'-'+todayISO()+'.json');
  toast('Evidence file (JSON) downloaded');
}
function applicantCopyFor(s){ return applicantCopyModel(evidenceModelFor(s),{landlord:data.owner&&data.owner.name, today:todayISO()}); }
async function applicantCopyTextFor(s){ await logEvidenceExport(s,'applicant_text'); return applicantCopyText(applicantCopyFor(s)); }
async function copyApplicantCopy(){
  const s=cur(); if(!s) return;
  const text=await applicantCopyTextFor(s); ui.applicantCopyText=text; render();
  try{ await navigator.clipboard.writeText(text); toast('Points to clarify copied. Paste them into an email to the applicant.'); }
  catch(e){ toast('Select the text below and copy it.'); }
}
async function downloadApplicantCopyPdf(){
  const s=cur(); if(!s) return;
  const J=window.jspdf&&window.jspdf.jsPDF; if(!J){ toast('PDF library did not load (offline?). Use "Copy as text" instead.'); return; }
  await logEvidenceExport(s,'applicant_pdf');
  buildApplicantCopyPdf(applicantCopyFor(s),J).save('points-to-clarify-'+todayISO()+'.pdf'); toast('Points to clarify downloaded');
}
function buildApplicantCopyPdf(m,J){
  const doc=new J({unit:'pt',format:'letter'}); const M=54, CW=612-2*M; const w=pdfWriter(doc,M,CW,64);
  w.t(m.title,{size:16,bold:true,gap:6});
  [m.unit?'Rental: '+m.unit:'', m.applicant?'Applicant: '+m.applicant:'', m.date?'Date: '+m.date:''].filter(Boolean).forEach(x=>w.t(x,{color:w.MUT,gap:2}));
  w.y+=6; w.t(m.intro,{gap:8});
  if(m.items.length) m.items.forEach((x,i)=>w.t((i+1)+'. '+x,{gap:4})); else w.t('There is nothing to clarify at the moment.',{gap:4});
  w.y+=6; m.closing.forEach(x=>w.t(x,{size:9.5,color:w.MUT,gap:2}));
  if(m.landlord){ w.y+=6; w.t(m.landlord,{bold:true}); }
  return doc;
}
function evidenceSignalsHtml(ef){
  const tag=x=>x.earlierCheck?'earlier check':x.observe?'observe mode':'';
  const sig=ef.signals.map(x=>`<div class="r" style="align-items:flex-start"><div><div class="t">${esc(x.title)}</div>${x.evidence?`<div class="m">${esc(x.evidence)}</div>`:''}${x.source?`<div class="m">Source: ${x.source.url?`<a href="${esc(x.source.url)}" target="_blank" rel="noopener noreferrer">${esc(x.source.label)} ↗</a>`:esc(x.source.label)}</div>`:''}<div class="m"><b>Question:</b> ${esc(x.question)}</div></div>${tag(x)?`<span class="badge">${tag(x)}</span>`:''}</div>`).join('');
  const nObs=ef.signals.filter(x=>x.observe).length;
  const col=ef.completeness.toCollect.map(x=>`<div class="r" style="align-items:flex-start"><div><div class="t">${esc(x.title)}</div>${x.evidence?`<div class="m">${esc(x.evidence)}</div>`:''}<div class="m"><b>Question:</b> ${esc(x.question)}</div></div><span class="badge">to collect</span></div>`).join('');
  return `<h3 style="margin-top:18px">Signals to review</h3>
    ${sig?`<div class="rowlist">${sig}</div>`:'<p>No signal fired.</p>'}${col?`<p class="hint" style="margin:8px 0 4px">Still to collect:</p><div class="rowlist">${col}</div>`:''}
    ${nObs?`<p class="hint" style="margin:8px 0 0">Signals marked "observe mode" come from new checks: they are listed for review but count 0 points until the check has been shown to be reliable on real documents.</p>`:''}
    <p class="hint" style="margin:8px 0 0">${esc(ef.rules.line)} Rules ${esc(ef.rules.ruleset)}.</p>`;
}
