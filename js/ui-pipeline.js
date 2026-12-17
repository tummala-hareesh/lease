/* ======================= v2 DOCUMENT PIPELINE IN THE SCREENING (B11) ======================= */
// The browser runs js/pipeline (ADR-001: on this device) as the landlord adds documents. Tested in
// tests/ux-pipeline.test.js and tests/legacy-data.test.js.
//   readOne (doc-reader.js) ─▶ pipelineReadDoc: stages 0-3 on the file (PDF: pdf.js text layer; photo: the landlord's
//     type and the OCR layer of js/pipeline/ocr.js, B6b; no OCR engine: its checks abstain) ─▶
//     s.pipeline.documents / .fields / .refused, under the id of the
//     document card. Only contract Documents and Fields are kept: never bytes, images or text (ADR-005 5h).
//   any change (document added, removed or retyped, field corrected) ─▶ pipelineEvaluate: stages 4-8 ─▶
//     s.pipeline.evidence, stored without the documents and fields it repeats (pipelineEvidence puts them back).
// The legacy reader keeps running for every file: its values still fill the checks (credit score, income estimate)
// and it is the only reader for credit reports, NOA, T4, OSB/court/police results and CSV statements (ADR-003: not in
// v2 yet). The legacy completeness count also counts documents only the v2 pipeline recognised (pipelineDocTypes).
// For a screening with a v2 evidence file, riskOf(s) is built from it (pipelineRisk): the v2 band and fired signals,
// plus the legacy signals the v2 rules do not cover yet (or files read before B11), kept with 0 points as "earlier
// checks". Screenings read before B11 keep the legacy check, labelled as the earlier one.
// The v2 run gets no unit policy: completeness stays the app's own count (evaluate.js: checks + required documents
// read by either reader), so the evidence file says the same thing on every screen.
// pipelineRunner() is the one place the screening reaches the pipeline ({readDocument, evaluate, correctField}).
// Self-host (ADR-001 item 6, opt-in in Settings): when selfHostTarget() gives the landlord's server, stages 0-3 run
// there (LeaseSelfHost.readOnSelfHost, POST /v1/documents/read) and stages 4-8 still run here, so the evidence file is
// the same. If the server cannot read the file, it is read in this browser and the landlord is told. d.pipeReader
// records which one read the document ('selfhost' | 'browser'). Tested in tests/ux-selfhost-read.test.js.
const PIPE_V2_TYPE={paystub:'payslip', bank:'bank_statement', letter:'employment_letter', credit:'credit_report', noa:'notice_of_assessment', t4:'t4', lease:'previous_lease'};
const PIPE_LEGACY_TYPE={passport:'id', drivers_licence:'id', pr_card:'id', payslip:'paystub', bank_statement:'bank', employment_letter:'letter', credit_report:'credit', notice_of_assessment:'noa', t4:'t4', previous_lease:'lease'};
const PIPE_SKIP=new Set(['osb','court','police']); // public-records results: no v2 document type
const PIPE_TYPE_LABEL={passport:'Passport', drivers_licence:"Driver's licence", pr_card:'Permanent resident card', payslip:'Payslip', bank_statement:'Bank statement',
  employment_letter:'Employment letter', credit_report:'Credit report', notice_of_assessment:'Notice of Assessment', t4:'T4 slip', previous_lease:'Previous lease',
  reference_letter:'Reference letter', unknown:'Not recognised'};
// Legacy signal ─▶ the v2 rules that cover it. A legacy signal is dropped only when one of them ran (fired or passed,
// not abstained) on every document the legacy signal names. The legacy name checks compare with the application name,
// which no v2 rule does (X-ID-04 compares ID with financial documents), so they stay as earlier checks.
const PIPE_COVERS={file_edited:['D-PDF-01'], file_unusual:['D-PDF-01'], payslip_math:['D-PAY-01'], payslip_rates:['D-PAY-02'], mrz_failed:['D-MRZ-01'],
  employer_mismatch:['X-EMP-01'], net_not_deposited:['X-PAY-01'], no_payroll_deposits:['X-PAY-01'], salary_gap:['X-INC-01']};
