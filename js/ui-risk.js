/* ======================= UI: DOCUMENT RISK CARD ======================= */
const RISK_LABEL={low:'Low risk', medium:'Medium risk', high:'High risk'}, RISK_CHIP={low:'c-clear', medium:'c-review', high:'c-concern'};
function riskHelpers(s){ return {nameMatch, orgSame, today:todayISO(), sourceVerified:isSourceVerified(s)}; }
// B11: a screening with a v2 evidence file takes its document check from it (js/ui-pipeline.js pipelineRisk).
function riskOf(s){ return (typeof hasPipeline==='function'&&hasPipeline(s))?pipelineRisk(s):assessRisk(s, riskHelpers(s)); }
// For the retention minimal record: rule ids only, no evidence text (ADR-005 5h).
function riskSignalIds(s){
  let r; try{ r=riskOf(s); }catch(e){ return {ruleset:RISK_VERSION, fired:[], passed:[]}; }
  if(r.v2) return {ruleset:r.rules.ruleset, fired:r.rules.fired, passed:r.rules.passed};
  const fired=[...new Set(r.signals.map(x=>x.id))];
  return {ruleset:r.version, fired, passed:r.band==='none'?[]:RISK_RULE_IDS.filter(id=>!fired.includes(id))};
}
function riskCardHtml(s){
  const r=riskOf(s); if(r.v2) return pipelineCardHtml(s,r);
  if(r.band==='none') return '';
  const todo=(r.completeness||[]).map(x=>`<div class="r" style="align-items:flex-start"><div><div class="t">${esc(x.title)}</div>${x.evidence?`<div class="m">${esc(x.evidence)}</div>`:''}</div><span class="badge">to collect</span></div>`).join('');
  const items=r.signals.map(x=>`<div class="r" style="align-items:flex-start"><div><div class="t">${esc(x.title)}</div>${x.evidence?`<div class="m">${esc(x.evidence)}</div>`:''}${x.source?`<div class="m">Source: ${x.source.url?`<a href="${esc(x.source.url)}" target="_blank" rel="noopener noreferrer">${esc(x.source.label)} ↗</a>`:esc(x.source.label)}</div>`:''}</div><span class="badge">${x.points} pt${x.points===1?'':'s'}</span></div>`).join('');
  return `<div class="panel" id="risk-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><div class="sec-no">Things to verify in the documents</div><span class="chip ${RISK_CHIP[r.band]}">${RISK_LABEL[r.band]} · ${r.score} pt${r.score===1?'':'s'}</span></div>
    <p class="hint" style="margin:6px 0 8px">${esc(r.summary)}</p>${items?`<div class="rowlist">${items}</div>`:''}${todo?`<p class="hint" style="margin:8px 0 4px">Still to collect (no points):</p><div class="rowlist">${todo}</div>`:''}
    <p class="hint" style="margin:8px 0 0">Checked on this device with the same rules for every applicant (rules ${esc(r.version)}: under 3 points low, 3 to 7 medium, 8 or more high). Give the applicant a chance to explain before deciding.</p>${typeof legacyCheckNoteHtml==='function'?legacyCheckNoteHtml(s):''}</div>`;
}

/* ---------- realtor details + summary PDF ---------- */
function agentOf(){ return (data.settings&&data.settings.agent)||{}; }
function agentPanelHtml(){
  const a=agentOf(); const f=(k,l,t)=>`<div class="field"><label for="ag-${k}">${l}</label><input id="ag-${k}" type="${t||'text'}" value="${esc(a[k]||'')}" onchange="setAgent('${k}',this.value)"></div>`;
  const filled=Object.values(a).some(v=>v);
  return `<details class="panel"${filled?' open':''}>
    <summary class="panel-sum"><span class="panel-h">For realtors</span> <span class="hint">· optional one-page summary for a landlord client</span></summary>
    <p class="hint" style="margin:8px 0">Your name, registration and brokerage go on the summary, as RECO requires.</p>
    ${f('name','Your name')}${f('reco','RECO registration number')}${f('brokerage','Brokerage name')}<div class="row">${f('phone','Phone','tel')}${f('email','Email','email')}</div></details>`;
}
function setAgent(k,v){ if(!data.settings) data.settings={}; data.settings.agent=Object.assign({},agentOf(),{[k]:String(v).trim().slice(0,120)}); save(); }
function realtorInput(s){
  const e=evaluate(s);
  const checks=DIMS.filter(d=>d.req||dimStatus(s,d.key)!=='unchecked').map(d=>({name:d.name, status:STATUS_LABEL[dimStatus(s,d.key)]||dimStatus(s,d.key)}));
  return {applicantName:s.applicant.name, property:s.rental.property, evidence:evidenceText(e), today:todayISO(), checks, risk:riskOf(s), agent:agentOf(),
    ruleset:RULESET_VERSION, policyVersion:s.policyVersion!=null?s.policyVersion:null, signalsDisclaimer:EVIDENCE_DISCLAIMER};
}
function downloadRealtorPdf(){
  const s=cur(); if(!s) return; let m;
  try{ m=realtorSummary(realtorInput(s)); }catch(e){ toast(e.message); if(e.code==='agent_required') go('settings',{ownerTab:'edit'}); return; }
  const J=window.jspdf&&window.jspdf.jsPDF; if(!J){ toast('PDF library did not load (offline?).'); return; }
  const nm=(s.applicant.name||'applicant').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  logAudit({type:'evidence_exported', ref:'screening:'+s.id, format:'realtor_pdf'}); save();
  buildRealtorPdf(m,J).save('summary-'+nm+'-'+todayISO()+'.pdf'); toast('Summary PDF downloaded');
}
