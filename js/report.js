/* ======================= REPORT MODEL: THE EVIDENCE FILE (ADR-006 6b) ======================= */
// m.ef is the evidence file (js/evidence.js): header, disclaimer, completeness, signals with questions, rules line,
// the landlord's decision, audit head. The rest of the model is the supporting detail shown after it.
function reportModel(s){
  const e=evaluate(s); const at=nowISO();
  const cs=consentStatus(s);
  return {
    risk:riskOf(s), ef:evidenceModelFor(s,at),
    id:s.id.toUpperCase(), generatedAt:at, applicant:s.applicant, rental:s.rental, criteria:s.criteria,
    evidence:{complete:e.complete, total:e.total, missing:e.missing, flags:e.flags, docSignals:e.docSignals, signalsToReview:e.signalsToReview, text:evidenceText(e)},
    decision:{text:[(s.decision&&DECISION_LABEL[s.decision.choice])||'', String((s.decision&&s.decision.text)||'').trim()].filter(Boolean).join(': '), date:(s.decision&&s.decision.date)||''},
    dims:DIMS.map(d=>{ const ck=s.checks[d.key]||{}; const st=dimStatus(s,d.key); let detail='';
      if(d.key==='credit') detail = creditFactLine(s);
      if(d.key==='income'){ if(!incomeAllowed(s)) detail='Not recorded: criteria were locked without references and rental history.'; else if(st==='recorded') detail=`Monthly income ${money(s.income.monthly)}`+(s.income.basis?` (${s.income.basis})`:'')+'. Recorded as evidence; not compared with the rent.'; }
      const src = d.key==='credit' ? (ck.source||'') : (ck.source||'');
      return {key:d.key, short:d.short, name:d.name, status:st, label:dimLabel(s,d.key), tone:dimTone(s,d.key), source:src, date:ck.date||'', note:[detail, ck.note].filter(Boolean).join(' ').trim(), reason:ck.mark==='fail'&&ck.reason?'Landlord\'s reason: '+ck.reason:'', awaitingConsent:!consentOK(s,d)};
    }),
    consents:CONSENT_PURPOSES.map(p=>{ const c=cs[p.key]; return {label:p.label, given:!!c.given, at:c.date||null, how:c.how?(CONSENT_HOW[c.how]||''):(c.legacy?'before per-purpose consent':'')}; })
      .concat(s.consents&&s.consents.police&&s.consents.police.given?[{label:CONSENTS.police, given:true, at:s.consents.police.at, how:''}]:[]),
    applicantResponse:s.applicantResponse, docCheck:s.docCheck||null, sourceVerified:s.sourceVerified||{method:'',date:'',steps:[]},
    ltbAuto:s.ltbAuto||null, ltbRec:ltbRecommendation(s.ltbAuto||null), prelim:prelimSummary(s),
    docs:(s.docs&&s.docs.length)?{list:s.docs.map(d=>({type:DOC_TYPES[d.type],fileName:d.fileName,method:d.method,score:docScore(s,d),summary:docSummary(s,d),auth:d.auth?d.auth.tier:''})),checks:docChecks(s),confirm:s.docConfirm||{},manual:manualSummary(s)}:null,
    attestation:s.attestation||{given:false,at:null}, verified:isSourceVerified(s),
    stepsDone:((s.sourceVerified&&s.sourceVerified.steps)||[]).filter(Boolean).length, stepsTotal:LIVE_STEPS.length
  };
}
function renderReport(el){
  const s=cur(); const m=reportModel(s);
  const ef=m.ef, H=ef.header;
  el.innerHTML=`<div class="actions noprint"><button data-onclick="ui.view='edit';render()">← Back to screening</button><button class="primary" data-onclick="downloadPdf()">Download PDF</button><button data-onclick="downloadEvidenceJson()">Download JSON</button><button data-onclick="window.print()">Print</button></div>
  <div class="panel">
    <div class="sec-no">Evidence file · Ref ${esc(H.ref)}</div>
    <h2 style="font-size:26px;margin:2px 0 4px">${esc(m.applicant.name||'Unnamed applicant')}</h2>
    <div class="hint">${esc(H.unit||m.rental.property||'')} ${m.rental.rent?'· '+money(m.rental.rent)+'/month':''} · ${H.policyVersion!=null?'Unit policy v'+esc(H.policyVersion)+' · ':''}Rules ${esc(H.ruleset)} · Generated ${esc(fmtDT(H.generatedAt))}</div>
    <div class="note" style="margin:10px 0 0"><b>${esc(ef.disclaimer)}</b></div>
    ${m.evidence.missing.length?'<span class="stamp">DRAFT · EVIDENCE INCOMPLETE</span>':''}
    <div class="tiles">${m.dims.map(d=>`<div class="tile c-${d.tone}">${d.short}<small>${d.label}</small></div>`).join('')}</div>
    <div class="outcome o-evidence"><div style="font-size:12px;color:var(--muted)">Evidence status. LEASE does not decide; the landlord does.</div>
      <div style="font-family:var(--sans);font-size:22px;font-weight:600">${esc(m.evidence.text)}</div>
      ${m.evidence.missing.length?`<p style="margin:6px 0 0">Still needed: ${m.evidence.missing.map(esc).join(', ')}</p>`:''}
      ${m.evidence.flags.length?`<p style="margin:6px 0 0">To review: ${m.evidence.flags.map(esc).join(', ')}</p>`:''}
      ${m.evidence.docSignals?`<p style="margin:6px 0 0">${m.evidence.docSignals} point${m.evidence.docSignals===1?'':'s'} to verify in the documents (see Signals to review below).</p>`:''}</div>
    ${evidenceSignalsHtml(ef)}
    <h3 style="margin-top:18px">Landlord's decision and reason</h3>
    <p class="hint" style="margin:0 0 4px">${esc(ef.decision.note)}</p>
    <p>${m.decision.text?esc(m.decision.text)+(m.decision.date?` <span class="hint">(${esc(fmtDate(m.decision.date))})</span>`:''):'<i>Not recorded yet.</i>'}</p>
    <div class="noprint" style="margin-top:14px;border-top:1px solid var(--line);padding-top:10px"><div class="sec-no">For the applicant</div>
      <p class="hint" style="margin:4px 0 6px">"Points to clarify": the questions above and anything still missing, in neutral words, with no points or ratings. Give the applicant a chance to respond before you decide.</p>
      <div class="actions" style="margin:0"><button class="small" data-onclick="downloadApplicantCopyPdf()">Points to clarify (PDF)</button><button class="small" data-onclick="copyApplicantCopy()">Copy as text</button></div>
      ${ui.applicantCopyText?`<textarea rows="8" readonly style="width:100%;margin-top:8px" aria-label="Points to clarify">${esc(ui.applicantCopyText)}</textarea>`:''}</div>
    <h2 style="margin-top:22px;font-size:20px">Supporting detail</h2>
    <h3 style="margin-top:18px">Criteria</h3>
    <p>${m.criteria.lockedAt?`Locked ${esc(fmtDT(m.criteria.lockedAt))} | Stated minimum credit score ${esc(m.criteria.minCredit)} (a preference, recorded next to the score) | References and rental history: ${m.criteria.refRequired!==false?'Required':'Not required'}`:'Not locked.'}</p>
    <h3 style="margin-top:18px">Checks</h3>
    <div class="tablewrap"><table><thead><tr><th>Dimension</th><th>Result</th><th>Source and date</th><th>Details</th></tr></thead><tbody>
      ${m.dims.map(d=>`<tr><td>${esc(d.name)}</td><td>${chip(d.tone,d.label)}</td><td>${esc(d.source||'-')}<br><span class="hint">${esc(d.date?fmtDate(d.date):'')}</span></td><td>${[esc(d.reason),d.awaitingConsent?'<i>Consent not given</i>':esc(d.note||'')].filter(Boolean).join('<br>')}</td></tr>`).join('')}
    </tbody></table></div>
    ${m.ltbAuto?`<h3 style="margin-top:18px">LTB open-data check</h3>
      <p><span class="chip ${m.ltbAuto.flagged?'c-concern':'c-clear'}">${m.ltbAuto.flagged?'Flagged':'No adverse match'}</span> <span class="hint">${esc(fmtDT(m.ltbAuto.ranAt))}</span></p><p>${esc(m.ltbAuto.summary)}</p>
      ${m.ltbAuto.matches.length?`<div class="tablewrap"><table><thead><tr><th>File</th><th>Application</th><th>Date</th><th>Match</th></tr></thead><tbody>${m.ltbAuto.matches.slice(0,10).map(x=>`<tr><td>${esc(x.file)}</td><td>${esc(x.appType)}</td><td>${esc(x.date)}</td><td>${esc(ltbMatchLabel(x))}</td></tr>`).join('')}</tbody></table></div>`:''}
      ${m.ltbAuto.flagged&&m.ltbRec?`<div class="note"><b>${m.ltbRec.title}</b><ol style="margin:4px 0 0;padding-left:18px">${m.ltbRec.steps.map(x=>`<li>${esc(x)}</li>`).join('')}</ol></div>`:''}`:''}
    ${(m.docCheck||m.sourceVerified.method||m.attestation.given)?`<h3 style="margin-top:18px">Credit report authenticity</h3>
      ${m.docCheck?`<p><span class="chip ${TIER_CLASS[m.docCheck.tier]}">${TIER_LABEL[m.docCheck.tier]}</span> <span class="hint">${esc(m.docCheck.fileName)} · SHA-256 ${esc((m.docCheck.sha256||'').slice(0,16))} · ${esc(fmtDT(m.docCheck.checkedAt))}</span></p>${findingsHtml(m.docCheck.findings.filter(x=>x.level!=='info'))}`:''}
      <p>${esc(attestLine(m))}</p>
      <p>${esc(verifyLine(m))}</p>
      <p class="hint">Automated checks for signs of editing. They are not proof of authenticity.</p>`:''}
    ${m.prelim?`<h3 style="margin-top:18px">Employment: preliminary verification</h3>
      <p><span class="chip ${m.prelim.result==='pass'?'c-clear':m.prelim.result==='fail'?'c-concern':'c-review'}">${({pass:'Preliminary pass',fail:'Documents disagree',inconclusive:'Inconclusive: employer email recommended'})[m.prelim.result]}</span> <b>${m.prelim.score}/100</b> <span class="hint">${esc(m.prelim.employer||'')} · ${esc(fmtDT(m.prelim.at))} · web search: ${esc(m.prelim.provider||'none')}</span></p>
      ${m.prelim.signals.map(c=>`<span style="display:block">${c.st==='ok'?'✓':c.st==='bad'?'✕':c.st==='warn'?'!':'○'} ${esc(c.txt)}</span>`).join('')}
      <p class="hint">Based on payslip data and public web results about the employer. Not confirmed with the employer unless stated in the Employment check above.</p>`:''}
    ${m.docs?`<h3 style="margin-top:18px">Documents read automatically</h3>
      <div class="tablewrap"><table><thead><tr><th>Document</th><th>Key details read</th></tr></thead><tbody>${m.docs.list.map(x=>`<tr><td>${esc(x.type)}<br><span class="hint">${esc(x.fileName)}${x.method==='ocr'?' · '+(x.ocrLabel||'OCR'):''}</span></td><td>${esc(x.summary||'-')}</td></tr>`).join('')}</tbody></table></div>
      <p style="margin-top:8px">${m.docs.checks.map(c=>`<span style="display:block">${c.lvl==='ok'?'✓':c.lvl==='bad'?'✕':c.lvl==='warn'?'!':'i'} ${esc(c.txt)}</span>`).join('')}</p>
      ${m.docs.manual.length?`<div class="note"><b>Manual verification and overrides</b>${m.docs.manual.map(x=>`<div>${esc(x.section)}: ${esc(x.state)}</div>`).join('')}</div>`:''}<p class="hint">Read by software from files the applicant supplied. ID photo compared by owner: ${m.docs.confirm.idPhoto?'yes':'no'}. Employer confirmed directly: ${m.docs.confirm.employer?'yes':'no'}. Not proof of authenticity.</p>`:''}
    <h3 style="margin-top:18px">Consents</h3>
    <div class="tablewrap"><table><tbody>${m.consents.map(c=>`<tr><td>${esc(c.label)}</td><td>${c.given?'Given'+(c.at?' '+esc(fmtDate(c.at)):'')+(c.how?' · '+esc(c.how):''):'Not recorded'}</td></tr>`).join('')}</tbody></table></div>
    ${m.applicantResponse?`<h3 style="margin-top:18px">Applicant's response</h3><p>${esc(m.applicantResponse)}</p>`:''}
    <div class="note" style="margin-top:16px">Evidence gathered against the criteria locked before screening began, applied the same way to every applicant. LEASE does not decide and sets no income threshold; the decision above is the landlord's own. Contains personal information; keep securely and delete when no longer needed. Not legal advice.</div>
    <p class="hint" style="margin-top:10px;word-break:break-all">${ef.footer.auditHead?esc(ef.footer.note)+' '+esc(ef.footer.auditHead)+' ('+esc(ef.footer.auditEvents)+' events)':'Audit log: tamper-evident, not tamper-proof. No sealed events yet.'}</p>
  </div>`;
}

/* ======================= PDF ======================= */
function pdfClean(s){ return String(s==null?'':s).replace(/[—–]/g,'-').replace(/[“”]/g,'"').replace(/[‘’]/g,"'").replace(/≥/g,'>=').replace(/·/g,'|').replace(/[\x00-\x09\x0B-\x1F\x7F]/g,''); }  // other scripts are drawn by js/pdf-unicode.js
function buildPdf(m, JsPDF){
  const doc=new JsPDF({unit:'pt',format:'letter'}); const W=612,H=792,M=44,CW=W-2*M; let y=0;
  const INK=[28,43,57], MUT=[107,102,89], LINE=[201,194,179];
  const COL={clear:[63,107,84],concern:[154,51,36],unchecked:[138,133,118],na:[154,138,102],review:[184,134,63],recorded:[28,43,57],good:[63,107,84],bad:[154,51,36],warn:[184,134,63],muted:[138,133,118]};
  const need=h=>{ if(y+h>H-56){ doc.addPage(); y=M; } };
  const newPage=()=>{ doc.addPage(); y=M; };
  function txt(str,o){ o=o||{}; const size=o.size||10, lh=o.lh||1.35, x=o.x==null?M:o.x, w=o.w||CW;
    doc.setFont(o.font||'helvetica',o.bold?'bold':'normal'); doc.setFontSize(size); doc.setTextColor.apply(doc,o.color||INK);
    const lines=doc.splitTextToSize(pdfClean(str),w);
    lines.forEach(l=>{ need(size*lh); doc.text(l,x,y+size); y+=size*lh; }); y+=o.gap||0; return lines.length; }
  function section(t,num){ need(40); y+=10;
    if(num){ doc.setFont('helvetica','normal'); doc.setFontSize(8); doc.setTextColor.apply(doc,MUT); doc.text(pdfClean('§'+num),M,y+12); }
    txt(t,{size:12,bold:true,font:'times',x:num?M+20:M,w:num?CW-20:CW});
    doc.setDrawColor.apply(doc,LINE); doc.setLineWidth(0.8); doc.line(M,y,W-M,y); y+=8; }
  function pageLabel(label){ doc.setFont('helvetica','bold'); doc.setFontSize(7); doc.setTextColor.apply(doc,MUT);
    doc.text(pdfClean(label),W-M,M-6,{align:'right'}); }

  // ── PAGE 1: Evidence summary (sections 1–4) ────────────────────────────────────────
  // §1 header band
  doc.setFillColor.apply(doc,INK); doc.rect(0,0,W,84,'F');
  doc.setTextColor(248,245,239); doc.setFont('times','bold'); doc.setFontSize(22); doc.text('LEASE — Evidence file',M,40);
  const EH=m.ef.header;
  doc.setFont('helvetica','normal'); doc.setFontSize(9); doc.text(pdfClean('Ref '+m.id+' | '+(EH.policyVersion!=null?'Unit policy v'+EH.policyVersion+' | ':'')+'Rules '+EH.ruleset+' | Generated '+fmtDT(m.generatedAt)),M,60);
  if(m.evidence.missing.length){ doc.setTextColor(217,183,122); doc.setFont('helvetica','bold'); doc.setFontSize(10); doc.text('DRAFT - EVIDENCE INCOMPLETE',W-M-170,40); }
  y=102;
  // §1 applicant block
  txt(m.applicant.name||'Unnamed applicant',{size:17,bold:true,font:'times'});
  txt([m.rental.property, m.rental.rent?money(m.rental.rent)+' per month':'', m.rental.moveIn?'Move-in '+fmtDate(m.rental.moveIn):''].filter(Boolean).join('  |  '),{size:10,color:MUT});
  if(EH.unit&&EH.unit!==m.rental.property) txt('Unit: '+EH.unit,{size:10,color:MUT});
  txt([m.applicant.email,m.applicant.phone,m.applicant.address].filter(Boolean).join('  |  '),{size:9,color:MUT,gap:4});
  txt(m.ef.disclaimer,{size:10,bold:true,gap:8});
  // §1 scorecard tiles
  const n=m.dims.length, gap=4, tw=(CW-gap*(n-1))/n; need(48);
  m.dims.forEach((d,i)=>{ const x=M+i*(tw+gap); const c=COL[d.tone]; doc.setFillColor.apply(doc,c); doc.roundedRect(x,y,tw,40,3,3,'F');
    doc.setTextColor(255,255,255); doc.setFont('helvetica','bold'); doc.setFontSize(8); doc.text(pdfClean(d.short),x+tw/2,y+17,{align:'center'});
    doc.setFont('helvetica','normal'); doc.setFontSize(6.5); doc.text(pdfClean(d.label),x+tw/2,y+30,{align:'center'}); });
  y+=52;
  // §1 evidence status box (ADR-005 5a: no outcome)
  const lines=[]; const ow=CW-30;
  if(m.evidence.missing.length) lines.push('Still needed: '+m.evidence.missing.join(', '));
  if(m.evidence.flags.length) lines.push('To review: '+m.evidence.flags.join(', '));
  if(m.evidence.docSignals) lines.push(m.evidence.docSignals+' point'+(m.evidence.docSignals===1?'':'s')+' to verify in the documents (page 2).');
  doc.setFont('helvetica','normal'); doc.setFontSize(9.5);
  const wrapped=lines.map(l=>doc.splitTextToSize(pdfClean(l),ow)); const nl=wrapped.reduce((a,b)=>a+b.length,0);
  const bh=44+nl*13; need(bh+6);
  doc.setFillColor(236,233,225); doc.rect(M,y,CW,bh,'F'); doc.setFillColor.apply(doc,INK); doc.rect(M,y,6,bh,'F');
  doc.setFont('helvetica','normal'); doc.setFontSize(8); doc.setTextColor.apply(doc,MUT);
  doc.text(pdfClean('EVIDENCE STATUS - LEASE DOES NOT DECIDE; THE LANDLORD DOES'),M+18,y+16);
  doc.setFont('times','bold'); doc.setFontSize(18); doc.setTextColor.apply(doc,INK); doc.text(pdfClean(m.evidence.text),M+18,y+36);
  let ty=y+52; doc.setFont('helvetica','normal'); doc.setFontSize(9.5); doc.setTextColor.apply(doc,INK);
  wrapped.forEach(ls=>ls.forEach(l=>{ doc.text(l,M+18,ty); ty+=13; }));
  y+=bh+8;
  // fired signals with evidence and a question each; one-line rules summary (ADR-006 6b)
  txt('Signals to review',{size:11,bold:true,font:'times',gap:2});
  if(!m.ef.signals.length) txt('No signal fired.',{size:9.5,color:MUT});
  m.ef.signals.forEach(x=>{ txt(x.title,{size:9.5,bold:true,gap:0}); if(x.evidence) txt(x.evidence,{size:8.5,color:MUT,gap:0}); if(x.source) txt('Source: '+x.source.label+(x.source.url?' '+x.source.url:''),{size:8,color:MUT,gap:0}); txt('Question: '+x.question,{size:9,gap:4}); });
  m.ef.completeness.toCollect.forEach(x=>{ txt('[TO COLLECT] '+x.title,{size:9.5,bold:true,gap:0}); txt('Question: '+x.question,{size:9,gap:4}); });
  txt(m.ef.rules.line+' Rules '+m.ef.rules.ruleset+'.',{size:8.5,color:MUT,gap:6});
  // landlord's own decision, labelled as theirs
  txt("Landlord's decision and reason (recorded by the landlord, not by LEASE)",{size:9,bold:true,color:MUT,gap:1});
  txt(m.decision.text?(m.decision.text+(m.decision.date?' ('+fmtDate(m.decision.date)+')':'')):'Not recorded yet.',{size:10,color:m.decision.text?INK:MUT,gap:4});
  // §2 criteria
  section('Criteria','2');
  txt(m.criteria.lockedAt?('Locked '+fmtDT(m.criteria.lockedAt)+' before any check was recorded. Stated minimum credit score '+m.criteria.minCredit+' (a preference, recorded next to the score). References and rental history: '+(m.criteria.refRequired!==false?'required':'not required')+'.'):'Criteria were not locked.',{size:10});
  // §3 checks table
  section('Checks','3');
  const colW=[142,66,117,CW-345];
  const cols=[M,M+150,M+222,M+345];
  need(20); doc.setFont('helvetica','bold'); doc.setFontSize(7.5); doc.setTextColor.apply(doc,MUT);
  ['DIMENSION','RESULT','SOURCE / DATE','DETAILS'].forEach((h,i)=>doc.text(h,cols[i],y+8)); y+=14;
  m.dims.forEach(d=>{
    doc.setFont('helvetica','normal'); doc.setFontSize(8.5);
    const a=doc.splitTextToSize(pdfClean(d.name),colW[0]);
    const b=doc.splitTextToSize(pdfClean([d.source||'-', d.date?fmtDate(d.date):''].filter(Boolean).join('\n')),colW[2]);
    const c=doc.splitTextToSize(pdfClean([d.reason,d.awaitingConsent?'Consent not given':d.note].filter(Boolean).join('\n')),colW[3]);
    const rows=Math.max(a.length,b.length,c.length,2); const rh=rows*11+8; need(rh);
    doc.setTextColor.apply(doc,INK); doc.setFont('helvetica','bold'); doc.text(a,cols[0],y+9); doc.setFont('helvetica','normal');
    const st=d.label; const cwid=doc.getTextWidth(st)+12;
    doc.setFillColor.apply(doc,COL[d.tone]); doc.roundedRect(cols[1],y+1,Math.max(cwid,50),12,6,6,'F');
    doc.setTextColor(255,255,255); doc.setFont('helvetica','bold'); doc.setFontSize(7.5); doc.text(pdfClean(st),cols[1]+Math.max(cwid,50)/2,y+9.5,{align:'center'});
    doc.setFont('helvetica','normal'); doc.setFontSize(8.5); doc.setTextColor.apply(doc,INK); doc.text(b,cols[2],y+9); doc.text(c,cols[3],y+9);
    y+=rh; doc.setDrawColor.apply(doc,LINE); doc.setLineWidth(0.5); doc.line(M,y-3,W-M,y-3);
  });
  // §4 LTB open data
  if(m.ltbAuto){
    section('LTB Open-Data Check','4');
    txt((m.ltbAuto.flagged?'Flagged: ':'No adverse match: ')+m.ltbAuto.summary,{size:9.5,bold:true,color:m.ltbAuto.flagged?COL.bad:COL.good,gap:3});
    m.ltbAuto.matches.slice(0,10).forEach(x=>txt('File '+x.file+' | '+x.appType+' | '+x.date+' | '+ltbMatchLabel(x).replace(/^Name/,'name'),{size:9}));
    if(m.ltbAuto.flagged&&m.ltbRec){ txt(m.ltbRec.title+':',{size:9.5,bold:true}); m.ltbRec.steps.forEach(x=>txt('- '+x,{size:9})); }
  }

  // ── PAGE 2: Details (sections 5–10) ───────────────────────────────────────
  newPage(); pageLabel('Page 2 — Details');
  // §5 credit authenticity
  if(m.docCheck || m.sourceVerified.method || m.attestation.given){
    section('Credit Report Authenticity','5');
    if(m.docCheck){
      const TC={clean:COL.good,warn:COL.warn,high:COL.bad,unassessable:COL.muted};
      txt('Result: '+TIER_LABEL[m.docCheck.tier],{size:10.5,bold:true,color:TC[m.docCheck.tier]});
      txt('File: '+m.docCheck.fileName+'  |  SHA-256: '+(m.docCheck.sha256||'').slice(0,16)+'  |  Checked '+fmtDT(m.docCheck.checkedAt),{size:8.5,color:MUT,gap:3});
      m.docCheck.findings.filter(x=>x.level!=='info').forEach(x=>txt('['+LEVEL_LABEL[x.level]+'] '+x.title+'. '+x.detail,{size:9,color:x.level==='high'?COL.bad:INK}));
    }
    txt(attestLine(m),{size:9.5});
    txt(verifyLine(m),{size:9.5,bold:true});
    txt('Automated checks for signs of editing. They are not proof of authenticity.',{size:8.5,color:MUT});
  } else {
    section('Credit Report Authenticity','5');
    txt('No authenticity check run.',{size:9.5,color:MUT});
  }
  // §6 employment preliminary
  if(m.prelim){
    section('Employment: Preliminary Verification','6');
    txt(({pass:'Preliminary pass',fail:'Documents disagree',inconclusive:'Inconclusive: employer email recommended'})[m.prelim.result]+'  |  score '+m.prelim.score+'/100  |  '+(m.prelim.employer||'')+'  |  web search: '+(m.prelim.provider||'none'),{size:9.5,bold:true,color:m.prelim.result==='pass'?COL.good:m.prelim.result==='fail'?COL.bad:COL.warn});
    m.prelim.signals.forEach(c=>txt((c.st==='ok'?'[OK] ':c.st==='bad'?'[PROBLEM] ':c.st==='warn'?'[CHECK] ':'[TO DO] ')+c.txt,{size:9,color:c.st==='bad'?COL.bad:INK}));
    txt('Based on payslip data and public web results about the employer. Not confirmed with the employer unless stated in the Employment check.',{size:8.5,color:MUT});
  } else {
    section('Employment: Preliminary Verification','6');
    txt('Preliminary check not run.',{size:9.5,color:MUT});
  }
  // §7 documents
  if(m.docs){
    section('Documents Read Automatically','7');
    m.docs.list.forEach(x=>{ txt(x.type+' ('+x.fileName+(x.method==='ocr'?', '+(x.ocrLabel||'OCR'):'')+')',{size:9.5,bold:true,gap:1}); txt(x.summary||'-',{size:8.5,color:MUT,gap:3}); });
    m.docs.manual.forEach(x=>txt('[MANUAL] '+x.section+': '+x.state,{size:9,bold:true,color:COL.warn}));
    m.docs.checks.forEach(c=>txt((c.lvl==='ok'?'[OK] ':c.lvl==='bad'?'[PROBLEM] ':c.lvl==='warn'?'[CHECK] ':'[NOTE] ')+c.txt,{size:9,color:c.lvl==='bad'?COL.bad:INK}));
    if(m.risk&&m.risk.band!=='none') txt('Document signals: '+m.risk.signals.length+' fired ('+m.risk.score+' points; rules '+m.risk.version+'), listed with their questions on page 1.',{size:9.5,bold:true,gap:2});
    txt('ID photo compared by owner: '+(m.docs.confirm.idPhoto?'yes':'no')+'. Employer confirmed directly: '+(m.docs.confirm.employer?'yes':'no')+'. Software reading of applicant-supplied files; not proof of authenticity.',{size:8.5,color:MUT});
  } else {
    section('Documents Read Automatically','7');
    txt('No documents uploaded.',{size:9.5,color:MUT});
  }
  // §8 consents
  section('Consents Recorded','8');
  m.consents.forEach(c=>{ txt(c.label+':  '+(c.given?'Given'+(c.at?' '+fmtDate(c.at):'')+(c.how?' | '+c.how:''):'Not recorded'),{size:9.5,color:c.given?INK:MUT}); });
  // §9 applicant response
  section("Applicant's Response",'9');
  txt(m.applicantResponse||'No response recorded.',{size:10,color:m.applicantResponse?INK:MUT});
  // §10 basis and handling
  section('Basis and Handling','10');
  txt('This report records the evidence gathered against the criteria locked before screening began, applied the same way to every applicant. LEASE does not decide and sets no income threshold; any decision shown is the landlord\'s own. No information about protected grounds under the Ontario Human Rights Code was used. This report contains personal information: store it securely and delete it when no longer needed. It is not legal advice.',{size:9,color:MUT});

  // ── FINAL PAGE: overflow lands here automatically via need() ───────────────
  // (any section that overflows page 2 is pushed here by need(); if page 2 fits
  //  everything, jsPDF simply won't add a third page and the footer loop below
  //  handles however many pages were actually created)

  // audit head (ADR-006 6a): the export itself is the last event it covers
  section('Audit Log','11');
  txt(m.ef.footer.auditHead?(m.ef.footer.note+' '+m.ef.footer.auditHead+' ('+m.ef.footer.auditEvents+' events)'):'Audit log: tamper-evident, not tamper-proof. No sealed events yet.',{size:8.5,color:MUT});

  // footers on every page
  const pages=doc.getNumberOfPages();
  const pageLabels=['Page 1 — Evidence summary','Page 2 — Details'];
  for(let p=1;p<=pages;p++){ doc.setPage(p);
    doc.setDrawColor.apply(doc,LINE); doc.setLineWidth(0.5); doc.line(M,H-40,W-M,H-40);
    doc.setFont('helvetica','normal'); doc.setFontSize(7.5); doc.setTextColor.apply(doc,MUT);
    doc.text(pdfClean('Confidential — contains personal information | Ref '+m.id+(m.ef.footer.auditHead?' | Audit head '+m.ef.footer.auditHead.slice(0,16)+'...':'')),M,H-28);
    doc.text(pdfClean((p<=2?pageLabels[p-1]:'Page '+p+' — Continued')+' | '+p+' of '+pages),W-M,H-28,{align:'right'}); }
  return doc;
}
async function downloadPdf(){
  const s=cur(); if(!s) return;
  const J = window.jspdf && window.jspdf.jsPDF;
  if(!J){ toast('PDF library did not load (offline?). Using Print instead.'); window.print(); return; }
  await logEvidenceExport(s,'pdf');
  const m=reportModel(s);
  const doc=buildPdf(m,J);
  const nm=fileSlug(s.applicant.name,'applicant');
  doc.save('evidence-file-'+nm+'-'+todayISO()+'.pdf'); toast('Evidence file PDF downloaded');
  sendPulse('report_downloaded'); askPulse(s);
}