const PIPE_SLIM=['documents','fields'];

function pipelineLib(){ return (typeof globalThis!=='undefined'&&globalThis.LEASE_PIPELINE)||{}; }
function pipelineRunner(){ return pipelineLib().run||null; }
function selfHostReader(){ return typeof LeaseSelfHost!=='undefined'?LeaseSelfHost.readOnSelfHost:null; }
function pipelineReady(){ const r=pipelineRunner(); return !!(r&&r.readDocument&&typeof auditCrypto==='function'&&auditCrypto()); }
function pipeOf(s){ if(!s.pipeline||!Array.isArray(s.pipeline.documents)) s.pipeline={documents:[], fields:[], refused:[], evidence:null, evaluatedAt:null}; return s.pipeline; }
function hasPipeline(s){ return !!(s&&s.pipeline&&s.pipeline.evidence); }
function pipelineDoc(s,id){ return ((s&&s.pipeline&&s.pipeline.documents)||[]).find(d=>d.id===id)||null; }
function pipelineRefusal(s,id){ return ((s&&s.pipeline&&s.pipeline.refused)||[]).find(r=>r.id===id)||null; }
function pipelineDocTypes(s){ return ((s&&s.pipeline&&s.pipeline.documents)||[]).map(d=>PIPE_LEGACY_TYPE[d.type]).filter(Boolean); }
function pipelineConsent(s){ const st=consentStatus(s); return CONSENT_PURPOSES.map(p=>p.key).filter(k=>st[k]&&st[k].given); }
function pipeV2Type(type,kind){
  if(type==='id'){ const k=String(kind||''); return /passport|passeport/i.test(k)?'passport':/resident/i.test(k)?'pr_card':/driv|licen|permis/i.test(k)?'drivers_licence':null; }
  return PIPE_V2_TYPE[type]||null;
}
function pipelineDrop(s,id){
  const p=s&&s.pipeline; if(!p) return;
  p.documents=p.documents.filter(d=>d.id!==id); p.fields=p.fields.filter(f=>f.docId!==id); p.refused=p.refused.filter(r=>r.id!==id);
}
// The text layer pdf.js gives (js/pipeline/pdfjs-textlayer.js), with the page count and info admit checks first.
async function pipelineTextlayer(bytes,o){
  let doc=o&&o.pdfDoc, info=o&&o.info;
  if(!doc){ const lib=await ensurePdfJs(); doc=await lib.getDocument({data:bytes.slice(),isEvalSupported:false}).promise; }
  if(info==null){ try{ info=(await doc.getMetadata()).info||{}; }catch(e){ info={}; } }
  if(doc.numPages>LEASE_PIPELINE.limits.maxPages) return {numPages:doc.numPages, info, pages:[]}; // admit refuses it unread
  const tl=await pipelineLib().pdfjsTextlayer.fromPdfjs(doc);
  return {numPages:doc.numPages, info, pages:tl.pages};
}

// B6b: a photo's OCR layer (js/pipeline/ocr.js), or null when no OCR engine works here (stage 2 then abstains).
async function pipelineOcr(bytes,id){
  const ocr=pipelineLib().ocr; if(!ocr||typeof ocr.read!=='function') return null;
  return ocr.read(bytes,id,{status:(m)=>{ if(typeof setBusy==='function') setBusy(m); }});
}

// B6d: a licence photo's PDF417 (js/pipeline/barcode.js), or null (no barcode, or the reader could not load).
async function pipelineBarcode(bytes,id){
  const bc=pipelineLib().barcode; if(!bc||typeof bc.read!=='function') return null;
  return bc.read(bytes,id,{status:(m)=>{ if(typeof setBusy==='function') setBusy(m); }});
}

