/* ======================= DOCUMENT READER (v2) ======================= */
/* Reads uploaded documents on this computer (PDF text, or OCR for photos/scans), recognises the type,
   pulls out the fields, cross-checks them, and proposes values for the checks. Nothing is uploaded anywhere.
   Only the extracted fields are kept, never the image or the full text. */
const DOC_TYPES={id:'Photo ID',paystub:'Paystub',noa:'CRA Notice of Assessment',t4:'T4 slip',letter:'Employment letter',credit:'Credit report',bank:'Bank statement',lease:'Previous lease',osb:'OSB insolvency search result',police:'Police record check (applicant-supplied)',court:'Court records search result',other:'Unrecognized document'};
const DOC_MEM={}; const DOC_ST={busy:false,applied:[],collapsed:false,cardCollapsed:new Set(),docTab:'all'}; const MAX_DOCS=10;
function toggleDocCard(id){ DOC_ST.cardCollapsed.has(id)?DOC_ST.cardCollapsed.delete(id):DOC_ST.cardCollapsed.add(id); render(); }
function goDocTab(t){ DOC_ST.docTab=t; render(); }
function readAnyDocFiles(files){ DOC_ST.docTab='all'; readDocFiles(files); }
function readDocFilesTab(files,type){ DOC_ST.docTab=type; readDocFiles(files,type); }
const PADDLE_OCR_URL='https://cdn.jsdelivr.net/npm/@paddlejs-models/ocr@1.2.4/lib/index.js';
const TESSERACT_OCR_URL='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

/* ---------- reading files (text, OCR) ---------- */
function loadScript(src){ return new Promise((res,rej)=>{ const e=document.createElement('script'); e.src=src; e.onload=res; e.onerror=()=>rej(new Error('Could not load '+src)); document.head.appendChild(e); }); }
let _ocr=null; let _ocrEngine=''; // 'paddle' | 'tesseract'
async function ensureOcr(){
  if(_ocr) return _ocr;
  // Try PaddleOCR first
  if(!window.ocr){
    setBusy('Loading OCR engine (OCR-P)...');
    try{ await loadScript(window.__OCR_URL||PADDLE_OCR_URL); }catch(e){ window.ocr=null; }
  }
  if(window.ocr && typeof window.ocr.init==='function'){
    try{
      setBusy('Initializing OCR-P...');
      await window.ocr.init();
      _ocr=window.ocr; _ocrEngine='paddle';
      return _ocr;
    }catch(e){ window.ocr=null; }
  }
  // Fallback to Tesseract.js
  setBusy('OCR-P unavailable — loading OCR-T...');
  if(!window.Tesseract) await loadScript(TESSERACT_OCR_URL);
  setBusy('Initializing OCR-T...');
  const worker=await window.Tesseract.createWorker(['eng','fra']);
  _ocr={_worker:worker, recognize:async function(canvas){
    const {data}=await worker.recognize(canvas);
    return {text:data.text, conf:Math.round(data.confidence)};
  }};
  _ocrEngine='tesseract';
  return _ocr;
}
function ocrEngineLabel(){ return _ocrEngine==='tesseract'?'OCR-T':'OCR-P'; }
/* Photos from phones are often huge, rotated by EXIF, or low contrast. Normalize before OCR: apply the EXIF rotation,
   scale the long side into 1800-2600 px, convert to grayscale and stretch the contrast. Falls back to the raw file. */
async function prepImage(blob){
  try{
    const bmp=await createImageBitmap(blob,{imageOrientation:'from-image'}); const long=Math.max(bmp.width,bmp.height);
    const k=long>2600?2600/long:(long<1800?Math.min(2,1800/long):1); const w=Math.round(bmp.width*k), hgt=Math.round(bmp.height*k);
    const cv=document.createElement('canvas'); cv.width=w; cv.height=hgt; const cx=cv.getContext('2d',{willReadFrequently:true}); cx.drawImage(bmp,0,0,w,hgt);
    const im=cx.getImageData(0,0,w,hgt), d=im.data; let lo=255, hi=0; const hist=new Uint32Array(256);
    for(let i=0;i<d.length;i+=4){ const g=(d[i]*0.299+d[i+1]*0.587+d[i+2]*0.114)|0; d[i]=g; hist[g]++; }
    const total=w*hgt; let c=0; for(let v=0;v<256;v++){ c+=hist[v]; if(c>=total*0.01){ lo=v; break; } } c=0; for(let v=255;v>=0;v--){ c+=hist[v]; if(c>=total*0.01){ hi=v; break; } }
    const span=Math.max(40,hi-lo); for(let i=0;i<d.length;i+=4){ const g=Math.max(0,Math.min(255,((d[i]-lo)*255/span)|0)); d[i]=d[i+1]=d[i+2]=g; }
    cx.putImageData(im,0,0); const out=await new Promise(r=>cv.toBlob(r,'image/png')); return out||blob;
  }catch(e){ return blob; }
}
async function ocrBlob(blob){
  const engine=await ensureOcr();
  const img=new Image(); const url=URL.createObjectURL(blob);
  await new Promise((res,rej)=>{ img.onload=res; img.onerror=rej; img.src=url; });
  URL.revokeObjectURL(url);
  const cv=document.createElement('canvas'); cv.width=img.naturalWidth; cv.height=img.naturalHeight;
  cv.getContext('2d').drawImage(img,0,0);
  const results=await engine.recognize(cv);
  if(results&&typeof results.text==='string') return {text:results.text, conf:results.conf!=null?results.conf:82};
  const text=Array.isArray(results)?results.map(r=>r.text||'').join('\n'):'';
  return {text,conf:82};
}
function setBusy(msg){ const e=document.getElementById('docBusy'); if(e) e.textContent=msg; }
function pdfFlags(bytes,meta,hasText){
  const f=[]; const str=new TextDecoder('latin1').decode(bytes); const eof=(str.match(/%%EOF/g)||[]).length; const lin=/\/Linearized/.test(str); const updates=Math.max(0,eof-1-(lin?1:0));
  const info=meta.info||{}; const prod=String(info.Producer||'')+' '+String(info.Creator||''); const cd=parsePdfDate(info.CreationDate), md=parsePdfDate(info.ModDate); const gap=(cd&&md)?(md-cd):0;
  if(EDIT_TOOLS.test(prod)) f.push({level:(updates>0||gap>120000)?'high':'warn',title:'Saved by an editing tool ('+prod.match(EDIT_TOOLS)[0]+')'});
  if(updates>0) f.push({level:'warn',title:updates+' appended revision(s) on top of the original'});
  if(gap>120000) f.push({level:'warn',title:'Modified '+Math.round(gap/60000)+' minutes after it was created'});
  if(!hasText) f.push({level:'info',title:'No text layer: scanned or photographed, so edits cannot be detected'});
  const tier=f.some(x=>x.level==='high')?'high':f.some(x=>x.level==='warn')?'warn':(!hasText?'unassessable':'clean');
  return {tier,flags:f,producer:prod.trim()};
}
async function readOne(s,file){
  const bytes=new Uint8Array(await file.arrayBuffer());
  let sha=''; try{ const h=await crypto.subtle.digest('SHA-256',bytes); sha=[...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,'0')).join(''); }catch(e){}
  const dup=(s.docs||[]).find(d=>d.sha256&&d.sha256===sha);
  if(dup){ // B11: a file read before the current rules, added again, is checked with them (nothing new is stored)
    if(typeof pipelineReadDoc==='function'&&pipelineLegacyOnly(s).includes(dup)&&await pipelineReadDoc(s,dup,bytes,{})){ toast('Checked with the current rules: '+file.name); return; }
    toast('Already added: '+file.name); return; }
  const isPdf=String.fromCharCode.apply(null,bytes.slice(0,5))==='%PDF-';
  const isImg=/^image\//.test(file.type)||/\.(png|jpe?g|jfif|webp|bmp|gif)$/i.test(file.name);
  if(/\.heic$/i.test(file.name)){ toast('HEIC photos are not supported. Save or export the photo as JPG or PNG and add it again.'); return; }
  let lines=[], method='text', conf=null, auth=null, csvRows=null, pdfDoc=null, pdfInfo=null, ocrLayer=null, ocrLabel=null;
  if(isPdf){
    const lib=await ensurePdfJs(); const doc=await lib.getDocument({data:bytes.slice(),isEvalSupported:false}).promise; const meta={info:{}};
    try{ meta.info=(await doc.getMetadata()).info||{}; }catch(e){}
    pdfDoc=doc; pdfInfo=meta.info;
    const per=[]; for(let p=1;p<=Math.min(doc.numPages,8);p++){ const page=await doc.getPage(p); const tc=await page.getTextContent(); per.push(itemsToLines(tc.items.map(i=>({str:i.str,x:i.transform[4],y:i.transform[5]})))); }
    lines=[].concat.apply([],per); const hasText=lines.join('').replace(/\s/g,'').length>=40;
    if(!hasText){
      method='ocr'; lines=[]; const confs=[]; await ensureOcr();
      for(let p=1;p<=Math.min(doc.numPages,6);p++){ setBusy('Rendering page '+p+' for '+ocrEngineLabel()+'...'); const page=await doc.getPage(p); const vp=page.getViewport({scale:2}); const cv=document.createElement('canvas'); cv.width=vp.width; cv.height=vp.height;
        await page.render({canvasContext:cv.getContext('2d'),viewport:vp}).promise; const blob=await new Promise(r=>cv.toBlob(r,'image/png')); const o=await ocrBlob(blob); lines=lines.concat(o.text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)); confs.push(o.conf); }
      conf=confs.length?Math.round(confs.reduce((a,b)=>a+b,0)/confs.length):null;
    }
    auth=pdfFlags(bytes,meta,hasText);
  } else if(isImg){
    method='ocr';
    // B6b: the v2 photo reader (js/pipeline/ocr.js) reads the photo once; the legacy checks read the same text, and the
    // v2 pipeline gets the layer (no second OCR pass). The legacy engines are only the fallback when it cannot run.
    ocrLayer=typeof pipelineOcr==='function'?await pipelineOcr(bytes,null):null;
    if(ocrLayer&&ocrLayer.pages&&ocrLayer.pages[0]&&ocrLayer.pages[0].text){
      lines=ocrLayer.pages[0].text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean); conf=ocrLayer.ocrScore!=null?ocrLayer.ocrScore:null; ocrLabel='OCR-P5';
    } else {
      ocrLayer=null;
      setBusy('Preparing the image...'); const prepped=await prepImage(file); await ensureOcr(); setBusy('Reading text from image ('+ocrEngineLabel()+')...'); let o=await ocrBlob(prepped); if(prepped!==file&&o.conf<60){ const o2=await ocrBlob(file); if(o2.conf>o.conf) o=o2; } lines=o.text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean); conf=o.conf;
    }
    auth={tier:'unassessable',flags:[{level:'info',title:'Photo or scan: edits to the image cannot be detected here'}],producer:''};
  } else {
    const txt=new TextDecoder('utf-8').decode(bytes); lines=txt.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    if(/\.(csv|tsv)$/i.test(file.name)) csvRows=parseCsv2(txt);
    auth={tier:'unassessable',flags:[{level:'info',title:'Plain text or CSV: no file history to check'}],producer:''};
  }
  lines=redactSin(lines); if(csvRows) csvRows=csvRows.map(r=>r.map(c=>redactSinText(c)));
  const fileName=redactSinText(file.name);
  const text=lines.join('\n'); const id=uid();
  const typeAuto=classifyDoc(text,fileName,lines);
  const type=(window._docHint&&typeAuto==='other')?window._docHint:typeAuto;
  // ADR-005 5f: no consent for this document's purpose ─▶ drop everything read from it (nothing is stored).
  const gate=consentGate(s,type); if(!gate.ok){ toast(gate.message); return; }
  const ex=extractDoc(type,lines,fileName,csvRows);
  if(method==='ocr'&&!ocrLabel) ocrLabel=ocrEngineLabel();
  const d={id,fileName,size:file.size,sha256:sha,type,typeAuto,method,conf,ocrLabel,readAt:nowISO(),f:ex.f,notes:ex.notes,guess:ex.guess||{},over:{},auth,nameHit:null};
  (s.docs||(s.docs=[])).push(d); DOC_MEM[id]={text,lines,csvRows,file};
  logAudit({type:'document_admitted', ref:'screening:'+s.id, docType:type, sha256:sha||null});
  if(typeof pipelineReadDoc==='function'){ setBusy('Checking '+file.name+' with the current rules...'); await pipelineReadDoc(s,d,bytes,{pdfDoc,info:pdfInfo,kind:ex.f&&ex.f.kind,textlayer:ocrLayer?Object.assign({},ocrLayer,{docId:id}):null}); // B11: stages 0-3
    if(typeof pipelineApplyFields==='function') pipelineApplyFields(s,d); } // B14: the card's values from the v2 reader
  if(type==='id'&&!s.applicant.name&&d.f.name&&!(d.guess&&d.guess.name)) s.applicant.name=d.f.name;
  if(type==='credit'&&d.f.score!=null&&(s.credit.score===''||s.credit.score==null)){
    s.credit.score=String(d.f.score);
    s.credit.autoFrom=id;
  }
  if(['paystub','letter','noa','t4'].includes(type)&&incomeAllowed(s)&&(s.income.monthly===''||s.income.monthly==null)){
    const est=incomeEstimate(s); // recalculate after pushing the new doc
    if(est) s.income.monthly=String(Math.round(est.monthly));
  }
  refreshNameHits(s);
  if(method==='ocr'&&conf!=null&&conf<LOW_CONF) toast('Low OCR confidence ('+conf+'%) on '+file.name+' — check the values and correct any errors.');
}
function refreshNameHits(s){ (s.docs||[]).forEach(d=>{ const m=DOC_MEM[d.id]; if(m&&m.csvRows){ d.nameHit=null; return; } if(m&&s.applicant.name) d.nameHit=nameInText(s.applicant.name,m.text); }); }
async function readDocFiles(files,hintType){
  const s=cur(); if(!s||!files||!files.length) return;
  const arr=Array.from(files); const current=(s.docs||[]).length; const room=MAX_DOCS-current;
  if(room<=0){ toast('Maximum '+MAX_DOCS+' documents reached. Remove one to add more.'); return; }
  const toAdd=arr.slice(0,room); if(arr.length>room) toast('Adding '+room+' of '+arr.length+' files — '+MAX_DOCS+' document limit reached.');
  if(hintType){ const g=consentGate(s,hintType); if(!g.ok){ toast(g.message); return; } }
  DOC_ST.busy=true; render();
  window._docHint=hintType||null;
  for(const file of toAdd){ try{ setBusy('Reading '+file.name+'...'); await readOne(s,file); }catch(e){ console.error(e); toast('Could not read '+file.name+(/Could not load/.test(e.message)?' (OCR-P and OCR-T both unavailable — check your connection)':'')); } }
  if(typeof pipelineEvaluate==='function'){ setBusy('Running the checks...'); await pipelineEvaluate(s); } // B11: stages 4-8
  window._docHint=null; DOC_ST.busy=false; auditSignalsRun(s); s.updatedAt=nowISO(); save(); render();
}
function onDocDrop(ev){ ev.preventDefault(); DOC_ST.docTab='all'; readDocFiles(ev.dataTransfer.files); }
async function removeDoc(id){ const s=cur(); if(!s) return; s.docs=(s.docs||[]).filter(d=>d.id!==id); delete DOC_MEM[id]; if(s.credit&&s.credit.autoFrom===id){ s.credit.score=''; s.credit.autoFrom=null; }
  if(s.pipeline&&typeof pipelineDrop==='function'){ pipelineDrop(s,id); await pipelineEvaluate(s); auditSignalsRun(s); } // B11: re-run without it
  s.updatedAt=nowISO(); save(); render(); }
