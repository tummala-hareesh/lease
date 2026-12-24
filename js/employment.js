/* ======================= PRELIMINARY EMPLOYMENT VERIFICATION ======================= */
/* Step 1 of employment verification. Uses the payslip data (arithmetic, CPP/EI/tax plausibility, year-to-date,
   name, employer) and a public web search for the EMPLOYER only (never the applicant). If it passes, the check
   can be marked clear as "preliminary". If not, the app points to the email to the employer.
   It shows the employer exists and the payslip is internally plausible. It cannot prove the applicant works there. */
function hostOf(u){ try{ return new URL(/^https?:/.test(u)?u:'https://'+u).hostname.replace(/^www\./,''); }catch(e){ return ''; } }
function prelimInputs(s){
  const D=s.docs||[], lt=D.find(d=>d.type==='letter'), ps=D.find(d=>d.type==='paystub'), t4=D.find(d=>d.type==='t4'); const o=s.prelimIn||{};
  return {name:o.name!=null&&o.name!==''?o.name:((lt&&lt.f.employer)||(ps&&ps.f.employer)||(t4&&t4.f.employer)||''),
          city:o.city!=null&&o.city!==''?o.city:((lt&&lt.f.city)||(ps&&ps.f.city)||''),
          phone:o.phone!=null&&o.phone!==''?o.phone:((lt&&lt.f.phone)||''), site:o.site||''};
}
async function fetchJson(url,opt){ const ac=new AbortController(); const tm=setTimeout(()=>ac.abort(),9000); try{ const r=await fetch(url,Object.assign({signal:ac.signal},opt||{})); if(!r.ok){ const e=new Error('HTTP '+r.status); e.status=r.status; throw e; } return await r.json(); } finally{ clearTimeout(tm); } }
async function webLookup(name,city){
  const q=name+(city?' '+city:'')+' Ontario'; const out={query:q,provider:'',results:[],error:'',at:nowISO()};
  if(/^https?:/.test(location.protocol)){
    try{ const j=await fetchJson('/api/employer-search',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({q})}); out.provider=j.provider||'search service'; out.results=(j.results||[]).slice(0,8); if(out.results.length) return out; }
    catch(e){ if(e.status&&e.status!==501&&e.status!==404) out.error='Search service error ('+e.status+')'; }
  }
  const res=[];
  try{ const j=await fetchJson('https://www.wikidata.org/w/api.php?action=wbsearchentities&search='+encodeURIComponent(name)+'&language=en&format=json&origin=*&limit=4'); (j.search||[]).forEach(x=>res.push({title:x.label,url:'https://www.wikidata.org/wiki/'+x.id,snippet:x.description||''})); }catch(e){}
  try{ const j=await fetchJson('https://nominatim.openstreetmap.org/search?format=json&limit=4&countrycodes=ca&q='+encodeURIComponent(name+(city?' '+city:''))); (j||[]).forEach(x=>res.push({title:(x.display_name||'').split(',')[0]+' (OpenStreetMap)',url:'https://www.openstreetmap.org/'+x.osm_type+'/'+x.osm_id,snippet:x.display_name||''})); }catch(e){}
  out.results=res; out.provider=res.length?'open data only (Wikidata, OpenStreetMap)':(out.provider||'none reachable');
  return out;
}
const LISTING_RX=/linkedin\.com\/company|canada411|yellowpages|bbb\.org|opencorporates|ised-isde|ic\.gc\.ca|dnb\.com|zoominfo|glassdoor|indeed\.com\/cmp|wikidata|wikipedia|openstreetmap|google\.[a-z.]+\/maps/i;
function scoreWeb(name,city,phone,site,results){
  const toks=orgTokens(name), digits=String(phone||'').replace(/\D/g,'').slice(-10), cityN=normName(city||''), siteHost=hostOf(site);
  const rows=(results||[]).map(r=>{ const host=hostOf(r.url), hostN=host.replace(/[^a-z0-9]/g,''); const text=normName((r.title||'')+' '+(r.snippet||''));
    const nameHit=toks.length>0&&toks.every(t=>text.includes(t)||hostN.includes(t));
    const domainHit=toks.length>0&&toks.filter(t=>hostN.includes(t)).length>=Math.min(2,toks.length);
    return {title:r.title||'',url:r.url||'',snippet:String(r.snippet||'').slice(0,160),host,nameHit,domainHit,listing:LISTING_RX.test(r.url||''),
      cityHit:!!cityN&&text.includes(cityN),phoneHit:digits.length===10&&((r.title||'')+' '+(r.snippet||'')).replace(/\D/g,'').includes(digits),siteMatch:!!siteHost&&host.endsWith(siteHost)}; });
  let score=0; if(rows.some(r=>(r.domainHit&&r.nameHit)||r.siteMatch)) score+=35;
  const hosts=new Set(rows.filter(r=>r.nameHit).map(r=>r.host)); score+=hosts.size>=2?20:hosts.size===1?8:0;
  if(rows.some(r=>r.nameHit&&r.cityHit)) score+=15; if(rows.some(r=>r.phoneHit)) score+=20; if(rows.some(r=>r.nameHit&&/linkedin\.com\/company/.test(r.url))) score+=10;
  score=Math.min(100,score); return {score,level:score>=60?'found':score>=30?'weak':'none',rows};
}
function prelimEvaluate(s,web,inp){
  const D=s.docs||[], by=t=>D.filter(d=>d.type===t); const ps=by('paystub'), lt=by('letter')[0], bk=by('bank')[0], app=s.applicant.name;
  const sig=[]; const add=(st,txt)=>sig.push({st,txt}); let pts=0, hard=false, off=false;
  if(!ps.length) add('todo','No payslip added: only the web search could be used');
  else{
    add('ok',ps.length+' payslip'+(ps.length>1?'s':'')+' read');
    const bad=ps.some(d=>(d.notes||[]).some(n=>n.lvl==='bad'));
    add(bad?'bad':'ok',bad?'Payslip arithmetic does not add up':'Payslip arithmetic is consistent (gross, deductions, net, year to date)'); if(bad) hard=true; else pts+=15;
    const pps=ps.map(d=>payrollPlausibility(d.f));
    [['cpp','CPP deduction'],['ei','EI deduction'],['tax','Income tax deduction']].forEach(([k,lab])=>{
      const st=pps.some(p=>p[k]&&p[k].st==='off')?'off':pps.every(p=>p[k]&&p[k].st==='ok')?'ok':'missing';
      if(st==='ok'){ add('ok',lab+' is in the expected range for the gross pay'); pts+=5; }
      else if(st==='off'){ off=true; add('warn',lab+' is outside the expected range'); }
      else add('warn','No '+lab.toLowerCase()+' found on the payslip'); });
    const nr=ps.map(d=>nameMatch(app,d.f.employee)); if(nr.some(x=>x==='mismatch')){ hard=true; add('bad','Name on the payslip does not match the application'); } else if(nr.every(x=>x==='match')){ add('ok','Name on the payslip matches the application'); pts+=10; } else if(nr.some(x=>x==='partial')){ add('warn','Name on the payslip only partly matches'); pts+=4; } else add('todo','Name on the payslip not compared');
    if(lt){ const same=orgSame(lt.f.employer,ps[0].f.employer); if(same===false){ hard=true; add('bad','Employer on the letter differs from the payslip'); } else if(same===true){ add('ok','Employer name agrees on the letter and the payslip'); pts+=10; } }
    const srt=ps.filter(d=>d.f.payDate&&d.f.ytd&&d.f.gross).sort((a,b)=>a.f.payDate<b.f.payDate?-1:1);
    if(srt.length>=2){ let good=true; for(let i=1;i<srt.length;i++){ const gap=Math.round((new Date(srt[i].f.payDate)-new Date(srt[i-1].f.payDate))/86400000); const n=PERIODS[srt[i].f.freq]||26; if(Math.abs(gap-365/n)<=4){ const diff=srt[i].f.ytd-srt[i-1].f.ytd; if(Math.abs(diff-srt[i].f.gross)/srt[i].f.gross>0.03) good=false; } }
      add(good?'ok':'warn',good?'Year-to-date grows by one pay period between consecutive payslips':'Year-to-date does not grow by one pay period between payslips'); if(good) pts+=5; }
    if(bk&&bk.f.payroll&&bk.f.payroll.length){ const nets=ps.map(d=>d.f.net).filter(Boolean); const hit=nets.some(n=>bk.f.payroll.some(p=>Math.abs(p.amt-n)/n<0.03)); add(hit?'ok':'warn',hit?'A payslip net amount matches a payroll deposit on the bank statement':'No bank deposit matches a payslip net amount'); if(hit) pts+=5; }
    const lowDocs=ps.concat(lt?[lt]:[]).filter(d=>docLow(s,d)); if(lowDocs.length&&!dimAccepted(s,'employment')) add('warn','A document was read with low confidence: verify it manually first'); else { add('ok','Documents were read with enough confidence'); pts+=5; }
  }
  if(web){ if(web.level==='found'){ add('ok','Employer found online (match score '+web.score+'/100)'); pts+=40; } else if(web.level==='weak'){ add('warn','Only weak evidence of the employer online (match score '+web.score+'/100)'); pts+=18; } else add('warn','Employer not found online'+(web.error?' ('+web.error+')':'')+' (match score '+web.score+'/100)');
    if(web.rows.some(r=>r.nameHit&&r.cityHit)) add('ok','The search results place the employer in '+(inp.city||'the stated city')); else if(inp.city) add('warn','No result confirmed the employer in '+inp.city);
    if(inp.phone){ if(web.rows.some(r=>r.phoneHit)) add('ok','The phone number on the letter appears in the search results'); else add('warn','The phone number on the letter did not appear in the search results'); } }
  const score=Math.min(100,pts);
  const result=hard?'fail':(!hard&&!off&&ps.length&&web&&web.level==='found'&&score>=75)?'pass':'inconclusive';
  return {at:nowISO(),employer:inp.name,city:inp.city,result,score,signals:sig,web:web?{level:web.level,score:web.score,provider:web.provider,query:web.query,error:web.error,rows:web.rows.slice(0,6)}:null};
}
async function computePrelim(s){
  const inp=prelimInputs(s); if(!inp.name) return null;
  const w=await webLookup(inp.name,inp.city); const sc=scoreWeb(inp.name,inp.city,inp.phone,inp.site,w.results);
  s.prelim=prelimEvaluate(s,Object.assign({},w,sc),inp); return s.prelim;
}
async function runPrelim(){
  const s=cur(); if(!s) return; const inp=prelimInputs(s); if(!inp.name){ toast('Add a payslip or letter, or type the employer name'); return; }
  PRELIM_ST.busy=true; render(); try{ await computePrelim(s); }catch(e){ console.error(e); toast('Preliminary check failed'); }
  PRELIM_ST.busy=false; s.updatedAt=nowISO(); save(); render();
}
const PRELIM_ST={busy:false};
function employmentEvidence(s){
  const D=s.docs||[], by=t=>D.filter(d=>d.type===t); const lt=by('letter')[0], ps=by('paystub')[0]; const conf=s.docConfirm||{}; const pr=s.prelim;
  const nameR=lt?nameMatch(s.applicant.name,lt.f.employee):null; const same=(lt&&ps)?orgSame(lt.f.employer,ps.f.employer):null; const emp=(lt&&lt.f.employer)||(ps&&ps.f.employer)||'';
  const base='Auto-read: '+(emp?emp:'employer not read')+(lt&&lt.f.title?', '+lt.f.title:'')+(lt&&lt.f.type?' ('+lt.f.type+')':'')+(lt&&lt.f.start?', since '+lt.f.start:'')+'.';
  const conflict=nameR==='mismatch'||same===false||(pr&&pr.result==='fail');
  if(conflict) return {status:'concern',source:lt?'Employment letter':'Preliminary: payslip analysis and public web search',note:base+' Documents or payslip checks disagree: see the cross-checks.',prelim:false,log:'to review (documents or payslip checks disagree)'};
  if(conf.employer) return {status:'clear',source:'Employer contacted by phone/email',note:base+' Confirmed directly by the owner.',prelim:false,confirmed:true,log:'verified (confirmed directly by you)'};
  if(pr&&pr.result==='pass') return {status:'clear',source:'Preliminary: payslip analysis and public web search',note:base+' PRELIMINARY: payslip checks consistent and employer found online (score '+pr.score+'/100). Not confirmed with the employer. Use the email below to confirm if you want certainty.',prelim:true,log:'no issue found (preliminary, not confirmed with the employer)'};
  return {status:'unchecked',source:lt?'Employment letter':'Employer contacted by phone/email',note:base+' Preliminary check '+(pr?pr.result:'not run')+(pr?' (score '+pr.score+'/100)':'')+'. Next step: email the employer (panel below), or tick "I confirmed the employer directly".',prelim:false,log:'pending, '+(pr?'preliminary check '+pr.result:'preliminary check not run')+'. Next step: email the employer'};
}
function applyPrelim(){ const s=cur(); if(!s) return; const ev=employmentEvidence(s); s.checks=s.checks||{}; s.checks.employment={status:ev.status,source:ev.source,date:todayISO(),note:ev.note,prelim:ev.prelim,auto:!ev.confirmed}; s.updatedAt=nowISO(); save(); render(); toast('Employment check: '+ev.log); }
function webLinks(inp){
  const q=encodeURIComponent('"'+inp.name+'"'+(inp.city?' '+inp.city:'')); const L=[['Web search','https://www.google.com/search?q='+q],['Maps','https://www.google.com/maps/search/'+q],['LinkedIn company page','https://www.linkedin.com/search/results/companies/?keywords='+encodeURIComponent(inp.name)],['Federal corporation records','https://www.google.com/search?q='+encodeURIComponent('"'+inp.name+'" site:ised-isde.canada.ca')],['Ontario business listings','https://www.google.com/search?q='+encodeURIComponent('"'+inp.name+'" Ontario corporation profile')]];
  if(inp.phone) L.push(['Search the letter\'s phone number','https://www.google.com/search?q='+encodeURIComponent('"'+inp.phone+'"')]); return L;
}
function prelimPanelHtml(s){
  const inp=prelimInputs(s), pr=s.prelim, D=s.docs||[]; const hasDocs=D.some(d=>d.type==='paystub'||d.type==='letter');
  const chipCls={pass:'c-clear',inconclusive:'c-review',fail:'c-concern'}; const lab={pass:'Preliminary pass',inconclusive:'Inconclusive: email the employer',fail:'Documents disagree'};
  const p='prelimIn.';
  return `<div style="margin:12px 0;padding:12px;border:1px solid var(--line);background:var(--raised);border-radius:4px">
    <b>Step 1: preliminary check (payslip data + public web search)</b>
    <p class="hint">Checks the payslip (arithmetic, CPP, EI and tax deductions, year to date, name, employer) and searches the public web for the <i>employer only</i>. The applicant's name is never searched. If it does not pass, use the email below (step 2).</p>
    <div class="row">${inp2(p+'name','Employer name',inp.name)}${inp2(p+'city','Employer city',inp.city)}${inp2(p+'phone','Employer phone (from the letter)',inp.phone)}${inp2(p+'site','Employer website (optional)',inp.site)}</div>
    <div class="actions noprint"><button class="primary" ${(inp.name&&!PRELIM_ST.busy)?'':'disabled'} data-onclick="runPrelim()">${PRELIM_ST.busy?'Searching...':(pr?'Run it again':'Run preliminary check')}</button>
      ${pr?`<button data-onclick="applyPrelim()">Use this result for the Employment check</button>`:''}</div>
    ${!hasDocs?'<p class="hint">Add a paystub or employment letter in 3 · Documents first, or type the employer name and run the web search alone.</p>':''}
    ${pr?`<div style="margin-top:10px"><span class="chip ${chipCls[pr.result]}">${lab[pr.result]}</span> <b>${pr.score}/100</b> <span class="hint">${esc(fmtDT(pr.at))}</span>
      ${marksHtml(pr.signals)}
      ${pr.web?`<div class="hint">Search: ${esc(pr.web.provider||'none')}${pr.web.provider&&/open data only|none/.test(pr.web.provider)?'. No web search service is connected, so small employers often show nothing. That is not a fail: use the email step.':''}</div>
        ${pr.web.rows.length?`<div class="tablewrap"><table><thead><tr><th>Result</th><th>Matches</th></tr></thead><tbody>${pr.web.rows.map(r=>`<tr><td><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title||r.host)}</a><div class="hint" style="margin:0">${esc(r.host)} · ${esc(r.snippet)}</div></td><td>${[r.nameHit?'name':'',r.siteMatch?'your site':'',r.domainHit?'domain':'',r.cityHit?'city':'',r.phoneHit?'phone':'',r.listing?'listing':''].filter(Boolean).join(', ')||'-'}</td></tr>`).join('')}</tbody></table></div>`:''}`:''}
      ${pr.result!=='pass'?`<div class="note"><b>Next step:</b> ${pr.result==='fail'?'The documents disagree. Do not rely on them. ':''}Send the verification email below to the employer, using a phone number or address you look up yourself.</div>`:`<div class="note">Passed on documents and public web evidence only. This shows the employer exists and the payslip is plausible. It does not prove the applicant works there. Email the employer if you want certainty.</div>`}`:''}
    <div class="hint" style="margin-top:8px">Open these yourself: ${inp.name?webLinks(inp).map(l=>`<a href="${esc(l[1])}" target="_blank" rel="noopener">${esc(l[0])}</a>`).join(' · '):'(enter the employer name)'}</div>
    <p class="hint"><b>Step 2: email the employer</b> (below) if this check is not a pass, or whenever you want direct confirmation.</p></div>`;
}
function inp2(path,label,val){ return `<div class="field"><label>${esc(label)}</label><input type="text" value="${esc(val||'')}" data-onchange="setvR('${path}',this.value)"></div>`; }