/* ---------- stages 0-3: one file ---------- */
// d: the document card the legacy reader made for the file (same id). o: {pdfDoc, info} from the legacy read, or
// {textlayer} (tests); {kind} the ID kind the legacy reader saw; {type} a v2 type the landlord chose. Returns 'read',
// 'refused', or null when the file is not for the v2 pipeline (then d.pipeSkip says why) or it is not available.
async function pipelineReadDoc(s,d,bytes,o){
  const opt=o||{};
  if(!d||!pipelineReady()) return null;
  if(PIPE_SKIP.has(d.type)){ pipelineDrop(s,d.id); d.pipeSkip='type'; return null; }
  const u8=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  const kind=LeaseAdmit.sniff(u8);
  let type=opt.type||null;
  if(kind==='jpeg'||kind==='png'){ type=type||pipeV2Type(d.type, opt.kind!=null?opt.kind:(d.f&&d.f.kind)); if(!type){ d.pipeSkip='type'; return null; } }
  else if(kind!=='pdf'){ d.pipeSkip='format'; return null; }
  let r=null, via='browser', hostError=null;
  const file={id:d.id, name:d.fileName||'', bytes:u8, type};
  const host=typeof selfHostTarget==='function'?selfHostTarget():null, read=host&&selfHostReader();
  if(read){
    try{ r=await read(host.url, file, {consent:pipelineConsent(s), token:host.token}); via='selfhost'; }
    catch(e){ r=null; hostError=(e&&e.message)||String(e); }
  }
  try{
    if(!r) r=await pipelineRunner().readDocument(Object.assign({}, file, {textlayer:opt.textlayer||null}),
      {consent:pipelineConsent(s), textlayerOf:(b)=>pipelineTextlayer(b,opt), ocrOf:(b,id)=>pipelineOcr(b,id),
       barcodeOf:(b,id)=>pipelineBarcode(b,id)});
  }catch(e){ console.warn('LEASE: the current rules could not read '+(d.fileName||'a file')+':', e&&e.message); return null; }
  if(hostError) toast('Your self-host server could not read '+(d.fileName||'this file')+', so it was read in this browser. '+hostError);
  const p=pipeOf(s); pipelineDrop(s,d.id); delete d.pipeSkip;
  d.pipeReader=via; if(hostError) d.pipeHostError=true; else delete d.pipeHostError;
  if(r.refused){ p.refused.push(r.refused); return 'refused'; }
  p.documents.push(r.document); p.fields.push(...r.fields);
  return 'read';
}

/* ---------- B14: the document card's values from the v2 reader ----------
   T4, Notice of Assessment and credit report: every value the screens read (d.f, in js/extract.js's shape) comes from
   the v2 fields. ID cards: the name and expiry do (the legacy OCR name guess read "On Kiv Ottawa" off a licence photo);
   the kind and the MRZ line stay. js/extract.js reads these documents only when the current rules cannot run. */
const PIPE_CARD_FIELDS={
  t4:{taxYear:'year', employer:'employer', employee:'employee', employmentIncome:'employment', incomeTaxDeducted:'tax'},
  notice_of_assessment:{taxYear:'year', totalIncome:'totalIncome', netIncome:'netIncome'},
  credit_report:{bureau:'bureau', score:'score', reportDate:'reportDate', collections:'collections', latePayments:'latePayments',
    inquiries:'inquiries', publicRecords:'publicRecords'}};