async function reclassifyDoc(id,type){ const s=cur(); const d=(s.docs||[]).find(x=>x.id===id); const m=DOC_MEM[id]; if(!d) return; if(!m){ toast('Add the file again to change its type'); render(); return; }
  d.type=type; const ex=extractDoc(type,m.lines,d.fileName,m.csvRows); d.f=ex.f; d.notes=ex.notes; d.guess=ex.guess||{}; d.over={}; refreshNameHits(s);
  if(m.file&&typeof pipelineReadDoc==='function'){ // B11: the landlord's type wins over the classifier (ADR-002)
    await pipelineReadDoc(s,d,new Uint8Array(await m.file.arrayBuffer()),{type:pipeV2Type(type,d.f&&d.f.kind)||undefined});
    if(typeof pipelineApplyFields==='function') pipelineApplyFields(s,d); // B14
    await pipelineEvaluate(s); auditSignalsRun(s); }
  s.updatedAt=nowISO(); save(); render(); }

/* ---------- field specs and confidence ---------- */
/* Confidence is a number from 0 to 100 for each field and each document.
   Text PDFs start at 97. Photos and scans start from the OCR engine's own confidence.
   Adjustments: guessed (not labelled) fields x0.8; valid machine-readable zone sets name/expiry to 99;
   failed zone caps at 40; a name that matches the application gets +10; paystub arithmetic errors x0.7;
   a value the owner typed in is 100 and flagged as an owner edit.
   A document score is the average over the fields found, scaled by how many critical fields were found. */
