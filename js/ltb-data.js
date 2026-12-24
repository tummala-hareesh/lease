/* ======================= LTB OPEN DATA (free automatic check) ======================= */
/* Source: Ontario "LTB Order Catalogue" CSV (Open Government Licence - Ontario). Matching runs in the browser; applicant data is never sent anywhere. */
const LTB_CSV_URL='https://data.ontario.ca/dataset/2110a7ca-e4ef-493e-b8f1-fbeb70384bc1/resource/86e75d11-1c2c-4cd9-9b0d-9fccec302b30/download/ltb_orders-january_2026-july_2026-cli_ordonnances-janvier_2026-juillet_2026.csv';
const LTB_PAGE='https://data.ontario.ca/dataset/ltb-order-catalogue';
const SEARCH_LINKS=[
  {name:'CanLII: Ontario LTB decisions (older orders)', url:'https://www.canlii.org/on/onltb', note:'Search by hand. CanLII prohibits bulk or programmatic downloading.'},
  {name:'Ontario Courts Public Portal (Toronto region)', url:'https://courts.ontario.ca/portal/home', note:'Party search for civil and small claims cases. Use only to search; do not save or share its content.'},
  {name:'Search court cases online (rest of Ontario)', url:'https://ontario.ca/page/search-court-cases-online', note:'Links to Justice Services Online, which needs a My Ontario Account.'},
  {name:'Bankruptcy and Insolvency Records Search', url:'https://ised-isde.canada.ca/site/office-superintendent-bankruptcy/en/bankruptcy-and-insolvency-records-search/bankruptcy-and-insolvency-records-search', note:'Minimum $8 per search, paid by credit card.'}
];
let LTB={meta:null,msg:'',busy:false};
function parseCsv(text){
  if(text.charCodeAt(0)===0xFEFF) text=text.slice(1);
  const rows=[]; let row=[], f='', q=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(q){ if(c==='"'){ if(text[i+1]==='"'){ f+='"'; i++; } else q=false; } else f+=c; }
    else if(c==='"') q=true;
    else if(c===','){ row.push(f); f=''; }
    else if(c==='\n'||c==='\r'){ if(c==='\r'&&text[i+1]==='\n') i++; row.push(f); f=''; if(row.length>1||row[0]!=='') rows.push(row); row=[]; }
    else f+=c;
  }
  if(f!==''||row.length){ row.push(f); rows.push(row); }
  return rows;
}
function compactLtb(rows){
  if(!rows.length) throw new Error('The file is empty');
  const h=rows[0].map(x=>String(x).toLowerCase().trim());
  const one=p=>h.findIndex(x=>x.startsWith(p));
  const many=p=>h.map((x,i)=>x.startsWith(p)?i:-1).filter(i=>i>=0);
  const ix={f:one('file number'),ap:one('applications'),at:one('application type'),ca:one('complex address'),ll:one('landlord name'),t:one('tenant name'),ft:one('former tenant name'),st:one('sub-tenant name'),oc:one('occupant name'),d:one('order date'),dt:one('document type'),u:one('contentdownload url')};
  const ua=many('rental unit address');
  if(ix.t<0||ix.at<0||ix.f<0) throw new Error('This does not look like the LTB Order Catalogue file (expected Tenant Name, Application Type and File Number columns).');
  const g=(r,i)=>i>=0&&r[i]!=null?String(r[i]).trim():'';
  const recs=[];
  for(let i=1;i<rows.length;i++){ const r=rows[i];
    recs.push({f:g(r,ix.f),ap:g(r,ix.ap),at:g(r,ix.at),ua:ua.map(k=>g(r,k)).filter(Boolean).join(' / '),ca:g(r,ix.ca),ll:g(r,ix.ll),t:g(r,ix.t),ft:g(r,ix.ft),st:g(r,ix.st),oc:g(r,ix.oc),d:g(r,ix.d),dt:g(r,ix.dt),u:g(r,ix.u)}); }
  return recs;
}
function idbOpen(){ return new Promise((res,rej)=>{ const r=indexedDB.open('tenantScreening',1); r.onupgradeneeded=()=>r.result.createObjectStore('kv'); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); }); }
async function idbSet(k,v){ const db=await idbOpen(); return new Promise((res,rej)=>{ const tx=db.transaction('kv','readwrite'); tx.objectStore('kv').put(v,k); tx.oncomplete=()=>res(); tx.onerror=()=>rej(tx.error); }); }
async function idbGet(k){ const db=await idbOpen(); return new Promise((res,rej)=>{ const tx=db.transaction('kv','readonly'); const q=tx.objectStore('kv').get(k); q.onsuccess=()=>res(q.result); q.onerror=()=>rej(q.error); }); }
async function ingestLtb(text,source){
  const recs=compactLtb(parseCsv(text));
  const dates=recs.map(r=>r.d).filter(x=>/^\d{4}-\d{2}-\d{2}/.test(x)).map(x=>x.slice(0,10)).sort();
  const meta={source,loadedAt:nowISO(),rows:recs.length,minDate:dates[0]||'',maxDate:dates[dates.length-1]||''};
  await idbSet('ltbRecords',recs); await idbSet('ltbMeta',meta); LTB.meta=meta; return meta;
}
async function loadLtbUrl(){
  LTB.busy=true; LTB.msg='Downloading the dataset (about 21 MB)...'; render();
  try{ const r=await fetch(LTB_CSV_URL); if(!r.ok) throw new Error('HTTP '+r.status); const m=await ingestLtb(await r.text(),'Downloaded from data.ontario.ca'); LTB.msg='Loaded '+m.rows+' orders.'; }
  catch(e){ LTB.msg='Could not download it from here ('+e.message+'). Download the CSV from the Ontario data catalogue page and choose it with the file picker instead.'; }
  LTB.busy=false; render();
}
async function loadLtbFile(file){
  if(!file) return; LTB.busy=true; LTB.msg='Reading '+file.name+'...'; render();
  try{ const m=await ingestLtb(await file.text(),'File: '+file.name); LTB.msg='Loaded '+m.rows+' orders.'; }
  catch(e){ LTB.msg='Could not use that file: '+e.message; }
  LTB.busy=false; render();
}
async function initLtbMeta(){ try{ LTB.meta=(await idbGet('ltbMeta'))||null; if(LTB.meta) render(); }catch(e){} }
function normText(s){ return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase(); }
// LTB search ignores name suffixes so "John Smith Jr" is searched as John Smith (not surname "Jr"), and an order
// for "John Smith Jr" matches applicant "John Smith". A suffix difference is flagged: it could be a relative (#23).
// Spellings map to one canonical suffix. nameTokens drops digits, so ordinals (2nd, 3rd, 4th) become numerals first.
// A suffix only counts after the first name, so a first name like "Junior" is kept.
const NAME_SUFFIXES={jr:'jr',jnr:'jr',junior:'jr',sr:'sr',snr:'sr',senior:'sr',ii:'ii',iii:'iii',iv:'iv'};
function splitNameSuffix(x){
  const raw=String(x||'').replace(/\b2nd\b/gi,' ii ').replace(/\b3rd\b/gi,' iii ').replace(/\b4th\b/gi,' iv ');
  const names=[], suf=[]; nameTokens(raw).forEach((t,i)=>{ if(i>0&&NAME_SUFFIXES[t]) suf.push(NAME_SUFFIXES[t]); else names.push(t); });
  return {names, suffix:suf.length?suf[suf.length-1]:''};
}
function ltbNameTokens(x){ return splitNameSuffix(x).names; }
function nameSuffix(x){ return splitNameSuffix(x).suffix; }
// One label for the match column on screen, in the report and in the PDF, so the suffix caveat travels with it.
function ltbMatchLabel(x){ return (x.addressMatch?'Name + address':'Name only')+(x.suffixNote?'. '+x.suffixNote:''); }
function suffixNote(appName,orderName){
  const a=nameSuffix(appName), o=nameSuffix(orderName); if(a===o) return '';
  const show=x=>x?(/^[iv]+$/.test(x)?x.toUpperCase():x[0].toUpperCase()+x.slice(1)):'none';
  return 'Order says '+show(o)+', applicant '+show(a)+': could be a relative';
}
function addrParts(a){ const t=normText(a).replace(/[^a-z0-9\s]/g,' ').split(/\s+/).filter(Boolean); const num=t.find(x=>/^\d+[a-z]?$/.test(x)); const st=t.find(x=>/^[a-z]{3,}$/.test(x)&&!['unit','apt','suite','street','avenue','road','drive'].includes(x)); return {num,st,tokens:new Set(t)}; }
function addrMatch(appAddr,recAddrs){ const a=addrParts(appAddr); if(!a.num||!a.st) return false; return recAddrs.some(r=>{ if(!r) return false; const p=addrParts(r); return p.tokens.has(a.num)&&p.tokens.has(a.st); }); }
function classifyApp(text){
  const t=String(text||'');
  const landlord=/\bL\s?-?\d{1,2}\b/i.test(t)||/landlord'?s? application|requ[eê]te du locateur/i.test(t);
  const tenant=/\bT\s?-?\d{1,2}\b/i.test(t)||/tenant'?s? application|requ[eê]te du locataire/i.test(t);
  const kind=landlord&&!tenant?'landlord':(tenant&&!landlord?'tenant':'other');
  return {kind, arrears:/\bL\s?-?(1|9|10)\b/i.test(t)};
}
function searchLtb(records,name,address){
  const t=ltbNameTokens(name); if(t.length<2) return {error:'Enter the applicant\'s first and last name first.'};
  const first=t[0], last=t[t.length-1]; const out=[];
  for(const r of records){
    let role=null, note='';
    for(const [k,lab] of [['t','Tenant'],['ft','Former tenant'],['st','Sub-tenant'],['oc','Occupant']]){
      const v=r[k]; if(!v) continue; const nv=normText(v); if(!nv.includes(first)||!nv.includes(last)) continue;
      const set=new Set(ltbNameTokens(v)); if(set.has(first)&&set.has(last)){ role=lab; note=suffixNote(name,v); break; }
    }
    if(!role) continue;
    const c=classifyApp(r.at+' '+r.ap);
    out.push({file:r.f,appType:r.at||r.ap,date:r.d,address:r.ua||r.ca,role,addressMatch:addrMatch(address,[r.ua,r.ca]),kind:c.kind,arrears:c.arrears,url:r.u,suffixNote:note});
  }
  return {matches:out};
}
function ltbSummary(matches,meta){
  const cov='LTB Order Catalogue: '+meta.rows+' orders'+(meta.minDate?', '+meta.minDate+' to '+meta.maxDate:'')+'. Older orders are not yet published, so this is not a full history.';
  const adverse=matches.filter(m=>m.kind!=='tenant');
  if(!matches.length) return {status:'clear',flagged:false,text:'No match for the applicant\'s name. '+cov};
  if(!adverse.length) return {status:'clear',flagged:false,text:matches.length+' order(s) found, all from applications the applicant filed as tenant. '+cov};
  const strong=adverse.filter(m=>m.addressMatch).length, ar=adverse.filter(m=>m.arrears).length;
  return {status:'concern',flagged:true,text:adverse.length+' landlord application(s) name this applicant'+(ar?' ('+ar+' arrears-type)':'')+(strong?'; '+strong+' also match the applicant\'s address':'; none match the address, so this could be someone with the same name')+'. Confirm against the order itself. '+cov};
}
function ltbRecommendation(auto){
  if(!auto) return null;
  if(auto.flagged) return {level:'flag',title:'Recommended next steps',steps:[
    'Open each order PDF and confirm it is the same person. Names and addresses in the file come from the application, not from the decision.',
    'Tell the applicant what you found and ask for their response before deciding. Record it in the screening.',
    'Search court records for civil judgments, and the bankruptcy register (links below).',
    'Ask the previous landlord about the same period.']};
  return {level:'ok',title:'Recommended next steps',steps:[
    'No hit in the published orders, but only recent orders are covered. For older history search CanLII (link below) and rely on the landlord reference.',
    'Court and bankruptcy searches are optional; use the links below if the credit report or references raise questions.']};
}
async function runLtbCheck(){
  const s=cur(); if(!s) return;
  let recs; try{ recs=await idbGet('ltbRecords'); }catch(e){}
  if(!recs||!recs.length){ toast('Load the dataset first'); return; }
  const r=searchLtb(recs,s.applicant.name,s.applicant.address);
  if(r.error){ toast(r.error); return; }
  const sum=ltbSummary(r.matches,LTB.meta);
  s.ltbAuto={ranAt:nowISO(),dataset:Object.assign({},LTB.meta),total:r.matches.length,matches:r.matches.slice(0,25),status:sum.status,flagged:sum.flagged,summary:sum.text};
  s.checks=s.checks||{}; s.checks.ltb={status:sum.status,source:'LTB Open Data Catalogue (Order Catalogue CSV)',date:todayISO(),note:sum.text,auto:true};
  s.updatedAt=nowISO(); save(); render(); toast(sum.flagged?'Flagged: review the matches below':'LTB check complete');
}
function searchLinksHtml(){ return `<div style="margin-top:6px">${SEARCH_LINKS.map(l=>`<div class="finding"><a href="${esc(l.url)}" target="_blank" rel="noopener"><b style="text-transform:none;font-family:inherit;font-size:14px">${esc(l.name)} ↗</b></a> <span style="color:var(--muted)">${esc(l.note)}</span></div>`).join('')}</div>`; }
function ltbPanelHtml(s){
  const a=s.ltbAuto, m=LTB.meta;
  let h=`<div class="doccheck"><b>Free automatic check: LTB Order Catalogue</b>
    <p class="hint">Searches the Ontario government's open file of LTB orders for the applicant's name, in your browser. Nothing about the applicant leaves your computer. Names and addresses come from the applications, so confirm any hit against the order itself. <a href="${LTB_PAGE}" target="_blank" rel="noopener">Dataset page ↗</a></p>
    <p class="hint" style="margin:0 0 6px">${m?`Dataset on this device: <b>${m.rows}</b> orders${m.minDate?`, ${esc(m.minDate)} to ${esc(m.maxDate)}`:''}. Loaded ${esc(fmtDT(m.loadedAt))} | Refresh monthly`:'Dataset not loaded yet.'}</p>
    <div class="actions" style="margin:6px 0"><button class="small" ${LTB.busy?'disabled':''} data-onclick="loadLtbUrl()">${m?'Refresh':'Download'} dataset (about 21 MB)</button>
      <span class="hint" style="align-self:center">or choose a downloaded CSV:</span> <input type="file" accept=".csv,text/csv" style="width:auto;max-width:100%" data-onchange="loadLtbFile(this.files[0])"></div>
    ${LTB.msg?`<div class="note">${esc(LTB.msg)}</div>`:''}
    <button class="primary" ${(!m||LTB.busy)?'disabled':''} data-onclick="runLtbCheck()">Run LTB check for ${esc(s.applicant.name||'applicant')}</button>`;
  if(a){
    h+=`<div style="margin-top:12px"><span class="chip ${a.flagged?'c-concern':'c-clear'}">${a.flagged?'Flagged':'No adverse match'}</span> <span class="badge">${esc(fmtDT(a.ranAt))}</span><p style="margin:6px 0">${esc(a.summary)}</p>`;
    if(a.matches.length) h+=`<div class="tablewrap"><table><thead><tr><th>File</th><th>Application</th><th>Date</th><th>Role</th><th>Address</th><th>Match</th><th></th></tr></thead><tbody>${a.matches.map(x=>`<tr><td>${esc(x.file)}</td><td>${esc(x.appType)}${x.arrears?' <span class="chip c-concern">arrears</span>':''}</td><td>${esc(x.date)}</td><td>${esc(x.role)}</td><td>${esc(x.address)}</td><td>${x.addressMatch?'Name + address':'Name only'}${x.suffixNote?`<div class="hint" style="margin:2px 0 0">${esc(x.suffixNote)}</div>`:''}</td><td>${x.url?`<a href="${esc(x.url)}" target="_blank" rel="noopener">PDF ↗</a>`:''}</td></tr>`).join('')}</tbody></table></div>${a.total>a.matches.length?`<p class="hint">Showing ${a.matches.length} of ${a.total}.</p>`:''}`;
    const rec=ltbRecommendation(a);
    h+=`<div class="note" style="${a.flagged?'':'background:#E4EEE8;color:#244634'}"><b>${rec.title}</b><ol style="margin:4px 0 0;padding-left:18px">${rec.steps.map(x=>`<li>${esc(x)}</li>`).join('')}</ol></div>
      <div class="sec-no" style="margin-top:8px">Where to search next</div>${searchLinksHtml()}</div>`;
  }
  return h+`</div>`;
}