const PIPE_ID_TYPES=new Set(['passport','drivers_licence','pr_card']);
const PIPE_CARD_MIN_CONF=0.8; // the floor stage 4 uses: below it a value counts as not read
function pipelineLegacyFields(s,d){
  const doc=d&&pipelineDoc(s,d.id); if(!doc||PIPE_LEGACY_TYPE[doc.type]!==d.type) return null;
  const by={}; for(const x of s.pipeline.fields) if(x.docId===d.id&&x.value!=null&&x.confidence>=PIPE_CARD_MIN_CONF&&!(x.name in by)) by[x.name]=x.value;
  if(PIPE_ID_TYPES.has(doc.type)){
    const name=by.name||(by.givenNames&&by.surname?by.givenNames+' '+by.surname:null);
    const f={}; if(name) f.name=name; if(by.expiryDate) f.expiry=by.expiryDate;
    return f;
  }
  const map=PIPE_CARD_FIELDS[doc.type]; if(!map) return null;
  const f={}; for(const [k,v] of Object.entries(map)) if(k in by) f[v]=by[k];
  if(doc.type==='credit_report'&&'bankruptcies' in by) f.bankruptcy=by.bankruptcies>0;
  return f;
}
// After pipelineReadDoc: put the v2 values on the document card. True when it did.
function pipelineApplyFields(s,d){
  const f=pipelineLegacyFields(s,d); if(!f) return false;
  if(d.type==='id'){ d.f=Object.assign({},d.f,f); if(f.name&&d.guess) delete d.guess.name; }
  else { d.f=f; d.guess={}; d.notes=[]; }
  d.fieldsFrom='pipeline';
  return true;
}

/* ---------- stages 4-8: the application ---------- */
async function pipelineEvaluate(s){
  const p=s&&s.pipeline; if(!p) return null;
  if(!p.documents.length&&!p.refused.length){ p.evidence=null; p.evaluatedAt=null; return null; }
  if(!pipelineReady()) return null;
  try{
    const ev=await pipelineRunner().evaluate(p.documents,p.fields,{refused:p.refused, now:nowISO(), header:{ref:'screening:'+s.id}});
    const slim={}; for(const k of Object.keys(ev)) if(!PIPE_SLIM.includes(k)) slim[k]=ev[k];
    p.evidence=slim; p.evaluatedAt=ev.header.generatedAt; return slim;
  }catch(e){ console.warn('LEASE: the evidence file was not computed:', e&&e.message); return null; }
}
// The stored evidence file with its documents and fields put back, in stage 8's key order.
function pipelineEvidence(s){
  const p=s&&s.pipeline; if(!p||!p.evidence) return null;
  const out={};
  for(const k of Object.keys(p.evidence)){ out[k]=p.evidence[k]; if(k==='completeness') out.documents=p.documents; if(k==='refused') out.fields=p.fields; }
  return out;
}