const LOW_CONF=80;
const FIELD_SPEC={
 id:[{k:'kind',l:'Document',t:'text'},{k:'name',l:'Name',t:'text',c:1},{k:'expiry',l:'Expires',t:'date',c:1},{k:'mrzValid',l:'Machine-readable zone',t:'mrz'}],
 paystub:[{k:'employer',l:'Employer',t:'text',c:1},{k:'employee',l:'Employee',t:'text'},{k:'payDate',l:'Pay date',t:'date',c:1},{k:'freq',l:'Frequency',t:'freq',c:1},{k:'gross',l:'Gross (period)',t:'$',c:1},{k:'net',l:'Net pay',t:'$',c:1},{k:'ytd',l:'Gross year to date',t:'$'},{k:'deductions',l:'Total deductions',t:'$'},{k:'cpp',l:'CPP deducted',t:'$'},{k:'ei',l:'EI deducted',t:'$'},{k:'tax',l:'Income tax deducted',t:'$'},{k:'city',l:'Employer city',t:'text'},{k:'monthly',l:'Monthly gross (est.)',t:'derived'}],
 noa:[{k:'year',l:'Tax year',t:'num',c:1},{k:'totalIncome',l:'Total income',t:'$',c:1},{k:'netIncome',l:'Net income',t:'$'}],
 t4:[{k:'year',l:'Tax year',t:'num'},{k:'employer',l:'Employer',t:'text'},{k:'employee',l:'Employee',t:'text'},{k:'employment',l:'Employment income (box 14)',t:'$',c:1},{k:'tax',l:'Income tax deducted (box 22)',t:'$'}],
 letter:[{k:'employer',l:'Employer',t:'text',c:1},{k:'employee',l:'Employee named',t:'text'},{k:'title',l:'Position',t:'text',c:1},{k:'type',l:'Type',t:'text'},{k:'start',l:'Start date',t:'date',c:1},{k:'annual',l:'Annual pay (stated)',t:'$'},{k:'city',l:'Employer city',t:'text'},{k:'letterDate',l:'Letter date',t:'date'}],
 credit:[{k:'bureau',l:'Bureau',t:'text'},{k:'score',l:'Score',t:'num',c:1},{k:'reportDate',l:'Report date',t:'date',c:1},{k:'collections',l:'Collections',t:'num'},{k:'latePayments',l:'Late payments',t:'num'},{k:'inquiries',l:'Inquiries',t:'num'},{k:'publicRecords',l:'Public records',t:'num'}],
 bank:[{k:'period',l:'Period',t:'ro',get:f=>f.periodStart?f.periodStart+' to '+f.periodEnd:null},{k:'txCount',l:'Transactions read',t:'ro'},{k:'payrollCount',l:'Payroll deposits',t:'num',c:1},{k:'payrollMonthly',l:'Payroll per month (est., net)',t:'$'},{k:'nsf',l:'NSF / overdraft mentions',t:'num'}],
 lease:[{k:'landlord',l:'Landlord',t:'text',c:1},{k:'tenant',l:'Tenant',t:'text'},{k:'address',l:'Address',t:'text',c:1},{k:'rent',l:'Rent',t:'$',c:1},{k:'start',l:'Starts',t:'date'},{k:'end',l:'Ends',t:'date'}],
 osb:[{k:'result',l:'Result',t:'result',c:1},{k:'date',l:'Search date',t:'date',c:1},{k:'subject',l:'Name searched',t:'text'}],
 court:[{k:'result',l:'Result',t:'result',c:1},{k:'date',l:'Search date',t:'date',c:1},{k:'subject',l:'Name searched',t:'text'}],
 police:[{k:'kind',l:'Type',t:'text'},{k:'result',l:'Result',t:'result',c:1},{k:'date',l:'Date',t:'date',c:1},{k:'subject',l:'Name on certificate',t:'text'}],
 other:[]
};
const RESULT_LABEL={none:'No record found',found:'Record found: review it',unclear:'Unclear: read the document'};
const DIM_DOCS={identity:['id'],credit:['credit'],income:['paystub','noa','t4','letter','bank'],employment:['letter','paystub'],references:['lease'],bankruptcy:['osb'],court:['court'],police:['police']};
const DIM_NAME={identity:'Identity',credit:'Credit',income:'Income',employment:'Employment',references:'References',bankruptcy:'Bankruptcy',court:'Court records',police:'Police record check'};
function fmtMoney(v){ return '$'+Number(v).toLocaleString('en-CA',{minimumFractionDigits:2,maximumFractionDigits:2}); }
function specVal(sp,f){ return sp.get?sp.get(f):f[sp.k]; }
function fmtField(sp,f){ const v=specVal(sp,f); if(v==null||v==='') return null; if(sp.t==='$'||sp.t==='derived'&&sp.k==='monthly') return fmtMoney(v); if(sp.t==='freq') return FREQ_LABEL[v]||v; if(sp.t==='result') return RESULT_LABEL[v]||v; if(sp.t==='mrz') return v?'Valid':'Failed check'; return v; }
function fieldConfs(s,d){
  const base=d.method==='ocr'?(d.conf!=null?d.conf:65):97; const f=d.f, out={};
  (FIELD_SPEC[d.type]||[]).forEach(sp=>{
    if(sp.t==='ro'||sp.t==='mrz') return; const v=specVal(sp,f); if(v==null||v==='') return;
    let c=base;
    if(d.over&&d.over[sp.k]) c=100;
    else{
      if(d.guess&&d.guess[sp.k]) c*=0.8;
      if(d.type==='id'&&f.mrzValid===true&&(sp.k==='name'||sp.k==='expiry')) c=Math.max(c,99);
      if(d.type==='id'&&f.mrzValid===false) c=Math.min(c,40);
      if((sp.k==='name'||sp.k==='employee'||sp.k==='tenant')&&nameMatch(s.applicant.name,v)==='match') c=Math.min(100,c+10);
      if(d.type==='paystub'&&(d.notes||[]).some(n=>n.lvl==='bad')&&['gross','net','ytd'].includes(sp.k)) c*=0.7;
    }
    out[sp.k]=Math.round(Math.min(100,c));
  });
  if(out.monthly!=null){ out.monthly=Math.min(out.monthly,out.gross!=null?out.gross:out.monthly,out.freq!=null?out.freq:out.monthly); }
  return out;
}
function docScore(s,d){
  if(d.type==='other') return 0;
  const spec=(FIELD_SPEC[d.type]||[]).filter(x=>x.t!=='ro'&&x.t!=='mrz'&&x.t!=='derived'); const fc=fieldConfs(s,d);
  const found=spec.filter(x=>fc[x.k]!=null); if(!found.length) return 0;
  const crit=spec.filter(x=>x.c), cf=crit.filter(x=>fc[x.k]!=null).length; const avg=found.reduce((a,x)=>a+fc[x.k],0)/found.length;
  return Math.round(avg*(crit.length?cf/crit.length:1));
}
function docLow(s,d){ return d.type!=='other'&&docScore(s,d)<LOW_CONF; }
function confColor(n){ return n>=85?'var(--green)':n>=LOW_CONF?'var(--amber)':'var(--red)'; }
function confChip(n){ return `<span class="chip" style="background:${confColor(n)}">${n}%</span>`; }

/* ---------- manual verification and override, per section ---------- */
function dimLowDocs(s,key){ return (s.docs||[]).filter(d=>(DIM_DOCS[key]||[]).includes(d.type)&&docLow(s,d)); }
function dimEdited(s,key){ const out=[]; (s.docs||[]).filter(d=>(DIM_DOCS[key]||[]).includes(d.type)).forEach(d=>Object.keys(d.over||{}).forEach(k=>{ const sp=(FIELD_SPEC[d.type]||[]).find(x=>x.k===k); out.push({doc:d,label:(sp?sp.l:k),from:d.over[k].from,to:d.over[k].to}); })); return out; }
function manualState(s,key){ return (s.manual&&s.manual[key])||{}; }
function dimAccepted(s,key){ const m=manualState(s,key); return !!(m.verified||(m.override&&String(m.note||'').trim().length>=10)); }
function dimBlocked(s,key){ return dimLowDocs(s,key).length>0&&!dimAccepted(s,key); }
function manualBannerHtml(s,key){
  const low=dimLowDocs(s,key), ed=dimEdited(s,key); if(!low.length&&!ed.length) return '';
  const m=manualState(s,key), acc=dimAccepted(s,key), p='manual.'+key+'.';
  let h=`<div class="note" style="border-left:4px solid ${low.length&&!acc?'var(--red)':'var(--amber)'}">`;
  if(low.length){
    h+=`<b>${acc?'Low-confidence reading, accepted by you':'Low-confidence reading: manual verification needed'}</b><div>${low.map(d=>esc(DOC_TYPES[d.type])+' '+docScore(s,d)+'% (below '+LOW_CONF+'%)').join(' | ')}. Open the original, compare it with the values read, and fix any that are wrong in 3 · Documents.${acc?'':' The app will not fill this section from these documents until you do one of the following.'}</div>
    <label class="consent" style="margin:6px 0 0"><input type="checkbox" ${m.verified?'checked':''} data-onchange="setvR('${p}verified',this.checked)"><span>Manually verified: I compared these values with the original document and they are correct.</span></label>
    <label class="consent" style="margin:4px 0 0"><input type="checkbox" ${m.override?'checked':''} data-onchange="setvR('${p}override',this.checked)"><span>Override: proceed with the values as read. My reason is recorded in the report.</span></label>
    ${m.override?`<div class="field" style="margin:6px 0 0"><label>Reason for override (minimum 10 characters)</label><textarea rows="2" data-onchange="setvR('${p}note',this.value)">${esc(m.note||'')}</textarea></div>`:''}`;
  }
  if(ed.length) h+=`<div style="margin-top:6px"><b>Edited by you:</b> ${ed.map(e=>esc(e.label)+': '+esc(String(e.from===''?'(blank)':e.from))+' → '+esc(String(e.to===''?'(blank)':e.to))).join('; ')}</div>`;
  return h+'</div>';
}