/* ======================= VERIFICATION EMAILS ======================= */
/* Writes a factual, consent-referenced request to a previous landlord or an employer. Nothing is sent by the app:
   it opens your own email program (mailto) or copies the text. */
function mailData(s,kind){ return (s.mail&&s.mail[kind])||{}; }
function mailSender(s){ return (s.mail&&s.mail.sender)||''; }
function buildMail(s,kind){
  const m=mailData(s,kind), a=s.applicant||{}, me=mailSender(s)||'[your name]';
  const nm=(m.idName||a.name||'[applicant name]').trim();
  const greet=m.contact?('Hello '+m.contact+','):'Hello,';
  if(kind==='landlord'){
    const subject='Rental reference request for '+nm;
    const body=[greet,'',
      nm+' has applied to rent a unit from me'+(s.rental&&s.rental.property?' ('+s.rental.property+')':'')+' and gave your name as a previous landlord'+(m.address?' for the tenancy at '+m.address:'')+(m.from||m.to?' ('+(m.from||'?')+' to '+(m.to||'?')+')':'')+'. '+nm+' has agreed in writing that I may contact you for this purpose.',
      '','If you are able to, could you reply with short answers to the following? Facts only, please.','',
      '1. Did '+nm+' rent from you, and for what dates?',
      '2. What was the monthly rent?',
      '3. Was rent paid in full and on time? If not, roughly how often was it late?',
      '4. Were any N4, L1 or other notices or LTB applications filed during the tenancy?',
      '5. Was proper notice given when the tenancy ended, and was the unit left in normal condition apart from ordinary wear?',
      '6. Would you rent to them again?','',
      'A reply of just "yes/no" or a line per question is fine. Anything you share will be used only to decide this application and handled as personal information under PIPEDA. If you would rather not answer by email, I can call you at a time that suits you.','',
      'Thank you for your time,',me].join('\n');
    return {subject,body,to:m.email||''};
  }
  const subject='Employment verification for '+nm;
  const body=[greet,'',
    nm+' has applied to rent a unit from me'+(s.rental&&s.rental.property?' ('+s.rental.property+')':'')+' and listed '+(m.org||'your organization')+' as their employer'+(m.title?' (position: '+m.title+')':'')+'. '+nm+' has agreed in writing that I may contact you to confirm employment.',
    '','Could you please reply confirming, if you are able to:','',
    '1. Is '+nm+' currently employed by '+(m.org||'your organization')+'?',
    '2. Position, and employment type (full-time, part-time, contract, permanent)?',
    '3. Start date'+(m.start?' (they stated '+m.start+')':'')+', and whether the position is ongoing?',
    '4. Usual work location (address or remote/hybrid)?',
    '5. Optional, only if '+nm+' authorized it: current regular pay (hourly rate or salary) and typical hours per week.','',
    'Please reply from an address at your organization. I will use this only to assess the rental application and will protect it as personal information under PIPEDA. I am happy to take a quick call instead.','',
    'Thank you,',me].join('\n');
  return {subject,body,to:m.email||''};
}
function mailPanelHtml(s,kind){
  const m=mailData(s,kind); const L=kind==='landlord'; const cons=!!(s.consents&&s.consents.reference&&s.consents.reference.given)&&(!L?!!(s.consents.employment&&s.consents.employment.given):true);
  const p='mail.'+kind+'.';
  const mk=buildMail(s,kind);
  return `<div class="ltb-panel" style="margin:12px 0;padding:12px;border:1px solid var(--line);background:var(--raised)">
    <b>${L?'Email the previous landlord':'Email the employer'}</b>
    <p class="hint">Writes a short, factual request using the applicant's name. Find the ${L?'landlord':'employer'}'s contact details yourself (public listing or company website), not only from the application, then compare. The app does not send anything: it opens your own email program or copies the text.</p>
    ${cons?'':`<div class="note">Record the applicant's ${L?'reference':'reference and employer'} consent above first.</div>`}
    <div class="row">${inp('mail.sender','Your name (signature)','text',mailSender(s))}${inp(p+'idName','Name as shown on the ID','text',m.idName||s.applicant.name||'')}</div>
    <div class="row">${inp(p+'org',L?'Landlord / company':'Employer','text',m.org||'')}${inp(p+'contact','Contact name (optional)','text',m.contact||'')}${inp(p+'email','Their email','text',m.email||'')}</div>
    <div class="row">${L?inp(p+'address','Tenancy address','text',m.address||'')+inp(p+'from','From','text',m.from||'')+inp(p+'to','To','text',m.to||''):inp(p+'title','Position stated','text',m.title||'')+inp(p+'start','Start date stated','text',m.start||'')}</div>
    <p class="hint"><b>Subject:</b> ${esc(mk.subject)}</p>
    <pre style="white-space:pre-wrap;font:12px/1.5 'IBM Plex Mono',monospace;background:#fff;border:1px solid var(--line);padding:10px;max-height:240px;overflow:auto">${esc(mk.body)}</pre>
    <div class="actions noprint"><button class="primary" ${cons?'':'disabled'} data-onclick="openMail('${kind}')">Open in my email program</button><button data-onclick="copyMail('${kind}')">Copy email</button><button data-onclick="markMailSent('${kind}')">Mark as sent</button></div>
    ${m.sentAt?`<p class="hint">Marked sent ${esc(fmtDT(m.sentAt))}. When they reply, record the answers in the check below and tick the result.</p>`:''}</div>`;
}
function openMail(kind){ const s=cur(); if(!s) return; const mk=buildMail(s,kind);
  location.href='mailto:'+encodeURIComponent(mk.to).replace(/%40/g,'@')+'?subject='+encodeURIComponent(mk.subject)+'&body='+encodeURIComponent(mk.body); }
function copyMail(kind){ const s=cur(); if(!s) return; const mk=buildMail(s,kind); const t='Subject: '+mk.subject+'\n\n'+mk.body;
  const done=()=>toast('Email copied');
  if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(t).then(done,()=>fallbackCopy(t,done)); } else fallbackCopy(t,done); }
function fallbackCopy(t,done){ const ta=document.createElement('textarea'); ta.value=t; document.body.appendChild(ta); ta.select(); try{document.execCommand('copy'); done();}catch(e){toast('Copy failed');} ta.remove(); }
function markMailSent(kind){ const s=cur(); if(!s) return; setPath(s,'mail.'+kind+'.sentAt',nowISO()); s.updatedAt=nowISO(); save(); render(); }