/* ---------- the document check, from the v2 evidence file ---------- */
function pipeFileName(s,id){ const d=(s.docs||[]).find(x=>x.id===id); return d?d.fileName:id; }
function pipeSource(url){ if(!url) return null; let label='Source'; try{ label=new URL(url).hostname.replace(/^www\./,''); }catch(e){} return {label, url}; }
function pipeCovered(x,ev){
  const rules=PIPE_COVERS[x.id]; if(!rules) return false;
  const ran=(ev.assessment.signals||[]).filter(g=>rules.includes(g.ruleId)&&g.status!=='abstained');
  const ids=x.docIds||[]; if(!ids.length) return ran.length>0;
  return ids.every(id=>ran.some(g=>(g.evidence||[]).some(e=>e.docId===id)));
}
// Documents read before B11 (or without WebCrypto) that the v2 pipeline never saw and could read.
function pipelineLegacyOnly(s){
  return (s.docs||[]).filter(d=>d.type!=='other'&&!PIPE_SKIP.has(d.type)&&!d.pipeSkip&&!pipelineDoc(s,d.id)&&!pipelineRefusal(s,d.id));
}
// Same shape as assessRisk (js/risk.js), so every screen that reads riskOf(s) works unchanged. (Bare LEASE_PIPELINE is
// js/pipeline/constants.js; the stages hang off window.LEASE_PIPELINE: pipelineLib().)
function pipelineRisk(s){
  const p=s.pipeline, ev=p.evidence, legacy=assessRisk(s, riskHelpers(s));
  const observed=new Set((ev.bandBasis&&ev.bandBasis.observed)||[]);
  const v2=(ev.signals||[]).map(x=>({id:x.ruleId, points:x.points, title:x.title,
    evidence:(x.evidence||[]).map(e=>(e.docId?'"'+pipeFileName(s,e.docId)+'": ':'')+(e.text||'')).join(' '),
    source:pipeSource(x.sourceLink), docIds:[...new Set((x.evidence||[]).map(e=>e.docId).filter(Boolean))], question:x.question,
    observe:observed.has(x.ruleId)})).sort((a,b)=>b.points-a.points);
  const earlier=legacy.signals.filter(x=>!pipeCovered(x,ev)).map(x=>Object.assign({},x,{points:0, earlier:true}));
  const hasExpiry=id=>p.fields.some(f=>f.docId===id&&f.name==='expiryDate'&&f.value!=null);
  const completeness=(ev.completeness.toCollect||[]).map(x=>({id:'id_expired', points:0, title:x.title, evidence:x.evidence||'', question:x.question||'', docIds:x.docId?[x.docId]:[]}))
    .concat(legacy.completeness.filter(x=>!(x.docIds||[]).every(hasExpiry)));
  const band=(p.documents.length||p.refused.length||legacy.band!=='none')?ev.assessment.band:'none';
  const signals=v2.concat(earlier);
  const summary=!signals.length?'Nothing notable in the documents. Still verify income and identity as usual.'
    :'Verify these points with the applicant before deciding. A signal is not proof: photos and scans can be misread.';
  const r={version:ev.rules.ruleset||RULESET_VERSION, v2:true, score:(ev.bandBasis&&ev.bandBasis.points)||0, band, signals, completeness, summary,
    observed:[...observed], refused:p.refused.slice(), legacyOnly:pipelineLegacyOnly(s).map(d=>d.fileName), stages:(ev.versions&&ev.versions.stages)||{}};
  r.rules=pipelineRulesOf(s,r);
  return r;
}
// Rule ids for the audit log and the retention record: the v2 run's, plus the earlier checks still in use.
function pipelineRulesOf(s,r){
  const R=s.pipeline.evidence.rules, extra=r.signals.filter(x=>x.earlier);
  const n=new Set(extra.map(x=>x.id)).size;
  return {ruleset:R.ruleset, fired:[...new Set(r.signals.map(x=>x.id))], passed:R.passed.slice(), abstained:R.abstained.slice(), notApplicable:(R.notApplicable||[]).slice(),
    line:R.line+(n?' '+n+' earlier check'+(n===1?'':'s')+' still in use (no points).':'')};
}