/* ---------- section checklists (check marks) ---------- */
const MK={ok:['✓','var(--green)'],warn:['!','var(--amber)'],bad:['✕','var(--red)'],todo:['○','#8a8576'],info:['i','var(--muted)']};
function marksHtml(list){ return list.length?`<div class="marks" style="margin:8px 0">${list.map(c=>`<div style="display:flex;gap:8px;padding:2px 0;font-size:14px"><span style="flex:none;width:17px;height:17px;border-radius:9px;background:${MK[c.st][1]};color:#fff;font-size:12px;font-weight:700;display:inline-flex;align-items:center;justify-content:center">${MK[c.st][0]}</span><span>${esc(c.txt)}</span></div>`).join('')}</div>`:''; }
function sectionChecks(s,key){
  const D=s.docs||[], by=t=>D.filter(d=>d.type===t), out=[], add=(st,txt)=>out.push({st,txt}); const dm=DIMS.find(x=>x.key===key);
  const conf=s.docConfirm||{}; const status=dimStatus(s,key);
  if(dm&&dm.consent) add(consentOK(s,dm)?'ok':'todo','Applicant consent recorded');
  const confLine=(docs)=>{ docs.forEach(d=>{ const sc=docScore(s,d), low=docLow(s,d); add(!low?'ok':(dimAccepted(s,key)?'warn':'bad'),DOC_TYPES[d.type]+' read at '+sc+'% confidence'+(low?(dimAccepted(s,key)?' (accepted by you)':' (verify manually)'):'')); }); };
  if(key==='identity'){
    const d=by('id')[0]; add(d?'ok':'todo',d?'ID document added':'ID document not added yet');
    if(d){ const nm=nameMatch(s.applicant.name,d.f.name); add(nm==='match'?'ok':nm==='partial'?'warn':nm==='mismatch'?'bad':'todo','Name on the ID '+(nm==='match'?'matches the application':nm==='partial'?'partly matches the application':nm==='mismatch'?'does not match the application':'not compared'));
      add(!d.f.expiry?'warn':d.f.expiry<todayISO()?'todo':'ok',!d.f.expiry?'Expiry date not read':d.f.expiry<todayISO()?'ID expired '+d.f.expiry+': ask for a current ID':'ID not expired (to '+d.f.expiry+')');
      if(d.f.mrzValid!=null) add(d.f.mrzValid?'ok':'bad',d.f.mrzValid?'Machine-readable zone check digits valid':'Machine-readable zone check digits failed'); confLine([d]); }
    add(conf.idPhoto?'ok':'todo','ID photo compared with the applicant (you)');
  }
  if(key==='credit'){
    const d=by('credit')[0]; add(d?'ok':'todo',d?'Credit report added':'Credit report not added yet');
    if(s.credit.score!==''&&s.credit.score!=null) add('info',creditFactLine(s));
    if(d){ if(d.f.reportDate){ const a=ageDays(d.f.reportDate); add(a<=30?'ok':'warn','Report dated '+d.f.reportDate+(a<=30?' (within 30 days)':' ('+a+' days old)')); } else add('warn','Report date not read');
      add(d.nameHit===true?'ok':d.nameHit===false?'warn':'todo',d.nameHit===true?'Applicant name found in the report':d.nameHit===false?'Applicant name not found in the report text':'Name not compared'); confLine([d]); }
    const dc=s.docCheck; add(!dc?'todo':dc.tier==='clean'?'ok':dc.tier==='high'?'bad':'warn',!dc?'Authenticity check not run':'Authenticity check: '+DOCLIST_TIER[dc.tier]);
    add(isSourceVerified(s)?'ok':'todo','Confirmed at the source (live login or direct pull)');
  }
  if(key==='income'){
    const ps=by('paystub'); add(ps.length>=2?'ok':ps.length===1?'warn':'todo',ps.length>=2?ps.length+' paystubs added':ps.length===1?'Only one paystub added':'No paystubs added');
    if(ps.length){ add(ps.some(d=>(d.notes||[]).some(n=>n.lvl==='bad'))?'bad':'ok',ps.some(d=>(d.notes||[]).some(n=>n.lvl==='bad'))?'Paystub arithmetic does not add up':'Paystub arithmetic is consistent (gross, deductions, net, year to date)');
      add(ps.every(d=>d.f.payDate&&ageDays(d.f.payDate)<=60)?'ok':'warn',ps.every(d=>d.f.payDate&&ageDays(d.f.payDate)<=60)?'Paystubs are within 60 days':'A paystub is over 60 days old or undated'); }
    const lt=by('letter')[0]; if(lt&&lt.f.annual&&ps.length){ const m=ps.filter(d=>d.f.monthly); if(m.length){ const pa=m.reduce((a,d)=>a+d.f.monthly,0)/m.length*12; const df=Math.abs(lt.f.annual-pa)/pa; add(df>0.2?'warn':'ok',df>0.2?'Letter salary differs from paystubs by '+Math.round(df*100)+'%':'Letter salary agrees with paystubs'); } }
    const bk=by('bank')[0]; if(bk&&ps.length){ const nets=ps.map(d=>d.f.net).filter(Boolean); const hit=nets.some(n=>(bk.f.payroll||[]).some(p=>Math.abs(p.amt-n)/n<0.03)); if(nets.length) add(hit?'ok':'warn',hit?'A paystub net amount matches a bank payroll deposit':'No bank deposit matches a paystub net amount'); }
    const est=incomeEstimate(s); add(s.income.monthly!==''&&s.income.monthly!=null?'ok':(est?'warn':'todo'),s.income.monthly!==''&&s.income.monthly!=null?'Monthly income recorded ('+fmtMoney(s.income.monthly)+')':est?'Estimate ready, not applied yet':'No income documents read yet');
    confLine(D.filter(d=>DIM_DOCS.income.includes(d.type)));
  }
  if(key==='employment'){
    const lt=by('letter')[0], ps=by('paystub')[0]; add(lt||ps?'ok':'todo',lt||ps?'Employment letter or paystub added':'No employment document added');
    if(lt&&ps){ const same=orgSame(lt.f.employer,ps.f.employer); add(same===true?'ok':same===false?'bad':'todo',same===true?'Employer name agrees on letter and paystub':same===false?'Employer name differs between letter and paystub':'Employer names not compared'); }
    if(lt){ const nr=nameMatch(s.applicant.name,lt.f.employee); if(nr) add(nr==='match'?'ok':nr==='partial'?'warn':'bad','Name on the letter '+(nr==='match'?'matches':nr==='partial'?'partly matches':'does not match')+' the application'); }
    confLine(D.filter(d=>DIM_DOCS.employment.includes(d.type)));
    add(s.prelim?(s.prelim.result==='pass'?'ok':s.prelim.result==='fail'?'bad':'warn'):'todo',s.prelim?'Preliminary check (payslip + web): '+({pass:'passed',fail:'documents disagree',inconclusive:'inconclusive, email the employer'})[s.prelim.result]+' ('+s.prelim.score+'/100)':'Preliminary check (payslip + web) not run');
    add(s.mail&&s.mail.employer&&s.mail.employer.sentAt?'ok':'todo','Verification email sent to the employer');
    add(conf.employer?'ok':'todo','Employer confirmed directly (you)');
  }
  if(key==='references'){
    const ls=by('lease')[0]; add(ls?'ok':'todo',ls?'Previous lease on file':'No previous lease added (optional)'); if(ls) confLine([ls]);
    add(s.mail&&s.mail.landlord&&s.mail.landlord.sentAt?'ok':'todo','Reference email sent to the landlord');
    add(status!=='unchecked'?'ok':'todo','Landlord reference result recorded (you)');
  }
  if(key==='ltb'){ add(s.ltbAuto?'ok':'todo',s.ltbAuto?'Open-data search run '+fmtDate(s.ltbAuto.ranAt):'Open-data search not run'); if(s.ltbAuto) add(s.ltbAuto.flagged?'bad':'ok',s.ltbAuto.flagged?'Possible match found: review it':'No adverse match in the open data'); add(status!=='unchecked'?'ok':'todo','Result recorded'); }
  if(key==='court'||key==='bankruptcy'||key==='police'){
    const d=D.find(x=>(DIM_DOCS[key]||[]).includes(x.type)); const nm0={bankruptcy:'OSB search result',court:'Court search result',police:'Police record check'}[key];
    add(d?'ok':'todo',d?nm0+' added':nm0+' not added yet (do the official search yourself, or ask the applicant for the certificate)');
    if(d){ const sn=d.f.subject?nameMatch(s.applicant.name,d.f.subject):(d.nameHit===true?'match':d.nameHit===false?'notfound':null); add(sn==='match'?'ok':sn==='partial'?'warn':sn?'bad':'todo','Name on the document '+(sn==='match'?'matches the application':sn==='partial'?'partly matches':sn==='mismatch'||sn==='notfound'?'does not match or was not found':'not compared'));
      add(d.f.result==='none'?'ok':d.f.result==='found'?'bad':'warn','Result read: '+(RESULT_LABEL[d.f.result]||'not read'));
      if(d.f.date){ const a=ageDays(d.f.date); add(a<=30?'ok':'warn','Dated '+d.f.date+(a<=30?' (within 30 days)':' ('+a+' days old)')); }
      confLine([d]); }
    add(status!=='unchecked'?'ok':'todo','Result recorded in the check');
  }
  return out;
}
function sectionChecksHtml(s,key){ return marksHtml(sectionChecks(s,key)); }

/* ---------- cross-checks and estimates ---------- */
function ageDays(iso0){ return Math.round((Date.now()-new Date(iso0+'T12:00:00'))/86400000); }
function incomeEstimate(s){
  const D=s.docs||[]; const ps=D.filter(d=>d.type==='paystub'&&d.f.monthly);
  if(ps.length) return {monthly:Math.round(ps.reduce((a,d)=>a+d.f.monthly,0)/ps.length*100)/100,basis:'Paystubs ('+ps.length+'), gross pay annualized'};
  const l=D.find(d=>d.type==='letter'&&d.f.annual); if(l) return {monthly:Math.round(l.f.annual/12*100)/100,basis:'Employment letter, stated salary'};
  const n=D.find(d=>d.type==='noa'&&d.f.totalIncome); if(n) return {monthly:Math.round(n.f.totalIncome/12*100)/100,basis:'Notice of Assessment '+(n.f.year||'')+', total income / 12 (prior year)'};
  const t=D.find(d=>d.type==='t4'&&d.f.employment); if(t) return {monthly:Math.round(t.f.employment/12*100)/100,basis:'T4 '+(t.f.year||'')+', employment income / 12 (prior year)'};
  return null;
}
function docChecks(s){
  const D=s.docs||[]; const out=[]; const add=(lvl,txt,ids)=>out.push({lvl,txt,ids:ids||[]}); const app=s.applicant.name; const by=t=>D.filter(d=>d.type===t);
  D.forEach(d=>{
    const nm=d.f.name||d.f.employee||d.f.tenant; let r=null;
    if(nm&&app) r=nameMatch(app,nm); else if(d.nameHit===true) r='match'; else if(d.nameHit===false) r='notfound';
    const L=DOC_TYPES[d.type];
    if(d.type!=='other'){
      if(r==='match') add('ok',L+': name matches the application.',[d.id]);
      else if(r==='partial') add('warn',L+': name only partly matches ("'+(nm||'')+'"). Compare by eye.',[d.id]);
      else if(r==='mismatch') add('bad',L+': the applicant\'s name does not match (document says "'+nm+'").',[d.id]);
      else if(r==='notfound') add('warn',L+': the applicant\'s name was not found in the text. Check the document by eye.',[d.id]);
    }
    (d.notes||[]).forEach(n=>add(n.lvl,L+': '+n.txt,[d.id]));
    if(d.auth&&d.auth.tier==='high') add('bad',L+' "'+d.fileName+'": signs of editing ('+d.auth.flags.filter(x=>x.level!=='info').map(x=>x.title).join('; ')+').',[d.id]);
    else if(d.auth&&d.auth.tier==='warn') add('warn',L+' "'+d.fileName+'": '+d.auth.flags.filter(x=>x.level!=='info').map(x=>x.title).join('; ')+'.',[d.id]);
    else if(d.auth&&d.auth.tier==='clean') add('ok',L+': no signs of editing in the file history.',[d.id]);
    if(['osb','court','police'].includes(d.type)){ if(d.f.result==='found') add('warn',L+': the document reports a record. Read it yourself; this is for your review, not an automatic decision.',[d.id]); else if(d.f.result==='none') add('ok',L+': reports no record.',[d.id]); else add('warn',L+': the result could not be read clearly.',[d.id]); if(d.f.date&&ageDays(d.f.date)>30) add('warn',L+' is dated '+d.f.date+' (more than 30 days old).',[d.id]); }
    if(d.type==='other') add('warn','"'+d.fileName+'" was not recognized. Choose its type in the list, or remove it.',[d.id]);
  });
  const idd=by('id')[0];
  if(!idd) add('info','No ID uploaded yet.'); else {
    if(idd.f.mrzValid===false) add('bad','ID: the machine-readable zone failed its check digits, which usually means a misread or an altered document.',[idd.id]);
    else if(idd.f.mrzValid===true) add('ok','ID: machine-readable zone check digits are valid.',[idd.id]);
    if(!idd.f.expiry) add('warn','ID: expiry date could not be read.',[idd.id]); else if(idd.f.expiry<todayISO()) add('todo','ID: expired on '+idd.f.expiry+'. Ask for a current ID.',[idd.id]); else if(ageDays(idd.f.expiry)>-60) add('warn','ID: expires soon ('+idd.f.expiry+').',[idd.id]); else add('ok','ID: not expired (expires '+idd.f.expiry+').',[idd.id]);
  }
  const ps=by('paystub');
  if(ps.length===1) add('warn','Only one paystub. Two or three consecutive stubs are a better basis.',[ps[0].id]);
  ps.forEach(d=>{ if(d.f.payDate&&ageDays(d.f.payDate)>60) add('warn','Paystub dated '+d.f.payDate+' is more than 60 days old.',[d.id]); else if(d.f.payDate) add('ok','Paystub dated '+d.f.payDate+' is recent.',[d.id]); if(!d.f.gross) add('warn','Paystub "'+d.fileName+'": gross pay could not be read.',[d.id]); if(d.f.gross&&!(d.notes||[]).some(n=>n.lvl==='bad')&&d.f.net) add('ok','Paystub: gross, deductions, net and year-to-date are consistent.',[d.id]); });
  const lt=by('letter')[0];
  if(lt&&ps.length){ const same=orgSame(lt.f.employer,ps[0].f.employer); if(same===true) add('ok','Employer name on the letter and the paystub agree.',[lt.id,ps[0].id]); else if(same===false) add('bad','Employer on the letter ("'+lt.f.employer+'") differs from the paystub ("'+ps[0].f.employer+'").',[lt.id,ps[0].id]); }
  if(lt&&lt.f.annual&&ps.filter(d=>d.f.monthly).length){ const m=ps.filter(d=>d.f.monthly); const pa=m.reduce((a,d)=>a+d.f.monthly,0)/m.length*12; const diff=Math.abs(lt.f.annual-pa)/pa; if(diff>0.2) add('warn','Salary on the letter ($'+Math.round(lt.f.annual).toLocaleString()+'/yr) differs by '+Math.round(diff*100)+'% from the paystub ($'+Math.round(pa).toLocaleString()+'/yr).',[lt.id]); else add('ok','Salary on the letter is consistent with the paystub.',[lt.id]); }
  if(lt&&lt.f.phone) add('info','Employment letter lists '+lt.f.phone+'. Do not rely on it: look up the employer\'s published number yourself.',[lt.id]);
  const bk=by('bank')[0];
  if(bk&&ps.length&&bk.f.payroll&&bk.f.payroll.length){ const nets=ps.map(d=>d.f.net).filter(Boolean); const hit=nets.some(n=>bk.f.payroll.some(p=>Math.abs(p.amt-n)/n<0.03)); if(nets.length){ if(hit) add('ok','A paystub net amount matches a payroll deposit on the bank statement.',[bk.id]); else add('warn','No payroll deposit on the bank statement matches a paystub net amount.',[bk.id]); } }
  else if(bk&&ps.length&&!(bk.f.payroll&&bk.f.payroll.length)) add('warn','Bank statement shows no payroll-type deposits to compare with the paystubs.',[bk.id]);
  if(bk&&bk.f.nsf&&!(bk.notes||[]).length) add('warn','Bank statement: '+bk.f.nsf+' NSF/overdraft mention(s).',[bk.id]);
  const pa2=ps.filter(d=>d.f.monthly); const noa=by('noa')[0], t4=by('t4')[0];
  if(pa2.length&&(noa||t4)){ const yr=(noa&&noa.f.totalIncome)||(t4&&t4.f.employment); const cur12=pa2.reduce((a,d)=>a+d.f.monthly,0)/pa2.length*12; if(yr) add('info','Last tax year income $'+Math.round(yr).toLocaleString()+' vs current paystub pace $'+Math.round(cur12).toLocaleString()+'/yr.',[(noa||t4).id]); }
  const cr=by('credit')[0];
  if(cr){ if(cr.f.reportDate){ const a=ageDays(cr.f.reportDate); if(a>30) add('warn','Credit report is '+a+' days old. Ask for one from the last 30 days.',[cr.id]); else add('ok','Credit report is recent ('+cr.f.reportDate+').',[cr.id]); } else add('warn','Credit report date could not be read.',[cr.id]);
    if(cr.f.score==null) add('warn','Credit score could not be read from the report.',[cr.id]); else add('ok','Credit score read from the report ('+cr.f.score+').',[cr.id]); if(cr.f.bankruptcy) add('warn','Credit report mentions bankruptcy or a consumer proposal. Review the report itself.',[cr.id]); if(cr.f.collections>0) add('warn','Credit report shows '+cr.f.collections+' collection item(s).',[cr.id]); }
  D.forEach(d=>{ if(d.type==='other') return; const sc=docScore(s,d); if(sc<LOW_CONF) add('warn',DOC_TYPES[d.type]+' "'+d.fileName+'": reading confidence is '+sc+'% (below '+LOW_CONF+'%). Verify manually in the section it feeds.',[d.id]); else add('ok',DOC_TYPES[d.type]+': read at '+sc+'% confidence.',[d.id]); });
  const missing=[]; if(!idd) missing.push('ID'); if(!ps.length&&!lt&&!noa&&!t4) missing.push('income proof (paystubs, employment letter, or tax slip)'); if(!cr) missing.push('credit report');
  if(missing.length) add('info','Not provided yet: '+missing.join(', ')+'.');
  return out;
}
function docFieldRows(d){ return (FIELD_SPEC[d.type]||[]).map(sp=>[sp.l,fmtField(sp,d.f)]); }
function docSummary(s,d){ const f=docFieldRows(d).filter(r=>r[1]!=null).slice(0,6).map(r=>r[0]+': '+r[1]).join(' | '); return 'Confidence '+docScore(s,d)+'%'+(Object.keys(d.over||{}).length?' (edited by owner: '+Object.keys(d.over).join(', ')+')':'')+(f?' | '+f:''); }
function manualSummary(s){
  const out=[]; Object.keys(DIM_DOCS).forEach(k=>{ const low=dimLowDocs(s,k), ed=dimEdited(s,k); if(!low.length&&!ed.length) return; const m=manualState(s,k);
    let st=''; if(low.length) st=m.verified?'low confidence, manually verified by owner':(m.override&&String(m.note||'').trim().length>=10)?'low confidence, owner override: '+m.note.trim():'low confidence, NOT yet verified'; if(ed.length) st+=(st?'; ':'')+'values edited by owner ('+ed.map(e=>e.label).join(', ')+')'; out.push({section:DIM_NAME[k],state:st}); });
  return out;
}

/* ---------- owner edits ---------- */
function rederive(d){
  if(d.type==='paystub'){ d.notes=paystubDerive(d.f); }
  if(d.type==='letter'&&d.f.annual!=null) d.f.payText='$'+Number(d.f.annual).toLocaleString()+' per year';
}
function setDocField(id,k,raw){
  const s=cur(); const d=(s.docs||[]).find(x=>x.id===id); if(!d) return; const sp=(FIELD_SPEC[d.type]||[]).find(x=>x.k===k); if(!sp) return;
  let v=String(raw).trim();
  if(sp.t==='$'||sp.t==='num'){ if(v===''){ v=null; } else { const n=dnum(v); if(n==null){ toast('Enter a number'); render(); return; } v=n; } }
  else if(sp.t==='date'){ if(v===''){ v=null; } else if(!/^\d{4}-\d{2}-\d{2}$/.test(v)){ const dd=firstDate(v); if(!dd){ toast('Use the date format YYYY-MM-DD'); render(); return; } v=dd; } }
  else if(sp.t==='freq'||sp.t==='result'){ v=v||null; }
  else if(v==='') v=null;
  const prior=(d.over&&d.over[k])?d.over[k].from:(d.f[k]==null?'':d.f[k]);
  if(String(prior)===String(v==null?'':v)){ if(d.over&&d.over[k]) delete d.over[k]; d.f[k]=v==null?undefined:v; rederive(d); s.updatedAt=nowISO(); save(); render(); return; }
  d.over=d.over||{}; d.over[k]={from:prior,to:v==null?'':v,at:nowISO()}; d.f[k]=v==null?undefined:v; rederive(d);
  logAudit({type:'field_corrected', ref:'screening:'+s.id, docType:d.type, field:k}); auditSignalsRun(s); // field name only (6a)
  s.updatedAt=nowISO(); save(); render(); toast('Value edited. It is flagged as an owner edit.');
}
function resetDocField(id,k){ const s=cur(); const d=(s.docs||[]).find(x=>x.id===id); if(!d||!d.over||!d.over[k]) return; const f=d.over[k].from; d.f[k]=(f===''||f==null)?undefined:f; delete d.over[k]; rederive(d); logAudit({type:'field_corrected', ref:'screening:'+s.id, docType:d.type, field:k, reset:true}); auditSignalsRun(s); s.updatedAt=nowISO(); save(); render(); }