/* ---------- Result step card ---------- */
function pipeSignalHtml(x){
  const tag=x.earlier?'earlier check':x.observe?'observe mode':x.points+' pt'+(x.points===1?'':'s');
  return `<div class="r" style="align-items:flex-start"><div><div class="t">${esc(x.title)}</div>${x.evidence?`<div class="m">${esc(x.evidence)}</div>`:''}${x.source?`<div class="m">Source: ${x.source.url?`<a href="${esc(x.source.url)}" target="_blank" rel="noopener noreferrer">${esc(x.source.label)} ↗</a>`:esc(x.source.label)}</div>`:''}${x.question?`<div class="m"><b>Question:</b> ${esc(x.question)}</div>`:''}</div><span class="badge">${esc(tag)}</span></div>`;
}
function pipelineCardHtml(s,r){
  const v2=r.signals.filter(x=>!x.earlier), old=r.signals.filter(x=>x.earlier), nObs=v2.filter(x=>x.observe).length;
  const todo=r.completeness.map(x=>`<div class="r" style="align-items:flex-start"><div><div class="t">${esc(x.title)}</div>${x.evidence?`<div class="m">${esc(x.evidence)}</div>`:''}${x.question?`<div class="m"><b>Question:</b> ${esc(x.question)}</div>`:''}</div><span class="badge">to collect</span></div>`).join('');
  const refused=r.refused.map(x=>`<div class="r" style="align-items:flex-start"><div><div class="t">"${esc(pipeFileName(s,x.id))}" was not read</div><div class="m">${esc(x.message)}</div></div></div>`).join('');
  return `<div class="panel" id="risk-card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><div class="sec-no">Things to verify in the documents</div><span class="chip ${RISK_CHIP[r.band]||'c-clear'}">Review attention: ${esc(r.band)} · ${r.score} pt${r.score===1?'':'s'}</span></div>
    <p class="hint" style="margin:6px 0 8px">${esc(r.summary)}</p>
    ${v2.length?`<div class="rowlist">${v2.map(pipeSignalHtml).join('')}</div>`:''}
    ${nObs?`<p class="hint" style="margin:8px 0 0">${nObs===1?'This check is new and runs':'These checks are new and run'} in observe mode: what ${nObs===1?'it finds is':'they find is'} listed for you to review, but counts 0 points until the check has been shown to be reliable on real documents.</p>`:''}
    ${old.length?`<p class="hint" style="margin:8px 0 4px">From the earlier document check, for what the current rules do not cover yet (no points):</p><div class="rowlist">${old.map(pipeSignalHtml).join('')}</div>`:''}
    ${todo?`<p class="hint" style="margin:8px 0 4px">Still to collect (no points):</p><div class="rowlist">${todo}</div>`:''}
    ${refused?`<p class="hint" style="margin:8px 0 4px">Not read by the current rules:</p><div class="rowlist">${refused}</div>`:''}
    ${r.legacyOnly.length?`<p class="hint" style="margin:8px 0 0">Read before the current rules, so checked only by the earlier document check: ${r.legacyOnly.map(n=>'"'+esc(n)+'"').join(', ')}. Add the files again to check them with the current rules.</p>`:''}
    <p class="hint" style="margin:8px 0 0">${esc(r.rules.line)} Checked on this device with the same rules for every applicant (rules ${esc(r.version)}: under 3 points low, 3 to 7 medium, 8 or more high; review attention, not a decision). Give the applicant a chance to explain before deciding.</p></div>`;
}
// The line under a legacy card: where the check comes from and how to re-check with the current rules.
function legacyCheckNoteHtml(s){
  if(!(s.docs||[]).length) return '';
  return `<p class="hint" style="margin:8px 0 0">From the earlier document check, made before the current rules. ${pipelineReady()?'Add the files again (Documents step) to check them with the current rules.':'The current rules need LEASE opened from its web address (https).'}</p>`;
}

/* ---------- document card: what the current rules read, with corrections ---------- */
const PIPE_FIELD_LABEL={employer:'Employer', employee:'Employee', payDate:'Pay date', payPeriodStart:'Period start', payPeriodEnd:'Period end', frequency:'Frequency',
  gross:'Gross pay', net:'Net pay', ytdGross:'Gross year to date', ytdNet:'Net year to date', cpp:'CPP', ei:'EI', tax:'Income tax', totalDeductions:'Total deductions',
  surname:'Surname', givenNames:'Given names', dateOfBirth:'Date of birth', expiryDate:'Expiry date', issueDate:'Issue date', documentNumber:'Document number',
  licenceNumber:'Licence number', openingBalance:'Opening balance', closingBalance:'Closing balance', periodStart:'Statement start', periodEnd:'Statement end',
  annualSalary:'Annual salary', letterDate:'Letter date', startDate:'Start date', jobTitle:'Job title'};