/* ---------- apply to checks ---------- */
async function applyDocs(){
  const s=cur(); if(!s) return; const D=s.docs||[]; const by=t=>D.filter(d=>d.type===t); const log=[]; const today=todayISO();
  const conf=s.docConfirm||{}; const cons=k=>!!(s.consents&&s.consents[k]&&s.consents[k].given);
  s.checks=s.checks||{};
  const blocked=(key,label)=>{ if(dimBlocked(s,key)){ log.push(label+': skipped, '+dimLowDocs(s,key).map(d=>DOC_TYPES[d.type]+' '+docScore(s,d)+'%').join(', ')+' is below '+LOW_CONF+'%. Verify manually or override in that section first.'); return true; } return false; };
  const idd=by('id')[0];
  if(idd&&!blocked('identity','Identity')){
    const nm=nameMatch(s.applicant.name,idd.f.name), exp=idd.f.expiry, expired=!!exp&&exp<today, bad=idd.f.mrzValid===false;
    const ok=nm==='match'&&!!exp&&!expired&&!bad;
    const status=(nm==='mismatch'||bad)?'concern':(ok&&conf.idPhoto?'clear':'unchecked');
    s.checks.identity={status,auto:true,source:'ID copy supplied by applicant',date:today,note:'Auto-read from '+(idd.f.kind||'ID')+' copy ('+docScore(s,idd)+'% confidence'+(dimAccepted(s,'identity')&&dimLowDocs(s,'identity').length?', accepted by owner':'')+'): name '+(nm||'not read')+', '+(exp?'expires '+exp+(expired?' (expired: ask for a current ID)':''):'expiry not read')+(bad?'; machine-readable zone failed its check digits':'')+'.'+(ok&&!conf.idPhoto?' Tick "I compared the ID photo with the applicant" to mark this clear.':'')};
    log.push('Identity: '+(status==='clear'?'no issue found, waiting for your mark':status==='concern'?'to review, name or machine-readable zone':expired?'the ID has expired, ask for a current one':'noted, waiting for your photo comparison'));
  }
  const cr=by('credit')[0];
  if(cr){
    if(!cons('credit')) log.push('Credit: skipped, record the credit-check consent first');
    else if(!blocked('credit','Credit')){
      if(cr.f.score!=null){ s.credit.score=String(cr.f.score); s.credit.autoFrom=cr.id; }
      const bureau=cr.f.bureau==='TransUnion'?'TransUnion Canada':'Equifax Canada';
      const pullMode=s.credit.pullMode||'applicant';
      const srcLabel=pullMode==='owner'?((CREDIT_PROVIDERS[s.credit.providerIdx!=null?s.credit.providerIdx:0]||CREDIT_PROVIDERS[0]).name):bureau+' (applicant-supplied)';
      s.checks.credit={status:'unchecked',source:srcLabel,date:cr.f.reportDate||today,note:'Auto-read from uploaded report ('+docScore(s,cr)+'% confidence)'+(cr.f.score==null?'; score could not be read, enter it':'')+(cr.f.collections?'; '+cr.f.collections+' collection item(s)':'')+'.'};
      log.push('Credit: '+(cr.f.score!=null?'score '+cr.f.score+' filled in':'score not found'));
      const mem=DOC_MEM[cr.id];
      if(mem&&mem.file&&/\.pdf$/i.test(cr.fileName)){ try{ await runDocCheck(mem.file); log.push('Credit report authenticity check run'); }catch(e){} }
    }
  }
  const est=incomeEstimate(s);
  if(est&&!incomeAllowed(s)) log.push('Income: skipped, income can be recorded only when the locked criteria include a credit check, references and rental history');
  else if(est){ if(!cons('credit')) log.push('Income: skipped, income is collected alongside the credit check (consent needed)'); else if(!blocked('income','Income')){ s.income.monthly=String(est.monthly); s.income.basis=est.basis+(dimEdited(s,'income').length?', with owner edits':''); log.push('Income: '+fmtMoney(est.monthly)+'/month ('+est.basis+') recorded.'); } }
  const autoNote=c=>!c||!c.note||/^Auto-read/.test(c.note);
  if(est&&incomeAllowed(s)&&cons('credit')&&!dimBlocked(s,'income')){
    const used=[['paystub','Recent paystubs'],['letter','Employment letter'],['noa','CRA Notice of Assessment'],['t4','T4 slip'],['bank','Bank statements']].filter(([ty])=>by(ty).length);
    const dates=[].concat(by('paystub').map(d=>d.f.payDate),by('bank').map(d=>d.f.periodEnd)).filter(Boolean).sort();
    const prev=s.checks.income||{};
    if(autoNote(prev)) s.checks.income=Object.assign({},prev,{source:used.map(x=>x[1]).join(' + '),date:dates.length?dates[dates.length-1]:today,note:'Auto-read from '+used.map(x=>x[1].toLowerCase()).join(', ')+': '+fmtMoney(est.monthly)+'/month ('+est.basis+'). Recorded as evidence; LEASE does not compare income with the rent.'});
  }
  const lt=by('letter')[0], ps=by('paystub')[0];
  if(lt||ps){
    if(!cons('employment')) log.push('Employment: skipped, record the employer-contact consent first');
    else if(!blocked('employment','Employment')){
      setBusy('Checking the employer online...'); try{ await computePrelim(s); }catch(e){ console.error(e); }
      const ev=employmentEvidence(s); const emp=(lt&&lt.f.employer)||(ps&&ps.f.employer)||'';
      s.checks.employment={status:ev.status,source:ev.source,date:today,note:ev.note,prelim:ev.prelim,auto:!ev.confirmed};
      s.mail=s.mail||{}; const e0=s.mail.employer||(s.mail.employer={}); if(!e0.org&&emp) e0.org=emp; if(!e0.title&&lt&&lt.f.title) e0.title=lt.f.title; if(!e0.start&&lt&&lt.f.start) e0.start=lt.f.start;
      log.push('Employment: '+ev.log+(s.prelim?' (preliminary score '+s.prelim.score+'/100)':''));
    }
  }
  [['osb','bankruptcy','public','OSB Bankruptcy and Insolvency search','Bankruptcy'],['court','court','public','Ontario Courts Public Portal (Toronto region)','Court records'],['police','police','police','Applicant-obtained police record check','Police record check']].forEach(([ty,key,cn,src,lab])=>{
    const d=by(ty)[0]; if(!d) return; if(!cons(cn)) { log.push(lab+': skipped, record the matching consent first'); return; } if(blocked(key,lab)) return;
    const sn=d.f.subject?nameMatch(s.applicant.name,d.f.subject):(d.nameHit===true?'match':d.nameHit===false?'notfound':null); const fresh=d.f.date&&ageDays(d.f.date)<=30;
    const status=d.f.result==='found'?'concern':(d.f.result==='none'&&(sn==='match')&&fresh?'clear':'unchecked');
    s.checks[key]={status,auto:true,source:src,date:d.f.date||today,note:'Auto-read from the uploaded document ('+docScore(s,d)+'% confidence): '+(RESULT_LABEL[d.f.result]||'result not read')+(sn&&sn!=='match'?'; name '+(sn==='partial'?'partly matches':'does not match or was not found'):'')+(d.f.date&&!fresh?'; dated '+d.f.date+' (over 30 days)':'')+'.'};
    log.push(lab+': '+(status==='clear'?'no record reported, waiting for your review':status==='concern'?'a record is reported: review it':'noted, pending (name or date needs your check)'));
  });
  const ls=by('lease')[0];
  if(ls){ const prev=s.checks.references||{}; if(autoNote(prev)) s.checks.references=Object.assign({status:'unchecked'},prev,{source:'Previous lease supplied by applicant',date:ls.f.end||today,note:'Auto-read from the previous lease ('+docScore(s,ls)+'% confidence): landlord '+(ls.f.landlord||'not read')+', '+(ls.f.address||'address not read')+(ls.f.rent?', rent '+fmtMoney(ls.f.rent):'')+(ls.f.start?', from '+ls.f.start:'')+(ls.f.end?' to '+ls.f.end:'')+'. A lease shows tenancy, not conduct: contact the landlord to confirm.'}); }
  if(idd&&idd.f.name){ if(!s.applicant.name){ s.applicant.name=idd.f.name; log.push('Applicant name filled in from the ID'); } else { const a=String(s.applicant.name).trim().toLowerCase(), b=String(idd.f.name).trim().toLowerCase(); if(a!==b&&nameMatch(s.applicant.name,idd.f.name)!=='mismatch'){ s.pack=s.pack||{}; const have=String(s.pack.prev||''); if(!have.toLowerCase().includes(b)){ s.pack.prev=(have?have+'; ':'')+idd.f.name; log.push('Name on the ID added as a name to search: '+idd.f.name); } } } }
  if(ls){ s.mail=s.mail||{}; const l0=s.mail.landlord||(s.mail.landlord={}); if(!l0.org&&ls.f.landlord) l0.org=ls.f.landlord; if(!l0.address&&ls.f.address) l0.address=ls.f.address; if(!l0.from&&ls.f.start) l0.from=ls.f.start; if(!l0.to&&ls.f.end) l0.to=ls.f.end; log.push('Rental history: landlord email panel prefilled from the lease. A lease is not a reference, so contact the landlord.'); }
  if(!log.length) log.push('Nothing to apply yet. Add documents first.');
  DOC_ST.applied=log; auditSignalsRun(s); s.updatedAt=nowISO(); save(); render(); toast('Applied to the checks');
}

/* ---------- panel ---------- */
function privacyBannerHtml(){
  return `<div role="note" style="background:#E3EFE7;border:2px solid var(--green);border-radius:4px;padding:12px 14px;margin:0 0 12px">
    <div style="font-weight:700;font-size:16px;color:#1f4a35;display:flex;align-items:center;gap:8px">${lineIcon('lock',18)}Your uploaded data stays in your browser at all times.</div>
    <div style="margin-top:4px"><b>Uploaded files are never transmitted to any server and the files themselves are never saved.</b> They are read on this device and discarded. Only the extracted fields (names, amounts, dates) are kept, in this browser's own storage on your device, until you delete the screening. They are not sent to us or anyone else.</div>
    <div class="hint" style="margin:6px 0 0">The only things that leave your device are public lookups that contain no applicant data: the employer's name and city for the web search, and downloads of the OCR and PDF tools and the public LTB catalogue.</div></div>`;
}
function docCardHtml(s,d){
  const sc=docScore(s,d), fc=fieldConfs(s,d), low=docLow(s,d); const spec=FIELD_SPEC[d.type]||[];
  const feeds=Object.keys(DIM_DOCS).filter(k=>DIM_DOCS[k].includes(d.type));
  const fields=spec.filter(sp=>!(sp.t==='mrz'&&d.f[sp.k]==null)).map(sp=>{
    const v=specVal(sp,d.f); const edited=d.over&&d.over[sp.k]; const c=fc[sp.k];
    let input;
    if(sp.t==='ro'||sp.t==='mrz'||sp.t==='derived') input=`<div style="padding:7px 0;${v==null||v===''?'color:var(--amber)':''}">${v==null||v===''?'not found':esc(fmtField(sp,d.f))}</div>`;
    else if(sp.t==='result') input=`<select data-onchange="setDocField('${d.id}','${sp.k}',this.value)"><option value="">not found</option>${Object.keys(RESULT_LABEL).map(k=>`<option value="${k}" ${d.f[sp.k]===k?'selected':''}>${RESULT_LABEL[k]}</option>`).join('')}</select>`;
    else if(sp.t==='freq') input=`<select data-onchange="setDocField('${d.id}','${sp.k}',this.value)"><option value="">not found</option>${Object.keys(FREQ_LABEL).map(k=>`<option value="${k}" ${d.f[sp.k]===k?'selected':''}>${FREQ_LABEL[k]}</option>`).join('')}</select>`;
    else input=`<input type="text" value="${esc(v==null?'':v)}" placeholder="not found" style="${(v==null||v==='')?'border-color:var(--amber)':''}" data-onchange="setDocField('${d.id}','${sp.k}',this.value)">`;
    return `<div><div class="hint" style="margin:0 0 2px;text-transform:uppercase;font-size:12px;letter-spacing:.04em;display:flex;justify-content:space-between;gap:6px"><span>${esc(sp.l)}${sp.c?' *':''}</span><span>${c!=null?`<b style="color:${confColor(c)}">${c}%</b>`:''}</span></div>${input}${edited?`<div class="hint" style="margin:2px 0 0;color:var(--amber)">Edited by you (was ${esc(String(edited.from===''?'blank':edited.from))}) <a class="tap-link" href="#" data-onclick="resetDocField('${d.id}','${sp.k}');return false">undo</a></div>`:''}</div>`;
  }).join('');
  const marks=docChecks(s).filter(c=>c.ids.includes(d.id)).map(c=>({st:c.lvl,txt:c.txt}));
  const coll=DOC_ST.cardCollapsed.has(d.id);
  const alertDot=low||marks.some(m=>m.st==='bad')||marks.some(m=>m.st==='warn');
  return `<div class="dim" style="${low?'border-color:var(--red)':''}">
    <div class="dim-h">
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0">
        <b>${esc(DOC_TYPES[d.type])}</b> ${d.type==='other'?'':confChip(sc)}
        <span class="badge" style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(d.fileName)} · ${d.method==='ocr'?'read by '+(d.ocrLabel||'OCR')+' (engine '+(d.conf!=null?d.conf:'?')+'%)':'text read'}</span>
        ${coll&&alertDot?`<span style="color:var(--amber);display:inline-flex" role="img" aria-label="Needs review" title="Needs review">${lineIcon('alert',14)}</span>`:''}
      </div>
      <div class="actions noprint" style="display:flex;gap:6px;align-items:center">
        <button class="small" data-onclick="toggleDocCard('${d.id}')">${coll?'Expand ▾':'Collapse ▴'}</button>
        <select style="width:auto" data-onchange="reclassifyDoc('${d.id}',this.value)">${Object.keys(DOC_TYPES).map(k=>`<option value="${k}" ${d.type===k?'selected':''}>${esc(DOC_TYPES[k])}</option>`).join('')}</select>
        <button class="small danger" data-onclick="removeDoc('${d.id}')">Remove</button>
      </div>
    </div>
    ${coll?'':`
    ${low?`<div class="note" style="border-left:4px solid var(--red)"><b>Low confidence (${sc}%).</b> Compare each value with the original and fix any that are wrong. Then mark the section manually verified${feeds.length?' ('+feeds.map(k=>DIM_NAME[k]).join(', ')+')':''}.</div>`:''}
    ${spec.length?`<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px 14px;margin-top:8px">${fields}</div><div class="hint" style="margin-top:6px">* critical field. Percentages show how sure the reader is of each value. Type over a value to correct it; it is then flagged as an owner edit.</div>`:''}
    ${marksHtml(marks)}
    ${d.auth&&d.auth.flags.length?`<div class="hint">File check: ${d.auth.flags.map(x=>esc(x.title)).join('; ')}</div>`:''}
    ${typeof pipelineDocHtml==='function'?pipelineDocHtml(s,d):''}
    `}
  </div>`;
}