function pipeFieldLabel(n){ return PIPE_FIELD_LABEL[n]||String(n).replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase()); }
const PIPE_SAFE=/^[A-Za-z0-9_-]+$/;
function pipelineDocHtml(s,d){
  const ref=pipelineRefusal(s,d.id);
  if(ref) return `<div class="note" style="margin-top:8px"><b>Current rules:</b> not read. ${esc(ref.message)}</div>`;
  const doc=pipelineDoc(s,d.id);
  if(!doc) return pipelineLegacyOnly(s).includes(d)&&pipelineReady()?`<p class="hint" style="margin:8px 0 0">Read before the current rules: add the file again to check it with them.</p>`:'';
  const mine=s.pipeline.fields.filter(f=>f.docId===d.id), count={};
  mine.forEach(f=>{ count[f.name]=(count[f.name]||0)+1; });
  const unread=mine.some(f=>String(f.extractor).startsWith('abstain/'));
  const one=mine.filter(f=>count[f.name]===1&&!String(f.extractor).startsWith('abstain/'));
  const rows=one.map(f=>{
    const pct=Math.round((f.confidence||0)*100), id='pf-'+d.id+'-'+f.name, ok=PIPE_SAFE.test(d.id)&&PIPE_SAFE.test(f.name);
    const orig=f.editedByUser?f.originalValue:f.value;
    const input=ok&&orig!=null?`<input id="${esc(id)}" type="text" value="${esc(f.value==null?'':String(f.value))}" data-onchange="correctPipelineField('${d.id}','${f.name}',this.value)">`
      :`<div style="padding:7px 0">${f.value==null?'not read':esc(String(f.value))}</div>`;
    return `<div><label for="${esc(id)}" class="hint" style="margin:0 0 2px;font-size:12px;display:flex;justify-content:space-between;gap:6px"><span>${esc(pipeFieldLabel(f.name))}</span><b style="color:${confColor(pct)}">${pct}%</b></label>${input}${f.editedByUser?`<div class="hint" style="margin:2px 0 0;color:var(--amber)">Edited by you (was ${esc(String(f.originalValue))})${ok?` <a class="tap-link" href="#" data-onclick="correctPipelineField('${d.id}','${f.name}',${esc(JSON.stringify(String(f.originalValue)))});return false">undo</a>`:''}</div>`:''}</div>`;
  }).join('');
  const many=Object.keys(count).filter(n=>count[n]>1).map(n=>pipeFieldLabel(n)+': '+count[n]+' rows').join(' · ');
  const reader=d.pipeReader==='selfhost'?'<p class="hint" style="margin:6px 0">Read by your self-host server.</p>'
    :d.pipeHostError?'<p class="hint" style="margin:6px 0">Read in this browser: your self-host server could not read it.</p>':'';
  return `<details style="margin-top:8px"><summary style="cursor:pointer;font-size:14px">Current rules: read as ${esc(PIPE_TYPE_LABEL[doc.type]||doc.type)}${doc.typeOverriddenByUser?' (your choice)':''} · ${one.length} value${one.length===1?'':'s'}</summary>
    ${reader}
    ${unread?`<p class="hint" style="margin:6px 0">${doc.source==='image'?'A photo or scan: its values could not be read. Try a sharper, straight photo, or ask for the original PDF where there is one.':'Some values could not be read.'}</p>`:''}
    ${rows?`<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px 14px;margin-top:8px">${rows}</div>`:''}
    ${many?`<p class="hint" style="margin:6px 0 0">${esc(many)}</p>`:''}
    ${rows?`<p class="hint" style="margin:6px 0 0">Correct a value that was misread: the checks run again, and the audit log records which value was corrected (not the value).</p>`:''}</details>`;
}
async function correctPipelineField(docId,name,raw){
  const s=cur(); if(!s||!s.pipeline) return;
  const f=s.pipeline.fields.find(x=>x.docId===docId&&x.name===name); if(!f) return;
  const orig=f.editedByUser?f.originalValue:f.value;
  if(orig==null){ toast('This value was not read, so it cannot be corrected here.'); return; }
  let v=String(raw==null?'':raw).trim();
  if(v===''){ toast('Enter a value, or undo the correction.'); render(); return; }
  if(typeof orig==='number'){ const n=Number(v.replace(/[$,\s]/g,'')); if(!Number.isFinite(n)){ toast('Enter a number'); render(); return; } v=n; }
  if(v===f.value) return;
  s.pipeline.fields=pipelineRunner().correctField(s.pipeline.fields,{docId,name},v);
  const doc=pipelineDoc(s,docId), ev={type:'field_corrected', ref:'screening:'+s.id, docType:doc?doc.type:null, field:name};
  if(v===orig) ev.reset=true;
  logAudit(ev); // field name only (ADR-006 6a)
  await pipelineEvaluate(s); auditSignalsRun(s); s.updatedAt=nowISO(); save(); render();
  if(v!==orig) toast('Value corrected. The checks ran again.');
}