/* ---------- Checklist of documents to collect ---------- */
const DOC_LIST=[
  {type:'id',tier:'req',name:'Government photo ID',eg:'Ontario driver licence, passport, or permanent resident card',feeds:['identity'],from:'Applicant'},
  {type:'credit',tier:'req',name:'Credit report',eg:'Equifax or TransUnion PDF, no older than 30 days',feeds:['credit'],from:'Applicant (needs their credit consent)'},
  {type:'paystub',tier:'req',name:'Recent paystubs (2 or more)',eg:'Latest two or three pay periods',feeds:['income','employment'],from:'Applicant',alt:['noa','t4']},
  {type:'letter',tier:'rec',name:'Employment letter',eg:'Employer, role, start date, pay, on letterhead',feeds:['employment','income'],from:'Applicant or employer'},
  {type:'bank',tier:'req',name:'Bank statement (last 1 to 3 months)',eg:'PDF or CSV, shows pay deposits',feeds:['income','employment'],from:'Applicant'},
  {type:'lease',tier:'ref',name:'Previous lease or landlord letter',eg:'Shows address, rent and dates',feeds:['references'],from:'Applicant'},
  {type:'noa',tier:'opt',name:'CRA Notice of Assessment',eg:'Latest year; useful for self-employed',feeds:['income'],from:'Applicant (CRA My Account)'},
  {type:'t4',tier:'opt',name:'T4 slip',eg:'Latest tax year',feeds:['income'],from:'Applicant'},
  {type:'osb',tier:'opt',name:'OSB insolvency search result',eg:'Result you obtained from the federal records search',feeds:['bankruptcy'],from:'You (needs public-records consent)'},
  {type:'court',tier:'opt',name:'Court records search result',eg:'Ontario Courts portal or Justice Services Online result',feeds:['court'],from:'You (needs public-records consent)'},
  {type:'police',tier:'opt',name:'Police record check',eg:'Check the applicant obtained, only if they offer it',feeds:['police'],from:'Applicant (needs their consent)'}
];
function docListState(s){
  const D=s.docs||[];
  return DOC_LIST.map(r=>{
    const mine=D.filter(d=>d.type===r.type); const altHave=(r.alt||[]).some(a=>D.some(d=>d.type===a));
    const low=mine.some(d=>docLow(s,d));
    let tier=r.tier==='ref'?(s.criteria&&s.criteria.refRequired?'req':'rec'):r.tier;
    // ADR-005 5d: a screening under a unit policy asks for exactly the policy's documents.
    if(Array.isArray(s.requiredDocs)) tier=s.requiredDocs.includes(r.type)?'req':(tier==='req'?'rec':tier);
    return Object.assign({},r,{tier,count:mine.length,have:mine.length>0,altHave,low});
  });
}
const DOCLIST_TIER={req:'Needed',rec:'Recommended',opt:'Optional'};
const DOC_SHORT={id:'Photo ID',credit:'Credit',paystub:'Paystubs',letter:'Emp. letter',bank:'Bank stmt',lease:'Prev. lease',noa:'NOA',t4:'T4',osb:'Insolvency',court:'Court',police:'Police'};
function docNavHtml(s){
  const rows=docListState(s); const cur=DOC_ST.docTab||'all';
  const dot=(r)=>{
    const c=r.have||r.altHave?(r.low?'var(--amber)':'var(--green)'):'var(--line)';
    return `<span style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${c};flex:none;margin-right:3px"></span>`;
  };
  const btn=(r)=>`<button role="tab" class="${cur===r.type?'on':''}" data-onclick="goDocTab('${r.type}')">
    ${dot(r)}${esc(DOC_SHORT[r.type]||r.name)}${r.count?`<span class="badge" style="margin:0 0 0 4px;padding:0 4px">${r.count}</span>`:''}
  </button>`;
  const need=rows.filter(r=>r.tier==='req');
  const more=rows.filter(r=>r.tier!=='req');
  const haveN=need.filter(r=>r.have||r.altHave).length;
  return `<div style="margin:10px 0 4px">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
      <span class="sec-no">Needed <span class="badge" style="margin-left:4px">${haveN}/${need.length}</span></span>
    </div>
    <div class="dimnav" role="tablist">${need.map(btn).join('')}</div>
    <div style="margin-top:6px"><span class="sec-no">Also helpful</span></div>
    <div class="dimnav" role="tablist">${more.map(btn).join('')}<button role="tab" class="${cur==='all'?'on':''}" data-onclick="goDocTab('all')">All</button></div>
  </div>`;
}
function docChecklistHtml(s){
  const rows=docListState(s); const need=rows.filter(r=>r.tier==='req'); const more=rows.filter(r=>r.tier!=='req');
  const haveN=need.filter(r=>r.have||r.altHave).length;
  const short={id:'Photo ID',credit:'Credit report',paystub:'Paystubs',letter:'Employment letter',bank:'Bank statement',lease:'Previous lease or landlord letter',noa:'Notice of Assessment',t4:'T4 slip',osb:'Insolvency search result',court:'Court search result',police:'Police record check'};
  const detail=r=>{ const D=(s.docs||[]).filter(d=>d.type===r.type); if(!D.length) return r.altHave?'covered':'added'; const f=D[0].f||{}; const n=D.length>1?D.length+' files · ':'';
    const m={id:()=>f.expiry?'expires '+f.expiry:'', paystub:()=>{ const ds=D.map(d=>d.f.payDate).filter(Boolean).sort(); return ds.length?'latest '+ds[ds.length-1]:''; }, credit:()=>(f.score!=null?'score '+f.score:'')+(f.reportDate?' · '+f.reportDate:''), bank:()=>f.periodStart?f.periodStart+' to '+f.periodEnd:'', letter:()=>f.employer||'', lease:()=>f.end?'ends '+f.end:'', noa:()=>f.year?'tax year '+f.year:'', t4:()=>f.year?'tax year '+f.year:'', osb:()=>(RESULT_LABEL[f.result]||'')+(f.date?' · '+f.date:''), court:()=>(RESULT_LABEL[f.result]||'')+(f.date?' · '+f.date:''), police:()=>(RESULT_LABEL[f.result]||'')+(f.date?' · '+f.date:'')};
    const x=(m[r.type]||(()=>''))(); return n+(x||'added'); };
  const row=r=>{ const ok=r.have||r.altHave; const dot=`<span style="display:inline-flex;flex:none;width:18px;height:18px;border-radius:50%;border:2px solid ${ok?(r.low?'var(--amber)':'var(--green)'):'var(--line)'};background:${ok?(r.low?'var(--amber)':'var(--green)'):'#fff'};color:#fff;font-size:12px;font-weight:700;align-items:center;justify-content:center">${ok?(r.low?'!':'✓'):''}</span>`;
    const uploadBtn=`<label class="file-btn${ok?'':' primary'}">${ok?'Add more':'Upload'}<input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.bmp,application/pdf,image/*" style="display:none" data-onchange="readDocFilesTab(this.files,'${r.type}');this.value=''"></label>`;
    return `<li style="display:flex;gap:8px;align-items:center;padding:5px 0;border-bottom:1px solid var(--line)">${dot}<span style="${ok?'':'font-weight:600'};flex:1;min-width:0">${esc(short[r.type]||r.name)}</span><span class="hint" style="margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:120px">${ok?(r.low?'check it · ':'')+esc(detail(r)):esc(r.feeds.map(k=>DIM_NAME[k]).join(', '))}</span>${uploadBtn}</li>`; };
  return `<div class="doclist" style="margin:10px 0 14px;border:1px solid var(--line);border-radius:4px;background:#fff;padding:10px 12px">
    <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px"><b>Must-have documents</b><span class="badge" style="margin:0">${haveN} of ${need.length} added</span></div>
    <ul style="list-style:none;margin:0;padding:0">${need.map(row).join('')}</ul>
    <details style="margin-top:8px"><summary style="cursor:pointer;font-size:14px;color:var(--muted)">Also helpful (${more.length})</summary><ul style="list-style:none;margin:4px 0 0;padding:0">${more.map(r=>{ const ok=r.have||r.altHave; const dot=`<span style="display:inline-flex;flex:none;width:14px;height:14px;border-radius:50%;border:2px solid ${ok?'var(--green)':'var(--line)'};background:${ok?'var(--green)':'#fff'};color:#fff;font-size:12px;font-weight:700;align-items:center;justify-content:center">${ok?'✓':''}</span>`; return `<li style="display:flex;gap:8px;align-items:center;padding:4px 0">${dot}<span style="flex:1">${esc(short[r.type]||r.name)}</span><span class="hint" style="margin:0">${ok?esc(detail(r)):esc(r.feeds.map(k=>DIM_NAME[k]).join(', '))}</span></li>`; }).join('')}</ul></details></div>`;
}
const SLOT_LABEL={id:"Driver's licence",credit:'Credit report',paystub:'Payslips (2 or more)',bank:'Bank statements',letter:'Employment letter'};
function docsPanelHtml(s){
  const D=s.docs||[]; const conf=s.docConfirm||{};
  const checks=docChecks(s); const est=incomeEstimate(s);
  const needs=Object.keys(DIM_DOCS).filter(k=>dimBlocked(s,k));
  const tab=DOC_ST.docTab||'all';

  // which docs to show for active tab
  const tabDocs=tab==='all'?D:D.filter(d=>d.type===tab);

  // upload button for the active tab type
  const tabInfo=DOC_LIST.find(r=>r.type===tab);
  const uploadRow=tabInfo?`<label class="file-btn primary">
      Upload ${esc(DOC_SHORT[tab]||tabInfo.name)}<input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.bmp,application/pdf,image/*" style="display:none" data-onchange="readDocFiles(this.files,'${tab}');this.value=''"></label>`:'';

  // cross-checks scoped to the visible docs
  const visibleIds=new Set(tabDocs.map(d=>d.id));
  const visChecks=tab==='all'?checks:checks.filter(c=>!c.ids.length||c.ids.some(id=>visibleIds.has(id)));

  // cards section
  const cardsHtml=(()=>{
    if(!D.length) return `<p class="hint" style="margin:12px 0">No documents uploaded yet — use the Upload button above or drag and drop a file here.</p>`;
    if(!tabDocs.length) return `<p class="hint" style="margin:12px 0">No ${esc((tabInfo&&tabInfo.name)||tab)} uploaded yet.${tabInfo?` <label class="file-btn">Upload one now<input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.bmp,application/pdf,image/*" style="display:none" data-onchange="readDocFiles(this.files,'${tab}');this.value=''"></label>`:''}</p>`;
    const cards=tabDocs.map(d=>docCardHtml(s,d)).join('');
    const xchk=visChecks.length?`<h4 style="margin:12px 0 6px;font-family:var(--sans)">Cross-checks</h4>${marksHtml(visChecks.map(c=>({st:c.lvl,txt:c.txt})))}` :'';
    const inc=(tab==='all'||['paystub','letter','noa','t4'].includes(tab))&&est?`<div class="note"><b>Income estimate:</b> ${fmtMoney(est.monthly)}/month (${esc(est.basis)}).</div>`:'';
    return cards+xchk+inc;
  })();

  const ACCEPT='.pdf,.png,.jpg,.jpeg,.webp,.bmp,.csv,application/pdf,image/*';
  const rows=docListState(s), main=['id','credit','paystub','bank','letter'];
  const slot=r=>{ const mine=D.filter(d=>d.type===r.type);
    const st=!mine.length?(r.altHave?['ok','Covered by another document']:['todo','Not added yet']):(r.low?['warn','Read with low confidence: check the values']:['ok','Read']);
    return `<div class="dslot ds-${st[0]}"><span class="sec-no">${esc(SLOT_LABEL[r.type]+(r.tier==='req'?'':' · optional'))}</span>${mine.length?`<b>${esc(mine.map(d=>d.name||DOC_TYPES[d.type]).join(', '))}</b>`:''}
      <span class="ds-st">${st[0]==='ok'?'✓ ':st[0]==='warn'?'! ':''}${esc(st[1])}</span>
      <label class="file-btn ds-add">${mine.length?'Add another':'Add'}<input type="file" multiple accept="${ACCEPT}" style="display:none" data-onchange="readDocFilesTab(this.files,'${r.type}');this.value=''"></label></div>`; };
  const others=rows.filter(r=>!main.includes(r.type)&&r.count);
  return `<div class="panel card-sec">
    ${fraudCheckSwitchHtml()}
    <div class="dropzone" data-ondragover="event.preventDefault()" data-ondrop="onDocDrop(event)"><b>Drop all the applicant's files here</b><span>PDFs or phone photos. ${selfHostTarget()?'LEASE sorts them here and your own service reads them. They go nowhere else.':'LEASE sorts them and reads them in this browser. Nothing is uploaded.'}</span><label class="file-btn primary">Choose files<input type="file" multiple accept="${ACCEPT}" style="display:none" data-onchange="readAnyDocFiles(this.files);this.value=''"></label></div>
    <div id="docBusy" class="hint" style="min-height:18px">${DOC_ST.busy?'Reading...':''}</div>
    <div class="dslots">${main.map(k=>rows.find(r=>r.type===k)).filter(Boolean).map(slot).join('')}
      <div class="dslot ds-typed"><span class="sec-no">Emergency contacts</span><b>Typed in, not a file</b><button class="link-btn ds-add" data-onclick="ui.stage='contacts';goStep(3)">Add them in Checks →</button></div></div>
    ${others.length?`<p class="hint">Also on file: ${others.map(r=>esc(r.name)+' ('+r.count+')').join(', ')}.</p>`:''}
    <p class="hint" style="margin:6px 0 0"><span class="badge">${D.length}/${MAX_DOCS} documents</span> Other documents (previous lease, T4, notice of assessment, search results) can go in the same drop zone.</p>
    ${needs.length?`<div class="note" style="border-left:4px solid var(--red)"><b>Manual verification needed:</b> ${needs.map(k=>DIM_NAME[k]).join(', ')}. Confidence is under ${LOW_CONF}% for at least one document. Verify or override it in Checks.</div>`:''}
    ${D.length?`<details class="doc-read"${tab!=='all'?' open':''}><summary>See what was read from each file, and correct it</summary>${docNavHtml(s)}${cardsHtml}</details>
    <div style="border-top:1px solid var(--line);margin-top:10px;padding-top:10px">
      <div class="consent"><input type="checkbox" ${conf.idPhoto?'checked':''} data-onchange="setvR('docConfirm.idPhoto',this.checked)"><span>I compared the ID photo with the applicant (in person or on video) and it matches.</span></div>
      <div class="actions noprint"><button class="primary" data-onclick="applyDocs()">Apply to the checks</button></div></div>`:''}
    ${DOC_ST.applied.length?`<div class="note"><b>Applied:</b><ul style="margin:4px 0 0;padding-left:18px">${DOC_ST.applied.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></div>`:''}
    <details style="margin-top:10px"><summary style="cursor:pointer;font-size:14px;color:var(--muted)">What to ask for, and why</summary>${docChecklistHtml(s)}</details>
  </div>`;
}

function prelimSummary(s){ const p=s.prelim; if(!p) return null; return {result:p.result,score:p.score,employer:p.employer,provider:p.web?p.web.provider:'',level:p.web?p.web.level:'',signals:p.signals.map(x=>({st:x.st,txt:x.txt})),sites:p.web?p.web.rows.slice(0,3).map(r=>r.host):[],at:p.at}; }
