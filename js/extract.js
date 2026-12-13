/* ---------- text helpers ---------- */
const MON={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
const NUM_RX=/\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?/g;
function dnum(x){ if(x==null) return null; const n=parseFloat(String(x).replace(/[$,\s]/g,'')); return isFinite(n)?n:null; }
function numsIn(str){ return (String(str||'').match(NUM_RX)||[]).map(dnum).filter(n=>n!=null); }
function iso(y,m,d){ y=+y;m=+m;d=+d; if(y<1990||y>2100||m<1||m>12||d<1||d>31) return null; return y+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0'); }
function datesIn(str){
  str=String(str||''); const out=[]; let m;
  const R=[[/\b(20\d\d|19\d\d)[-\/.](\d{1,2})[-\/.](\d{1,2})\b/g,x=>iso(x[1],x[2],x[3])],
    [/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d|19\d\d)\b/gi,x=>iso(x[3],MON[x[1].toLowerCase()],x[2])],
    [/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+(20\d\d|19\d\d)\b/gi,x=>iso(x[3],MON[x[2].toLowerCase()],x[1])],
    [/\b(\d{1,2})[\/-](\d{1,2})[\/-](20\d\d)\b/g,x=>{ const a=+x[1],b=+x[2]; if(a>12) return iso(x[3],b,a); if(b>12) return iso(x[3],a,b); return null; }]];
  R.forEach(([rx,fn])=>{ while((m=rx.exec(str))){ const v=fn(m); if(v) out.push({i:m.index,d:v}); } });
  return out.sort((a,b)=>a.i-b.i).map(x=>x.d);
}
function firstDate(str){ return datesIn(str)[0]||null; }
function findLine(L,rx){ return L.find(l=>rx.test(l)); }
function labelVal(L,rx){
  for(let i=0;i<L.length;i++){ const m=rx.exec(L[i]); if(m){ let t=L[i].slice(m.index+m[0].length).replace(/^[\s:.\-–]+/,'').trim(); if(!t&&L[i+1]) t=L[i+1].trim(); if(t) return t; } }
  return '';
}
function dateNear(L,rx){
  for(let i=0;i<L.length;i++){ const m=rx.exec(L[i]); if(m){ const d=firstDate(L[i].slice(m.index)+' '+(L[i+1]||'')); if(d) return d; } }
  return null;
}
function cleanName(t){
  t=String(t||'').replace(/^[\s:.\-–]+/,'');
  const m=/^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'.\-]*(?:\s+[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'.\-]*){0,3}/.exec(t); if(!m) return '';
  const stop=/\b(id|no|number|sin|pay|period|dept|department|position|title|date|address|employee|employer|company|date of birth|dob|issued|class|sex|height)\b/i;
  const out=[]; for(const w of m[0].split(/\s+/)){ if(stop.test(w)) break; out.push(w); } return out.join(' ');
}
function titleCase(x){ return String(x||'').toLowerCase().replace(/\b([a-zà-ÿ])/g,c=>c.toUpperCase()); }
function normName(x){ return String(x||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z\s'-]/g,' ').replace(/\s+/g,' ').trim(); }
function nameTokens(x){ return normName(x).split(/[\s'-]+/).filter(t=>t.length>=2); }
function nameMatch(a,b){
  const A=nameTokens(a),B=nameTokens(b); if(!A.length||!B.length) return null;
  const [sm,lg]=A.length<=B.length?[A,B]:[B,A];
  const hits=sm.filter(t=>lg.some(u=>u===t||(t.length>=4&&u.length>=4&&(u.startsWith(t)||t.startsWith(u))))).length;
  if(hits===sm.length&&sm.length>=2) return 'match'; if(hits>=1) return 'partial'; return 'mismatch';
}
function nameInText(name,text){ const T=normName(text); const tk=nameTokens(name); if(tk.length<2) return null; return tk.filter(t=>T.includes(t)).length>=Math.min(2,tk.length); }
function cityOf(T){ const m=/,\s*([A-Z][A-Za-z.\- ]{2,28}?)\s*,?\s+(?:ON|Ontario)\b/.exec(T); return m?m[1].trim():undefined; }
function orgGuess(L){ return (L.slice(0,8).find(l=>/\b(inc|ltd|limited|corp|corporation|company|co\.|llc|services|group|hospital|school|university|college|city of|region of|ontario|canada|bank|foods|solutions|systems|technologies|logistics|construction|holdings)\b/i.test(l))||'').replace(/\s{2,}/g,' ').trim(); }
function orgTokens(x){ return normName(x).split(/\s+/).filter(t=>t.length>=3&&!/^(inc|ltd|limited|corp|corporation|company|the|and|llc|canada)$/.test(t)); }
function orgSame(a,b){ const A=orgTokens(a),B=orgTokens(b); if(!A.length||!B.length) return null; return A.some(t=>B.includes(t)); }
function itemsToLines(items){
  const rows=[]; items.slice().sort((a,b)=>b.y-a.y||a.x-b.x).forEach(it=>{ if(!String(it.str).trim()) return; let r=rows.find(r=>Math.abs(r.y-it.y)<2.5); if(!r){ r={y:it.y,t:[]}; rows.push(r); } r.t.push(it); });
  return rows.sort((a,b)=>b.y-a.y).map(r=>r.t.sort((a,b)=>a.x-b.x).map(i=>i.str).join(' ').replace(/\s+/g,' ').trim()).filter(Boolean);
}

/* ---------- machine-readable zone (passports, PR cards) ---------- */
function mrzVal(c){ if(c==='<') return 0; if(c>='0'&&c<='9') return +c; return c.charCodeAt(0)-55; }
function mrzOk(str,chk){ if(chk==null||!/[0-9<]/.test(chk)) return false; const w=[7,3,1]; let t=0; for(let i=0;i<str.length;i++) t+=mrzVal(str[i])*w[i%3]; return t%10===(chk==='<'?0:+chk); }
function fixNum(s){ return s.replace(/O/g,'0').replace(/[IL]/g,'1').replace(/B/g,'8').replace(/S/g,'5').replace(/Z/g,'2'); }
function mrzDateIso(s,future){ s=fixNum(s); if(!/^\d{6}$/.test(s)) return null; let y=+s.slice(0,2); y=future?2000+y:(y>(new Date().getFullYear()%100)?1900+y:2000+y); return iso(y,s.slice(2,4),s.slice(4,6)); }
function mrzName(part){ const bits=part.split('<<'); const sur=(bits[0]||'').replace(/</g,' ').trim(); const giv=(bits.slice(1).join(' ')||'').replace(/</g,' ').replace(/\s+/g,' ').trim(); return titleCase((giv+' '+sur).trim()); }
function parseMrz(L){
  const C=L.map(l=>l.replace(/\s/g,'').replace(/«/g,'<').toUpperCase()).filter(l=>l.length>=26);
  for(let i=0;i<C.length-1;i++){ // TD3 passport
    const a=C[i], b=C[i+1];
    if(/^P[<A-Z]/.test(a)&&a.length>=40&&a.length<=46&&b.length>=40&&b.length<=46){
      const dob=fixNum(b.slice(13,19)), exp=fixNum(b.slice(21,27));
      const valid=mrzOk(b.slice(0,9),b[9])&&mrzOk(dob,b[19])&&mrzOk(exp,b[27]);
      return {kind:'Passport',name:mrzName(a.slice(5)),expiry:mrzDateIso(exp,true),country:a.slice(2,5).replace(/</g,''),mrzValid:valid};
    }
  }
  for(let i=0;i<C.length-2;i++){ // TD1 (PR card, ID cards)
    const a=C[i], b=C[i+1], c=C[i+2];
    if(/^[ACI][<A-Z]/.test(a)&&a.length>=28&&a.length<=32&&b.length>=28&&b.length<=32&&c.length>=20&&/<</.test(c)){
      const dob=fixNum(b.slice(0,6)), exp=fixNum(b.slice(8,14));
      const valid=mrzOk(a.slice(5,14),a[14])&&mrzOk(dob,b[6])&&mrzOk(exp,b[14]);
      return {kind:/resident|résident/i.test(L.join(' '))?'Permanent resident card':'Photo ID (machine-readable)',name:mrzName(c),expiry:mrzDateIso(exp,true),country:a.slice(2,5).replace(/</g,''),mrzValid:valid};
    }
  }
  return null;
}

/* ---------- classify ---------- */
function classifyDoc(text,fileName,lines){
  const t=text.toLowerCase(), sc={};
  const hit=(k,rx,w)=>{ if(rx.test(t)) sc[k]=(sc[k]||0)+(w||1); };
  if(parseMrz(lines)) sc.id=(sc.id||0)+5;
  hit('id',/driver'?s?\s*licen[cs]e|permis de conduire|passport|passeport|permanent resident|résident permanent|photo card|carte d'identit/,3);
  hit('id',/\b(dob|date of birth|date de naissance)\b/,1); hit('id',/\b(class|sex|height)\b.*\b(exp|expiry)\b/,1);
  ['pay ?stub','earnings statement','pay statement','statement of earnings','net pay','gross pay','\\bytd\\b','year[- ]to[- ]date','pay period','pay date','deductions'].forEach(k=>hit('paystub',new RegExp(k),1));
  ['notice of assessment','avis de cotisation','line 15000','total income','canada revenue agency','agence du revenu'].forEach(k=>hit('noa',new RegExp(k),k==='notice of assessment'||k==='avis de cotisation'?3:1));
  ['\\bt4\\b','statement of remuneration','état de la rémunération','box 14','employment income'].forEach(k=>hit('t4',new RegExp(k),k==='\\bt4\\b'||k==='statement of remuneration'?3:1));
  ['to whom it may concern','employment (verification|letter|confirmation)','is employed','has been employed','verify (his|her|their) employment','is currently employed','job title','full[- ]time|part[- ]time','sincerely'].forEach(k=>hit('letter',new RegExp(k),1));
  ['equifax','transunion','credit report','beacon','credit score','trade ?lines?','inquiries'].forEach(k=>hit('credit',new RegExp(k),k==='equifax'||k==='transunion'||k==='credit report'?2:1));
  ['account statement','statement period','opening balance','closing balance','withdrawals','deposits','transaction','e-?transfer','payroll deposit','pre-?authorized','\\bbalance\\b','\\bnsf\\b'].forEach(k=>hit('bank',new RegExp(k),1));
  ['residential tenancy agreement','standard form of lease','lease','landlord','tenant','rental unit','term of (the )?tenancy'].forEach(k=>hit('lease',new RegExp(k),k.indexOf('tenancy agreement')>0||k==='standard form of lease'?3:1));
  ['office of the superintendent of bankruptcy','bankruptcy and insolvency records search','insolvency search','estate number','osb search'].forEach(k=>hit('osb',new RegExp(k),3));
  ['police (?:record|information|clearance) check','criminal record check','vulnerable sector','royal canadian mounted','\\brcmp\\b','police services?'].forEach(k=>hit('police',new RegExp(k),3));
  ['ontario courts public portal','superior court of justice','small claims court','civil case search','court file (?:no|number)','case search'].forEach(k=>hit('court',new RegExp(k),3));
  if(/\.csv$/i.test(fileName)) sc.bank=(sc.bank||0)+2;
  let best='other',bs=0; Object.keys(sc).forEach(k=>{ if(sc[k]>bs){ bs=sc[k]; best=k; } });
  return bs>=3?best:'other';
}

/* ---------- extractors ---------- */
function xId(L){
  const f={}; const mz=parseMrz(L); const T=L.join(' ');
  if(mz){ f.kind=mz.kind; f.name=mz.name; f.expiry=mz.expiry; f.mrzValid=mz.mrzValid; f.country=mz.country; return f; }
  f.kind=/driver'?s?\s*licen[cs]e|permis de conduire/i.test(T)?(/ontario/i.test(T)?'Ontario driver licence':'Driver licence'):/passport|passeport/i.test(T)?'Passport':/resident/i.test(T)?'Permanent resident card':'Photo ID';
  let m=null; for(const l of L){ m=/^([A-Z][A-Z'\-]{1,24}),\s*([A-Z][A-Z'\- ]{1,40})$/.exec(l.trim()); if(m) break; }
  if(!m) m=/\b([A-Z][A-Z'\-]{1,24}),\s*([A-Z][A-Z'\- ]{1,40}?)(?=\s+(?:\d|DOB|EXP|ISS|CLASS|SEX|HT|ADDRESS)|$)/.exec(T);
  if(m) f.name=titleCase(m[2].trim()+' '+m[1]);
  else{ const v=labelVal(L,/\b(?:name|nom|surname|given names?)\b\s*[:\-]?/i); const n=cleanName(v); if(n){ f.name=titleCase(n); f.nameGuess=true; } }
  f.expiry=dateNear(L,/\b(?:exp(?:iry|ires|iration|\.)?|date d'expiration|valid until|expiry date)\b/i);
  return f;
}
const PERIODS={weekly:52,biweekly:26,semimonthly:24,monthly:12};
const FREQ_LABEL={weekly:'Weekly',biweekly:'Every two weeks',semimonthly:'Twice a month',monthly:'Monthly'};
function xPaystub(L,fileName){
  const f={}; const T=L.join(' ');
  f.employer=cleanOrg(labelVal(L,/\b(?:employer|company|issued by|paid by)\b(?:\s*name)?\s*[:\-]?/i))||orgGuess(L);
  const en=cleanName(labelVal(L,/\b(?:employee(?:\s*name)?|name of employee|pay to the order of)\b\s*[:\-]?/i)); f.employee=en?titleCase(en):'';
  const gl=findLine(L,/\b(?:gross\s*(?:pay|earnings|income|wages|salary)?|total\s*(?:gross|earnings)|total\s*pay)\b/i);
  if(gl){ const n=numsIn(after1(gl,/\b(?:gross\s*(?:pay|earnings|income|wages|salary)?|total\s*(?:gross|earnings)|total\s*pay)\b/i)).filter(x=>x>=1); if(n.length){ f.gross=n[0]; if(n.length>1&&n[n.length-1]>=n[0]) f.ytd=n[n.length-1]; } }
  if(f.ytd==null){ const yl=findLine(L,/\b(?:ytd|year[- ]to[- ]date)\b.*gross|gross.*\b(?:ytd|year[- ]to[- ]date)\b/i); if(yl){ const n=numsIn(yl).filter(x=>x>=1); if(n.length) f.ytd=n[n.length-1]; } }
  const nl=findLine(L,/\bnet\s*(?:pay|amount|income|deposit)|take[- ]home\b/i); if(nl){ const n=numsIn(after1(nl,/\bnet\s*(?:pay|amount|income|deposit)|take[- ]home\b/i)).filter(x=>x>=1); if(n.length) f.net=n[0]; }
  const dl=findLine(L,/\btotal\s*deductions\b|\bdeductions\s*total\b/i); if(dl){ const n=numsIn(after1(dl,/\btotal\s*deductions\b|\bdeductions\s*total\b/i)); if(n.length) f.deductions=n[0]; }
  const grab=(rx)=>{ const l=findLine(L,rx); if(!l) return undefined; const n=numsIn(after1(l,rx)).filter(x=>x>0); return n.length?n[0]:undefined; };
  f.cpp=grab(/\bcpp\b|canada pension|c\.p\.p/i); f.ei=grab(/\bei\b(?!\w)|employment insurance|e\.i\./i); f.tax=grab(/income tax|federal tax|fed(?:eral)? (?:inc(?:ome)? )?tax|\bfit\b|tax deducted/i);
  f.city=cityOf(T);
  const rl=T.match(/\b(?:hourly\s*)?rate\b[^\d$]{0,12}\$?\s*(\d+(?:\.\d{1,4})?)/i); if(rl) f.rate=+rl[1];
  const hl=T.match(/\bhours?\b[^\d]{0,12}(\d+(?:\.\d+)?)/i); if(hl) f.hours=+hl[1];
  const pl=findLine(L,/pay period|period\s*(?:ending|end|from)|\bperiod\b/i); const pd=pl?datesIn(pl+' '+(L[L.indexOf(pl)+1]||'')):[];
  if(pd.length>=2){ f.periodStart=pd[0]; f.periodEnd=pd[1]; } else if(pd.length===1) f.periodEnd=pd[0];
  f.payDate=dateNear(L,/\b(?:pay date|date paid|payment date|cheque date|check date|issue date|paid on)\b/i)||f.periodEnd||null;
  const fq=/bi-?\s?weekly|every (?:two|2) weeks|fortnight/i.test(T)?'biweekly':/semi-?\s?monthly|twice (?:a|per) month|24 pay/i.test(T)?'semimonthly':/\bweekly\b/i.test(T)?'weekly':/\bmonthly\b/i.test(T)?'monthly':null;
  f.freq=fq;
  if(!f.freq&&f.periodStart&&f.periodEnd){ const days=Math.round((new Date(f.periodEnd)-new Date(f.periodStart))/86400000)+1; f.freq=days<=8?'weekly':days<=15?(days>=15?'semimonthly':'biweekly'):days>=27?'monthly':null; }
  const notes=paystubDerive(f); const guess={}; if(!labelVal(L,/\b(?:employer|company|issued by|paid by)\b(?:\s*name)?\s*[:\-]?/i)) guess.employer=true;
  return {f,notes,guess};
}
const PAYROLL={2024:{cpp:.0595,ympe:68500,ex:3500,ei:.0166,mie:63200},2025:{cpp:.0595,ympe:71300,ex:3500,ei:.0164,mie:65700},2026:{cpp:.0595,ympe:74600,ex:3500,ei:.0163,mie:68900}};
function payrollPlausibility(f){
  const r={cpp:null,ei:null,tax:null}; if(!f.gross||!f.freq) return r;
  const yr=f.payDate?+f.payDate.slice(0,4):2026; const T=PAYROLL[yr]||PAYROLL[yr>2026?2026:2024]; const n=PERIODS[f.freq]; const prior=(f.ytd&&f.ytd>=f.gross)?f.ytd-f.gross:null;
  const expCpp=(prior!=null&&prior>=T.ympe)?0:Math.max(0,f.gross-T.ex/n)*T.cpp; const expEi=(prior!=null&&prior>=T.mie)?0:f.gross*T.ei;
  const cmp=(act,exp)=>act==null?{st:'missing',exp}:(Math.abs(act-exp)<=Math.max(0.12*exp,2.5)?{st:'ok',exp,act}:{st:'off',exp,act});
  r.cpp=cmp(f.cpp,expCpp); r.ei=cmp(f.ei,expEi);
  if(f.tax==null) r.tax={st:'missing'}; else { const ratio=f.tax/f.gross; r.tax=(ratio<0.02||ratio>0.45)?{st:'off',act:f.tax,ratio}:{st:'ok',act:f.tax,ratio}; }
  return r;
}
function paystubDerive(f){
  const notes=[];
  const pp=payrollPlausibility(f);
  if(pp.cpp&&pp.cpp.st==='off') notes.push({lvl:'warn',txt:'CPP deducted ($'+pp.cpp.act.toFixed(2)+') is not close to the expected $'+pp.cpp.exp.toFixed(2)+' for this gross and pay period.'});
  if(pp.ei&&pp.ei.st==='off') notes.push({lvl:'warn',txt:'EI deducted ($'+pp.ei.act.toFixed(2)+') is not close to the expected $'+pp.ei.exp.toFixed(2)+'.'});
  if(pp.tax&&pp.tax.st==='off') notes.push({lvl:'warn',txt:'Income tax deducted ('+Math.round(pp.tax.ratio*100)+'% of gross) is unusually '+(pp.tax.ratio<0.02?'low':'high')+'.'});
  f.monthly=(f.gross&&f.freq)?Math.round(f.gross*PERIODS[f.freq]/12*100)/100:undefined;
  if(f.gross&&f.net&&f.net>f.gross*1.001) notes.push({lvl:'bad',txt:'Net pay is higher than gross pay.'});
  if(f.gross&&f.net&&f.deductions!=null&&Math.abs(f.gross-f.deductions-f.net)>1.5) notes.push({lvl:'bad',txt:'Gross minus deductions does not equal net pay (off by $'+Math.abs(f.gross-f.deductions-f.net).toFixed(2)+').'});
  if(f.rate&&f.hours&&f.gross&&Math.abs(f.rate*f.hours-f.gross)/f.gross>0.03) notes.push({lvl:'warn',txt:'Rate x hours ($'+(f.rate*f.hours).toFixed(2)+') differs from gross. Could be overtime or bonus.'});
  if(f.ytd&&f.gross&&f.ytd<f.gross*0.999) notes.push({lvl:'bad',txt:'Year-to-date gross is lower than this period\'s gross.'});
  if(f.ytd&&f.gross&&f.freq&&f.payDate){ const dd=new Date(f.payDate); const doy=Math.round((dd-new Date(dd.getFullYear(),0,0))/86400000); const per=Math.max(1,Math.round(doy/(365/PERIODS[f.freq]))); const exp=f.gross*per; if(f.ytd<exp*0.6||f.ytd>exp*1.4) notes.push({lvl:'warn',txt:'Year-to-date ($'+f.ytd.toLocaleString()+') is not close to what '+per+' pay periods of this size would give ($'+Math.round(exp).toLocaleString()+'). Could be a mid-year start, or a sign of editing.'}); }
  return notes;
}
function after1(line,rx){ const m=rx.exec(line); return m?line.slice(m.index+m[0].length):line; }
function cleanOrg(t){ t=String(t||'').replace(/^[\s:.\-–]+/,'').replace(/\s+(?:employee|pay|period|date|address|id)\b.*$/i,'').trim(); return t.length>2&&t.length<70?t:''; }
function xNoa(L){
  const f={}; const T=L.join(' ');
  let m=/(?:tax year|year)\D{0,15}(20\d\d)/i.exec(T)||/notice of assessment\D{0,40}(20\d\d)/i.exec(T); if(m) f.year=+m[1];
  const il=findLine(L,/\btotal income\b|\bline\s*15000\b/i); if(il){ const n=numsIn(il.replace(/line\s*15000/i,'').replace(/\b20\d\d\b/,'')).filter(x=>x>=100); if(n.length) f.totalIncome=n[n.length-1]; }
  const nl=findLine(L,/\bnet income\b|\bline\s*23600\b/i); if(nl){ const n=numsIn(nl.replace(/line\s*23600/i,'').replace(/\b20\d\d\b/,'')).filter(x=>x>=100); if(n.length) f.netIncome=n[n.length-1]; }
  return {f,notes:[]};
}
function xT4(L){
  const f={}; const T=L.join(' ');
  let m=/(?:tax year|year|année)\D{0,15}(20\d\d)/i.exec(T)||/\bT4\b\D{0,30}(20\d\d)/i.exec(T); if(m) f.year=+m[1];
  const bl=findLine(L,/\b14\b.*employment income|employment income.*\b14\b|box 14|revenus d'emploi/i); if(bl){ const n=numsIn(bl.replace(/\bbox\s*14\b/i,'').replace(/\b14\b/,'')).filter(x=>x>=100); if(n.length) f.employment=n[n.length-1]; }
  const tl=findLine(L,/\b22\b.*income tax|income tax.*\b22\b|box 22/i); if(tl){ const n=numsIn(tl.replace(/\b22\b/,'')); if(n.length) f.tax=n[n.length-1]; }
  const eo=cleanOrg(labelVal(L,/employer'?s name|nom de l'employeur/i)); f.employer=eo||orgGuess(L);
  const en=cleanName(labelVal(L,/employee'?s name|nom de l'employé/i)); f.employee=en?titleCase(en):'';
  return {f,notes:[],guess:eo?{}:{employer:true}};
}
function xLetter(L){
  const f={}, T=L.join(' ');
  f.employer=orgGuess(L)||cleanOrg(labelVal(L,/\b(?:employer|company)\b\s*[:\-]?/i));
  let m=/(?:that|confirm(?:s)?(?:\s+that)?)\s+(?:mr\.?|ms\.?|mrs\.?|mx\.?|dr\.?)?\s*([A-Z][A-Za-z'\-]+(?:\s+[A-Z][A-Za-z'\-]+){1,3})\s+(?:is|has been|was|works)\b/.exec(T); if(m) f.employee=m[1];
  m=/\b(?:position|title|role)(?:\s+of|\s+as|\s+is)?\s*[:\-]?\s*(?:a |an |the )?([A-Z][A-Za-z\/&,\- ]{2,50}?)(?=[.,;]| since| with| at | full| part| and | for |$)/.exec(T)||/\bemployed\b[^.]{0,60}?\bas\s+(?:a |an |the )?([A-Za-z][A-Za-z\/&\- ]{2,45}?)(?=[.,;]| since| with| at | full| part| and | for |$)/i.exec(T); if(m) f.title=m[1].trim();
  m=/full[- ]time|part[- ]time|contract|permanent|casual|seasonal|probation(?:ary)?/i.exec(T); if(m) f.type=m[0].toLowerCase();
  f.start=dateNear(L,/\b(?:since|start(?:ed|ing)?\s*(?:date|on)?|commenced|date of hire|hired on|joined(?: us)?(?: on)?|employed since)\b/i);
  f.letterDate=firstDate(T);
  m=/\$\s*([\d,]+(?:\.\d{1,2})?)\s*(?:per|\/|a)\s*(year|annum|yr|hour|hr|month|week)/i.exec(T)||/annual (?:salary|income|pay)\D{0,15}\$\s*([\d,]+(?:\.\d{1,2})?)()/i.exec(T);
  if(m){ const v=dnum(m[1]); const u=(m[2]||'year').toLowerCase(); const hw=/(\d{2}(?:\.\d)?)\s*hours?\s*(?:per|a|\/)\s*week/i.exec(T); const hrs=hw?+hw[1]:null;
    f.payText='$'+v.toLocaleString()+' per '+(u==='annum'||u==='yr'?'year':u==='hr'?'hour':u);
    f.annual=/year|annum|yr/.test(u)||!m[2]?v:/month/.test(u)?v*12:/week/.test(u)?v*52:(hrs?v*hrs*52:null); }
  m=/\(?\b(\d{3})\)?[-. ]\d{3}[-. ]\d{4}\b/.exec(T); if(m) f.phone=m[0];
  f.city=cityOf(T);
  return {f,notes:[],guess:{employer:true}};
}
function xCredit(L){
  const f={}, T=L.join(' '); let m, r=/(?:credit\s*score|beacon(?:\s*score)?|fico|\bscore\b)[^\d\n]{0,30}(\d{3})(?!\d)/gi;
  while((m=r.exec(T))){ const n=+m[1]; if(n>=300&&n<=900){ f.score=n; break; } }
  f.bureau=/equifax/i.test(T)?'Equifax':/transunion|trans union/i.test(T)?'TransUnion':'';
  f.reportDate=dateNear(L,/\b(?:report date|date of report|date issued|as of|generated|date requested|file date|date)\b/i);
  const cnt=(rx)=>{ const mm=rx.exec(T); return mm?+mm[1]:null; };
  f.collections=cnt(/\bcollections?\b[^\d\n]{0,25}(\d+)/i); f.publicRecords=cnt(/\bpublic records?\b[^\d\n]{0,25}(\d+)/i); f.latePayments=cnt(/(?:past due|late payments?|delinquen\w+)[^\d\n]{0,25}(\d+)/i); f.inquiries=cnt(/\binquiries\b[^\d\n]{0,25}(\d+)/i);
  f.bankruptcy=/bankruptc|consumer proposal/i.test(T)&&!/no (?:bankruptc|consumer proposal)/i.test(T);
  return {f,notes:[]};
}
function xLease(L){
  const f={}, T=L.join(' ');
  const ln=cleanNameOrg(labelVal(L,/\blandlord(?:'s)?(?:\s*legal)?(?:\s*name)?\b\s*[:\-]?/i)); if(ln) f.landlord=ln;
  const tn=cleanName(labelVal(L,/\btenant(?:'s)?(?:\s*legal)?(?:\s*name)?\b\s*[:\-]?/i)); if(tn) f.tenant=titleCase(tn);
  const ad=labelVal(L,/\b(?:rental unit address|address of (?:the )?(?:rental unit|premises)|premises|municipal address|rental unit)\b\s*[:\-]?/i); if(ad) f.address=ad.slice(0,90);
  const rm=/\brent\b[^$\d\n]{0,50}\$\s*([\d,]+(?:\.\d{2})?)/i.exec(T); if(rm) f.rent=dnum(rm[1]);
  f.start=dateNear(L,/\b(?:tenancy (?:starts?|begins?)|term (?:starts?|begins?)|commenc\w+|start date|beginning)\b/i);
  f.end=dateNear(L,/\b(?:tenancy ends?|term ends?|end date|expires?|until|terminat\w+)\b/i);
  return {f,notes:[]};
}
function cleanNameOrg(t){ t=String(t||'').replace(/^[\s:.\-–]+/,''); const m=/^[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9'.&,\- ]{1,60}?(?=\s+(?:tenant|address|phone|email|date|unit|rent)\b|$)/i.exec(t); return m?m[0].trim():''; }
function xBank(L,fileName,csvRows){
  const f={}, notes=[]; const tx=[];
  const credRx=/deposit|payroll|direct dep|salary|e-?transfer (?:from|received|rec)|refund|interest|paie|dépôt|\bpay\b/i;
  const payRx=/payroll|direct dep|salary|paie|dep(?:osit)? ?pay|employer|\bpay deposit|\bpay\b/i;
  if(csvRows){
    const hdr=csvRows[0].map(x=>String(x).toLowerCase()); const ix=rx=>hdr.findIndex(h=>rx.test(h));
    const iD=ix(/date/), iDesc=ix(/desc|detail|memo|payee|transaction|particulars/), iIn=ix(/deposit|credit|money in|inflow|amount in/), iOut=ix(/withdraw|debit|money out|outflow|amount out/), iAmt=ix(/^amount|amount$/);
    csvRows.slice(1).forEach(r=>{ const d=firstDate(r[iD]||'')||(r[iD]||'').slice(0,10); const desc=r[iDesc]||''; let amt=null,dir=null;
      if(iIn>=0&&dnum(r[iIn])){ amt=Math.abs(dnum(r[iIn])); dir='in'; } else if(iOut>=0&&dnum(r[iOut])){ amt=Math.abs(dnum(r[iOut])); dir='out'; } else if(iAmt>=0&&dnum(r[iAmt])!=null){ const v=dnum(r[iAmt]); amt=Math.abs(v); dir=v>=0?'in':'out'; }
      if(amt!=null&&d) tx.push({d:/^\d{4}-\d\d-\d\d$/.test(d)?d:(firstDate(d)||d),desc,amt,dir}); });
  } else {
    L.forEach(l=>{ const d=firstDate(l.slice(0,24)); if(!d) return; let rest=l.replace(/^\S+(?:\s+\S+){0,2}?\s(?=[A-Za-z])/,''); const n=numsIn(l.replace(/\b(20\d\d|19\d\d)[-\/.]\d{1,2}[-\/.]\d{1,2}\b/g,'')); if(!n.length) return;
      const amt=n.length>=2?n[n.length-2]:n[0]; const dir=credRx.test(l)?'in':'out'; tx.push({d,desc:rest.replace(NUM_RX,'').replace(/\s+/g,' ').trim().slice(0,40),amt,dir}); });
  }
  const dts=tx.map(t=>t.d).filter(d=>/^\d{4}-\d\d-\d\d$/.test(d)).sort();
  if(dts.length){ f.periodStart=dts[0]; f.periodEnd=dts[dts.length-1]; }
  const pay=tx.filter(t=>t.dir==='in'&&payRx.test(t.desc||'')); f.payrollCount=pay.length; f.payroll=pay.slice(0,12).map(p=>({d:p.d,amt:p.amt}));
  if(pay.length){ const months=new Set(dts.map(d=>d.slice(0,7))).size||1; f.payrollMonthly=Math.round(pay.reduce((a,b)=>a+b.amt,0)/months*100)/100; }
  f.nsf=L.concat(csvRows?csvRows.map(r=>r.join(' ')):[]).filter(l=>/\bnsf\b|insufficient funds|returned item|overdraft|non-sufficient/i.test(l)).length;
  f.txCount=tx.length;
  if(f.nsf) notes.push({lvl:'warn',txt:f.nsf+' line(s) mention NSF, returned items or overdraft.'});
  return {f,notes};
}
function parseCsv2(text){ const rows=[]; let row=[],cur='',q=false; for(let i=0;i<text.length;i++){ const c=text[i]; if(q){ if(c==='"'&&text[i+1]==='"'){ cur+='"'; i++; } else if(c==='"') q=false; else cur+=c; } else if(c==='"') q=true; else if(c===','||c===';'||c==='\t'){ row.push(cur); cur=''; } else if(c==='\n'||c==='\r'){ if(c==='\r'&&text[i+1]==='\n') i++; row.push(cur); if(row.some(x=>x.trim())) rows.push(row); row=[]; cur=''; } else cur+=c; } row.push(cur); if(row.some(x=>x.trim())) rows.push(row); return rows; }
function xSearchResult(L,kind){
  const f={}, T=L.join(' ');
  const none=/no (?:matching )?(?:records?|results?|cases?|insolvenc\w+|files?)(?: were| was)?(?: found| located| returned)?|nothing (?:was )?found|no criminal record|no record of|no adverse/i.test(T);
  const found=/\brecords? found\b|\bbankrupt(?:cy)?\s+(?:filed|discharged|estate|assignment)|\bassignment in bankruptcy|consumer proposal|\bjudgment\b|\bconvictions?\b|\bcharges?\b|court file (?:no|number)\s*[:#]?\s*[A-Z0-9\-]+/i.test(T.replace(/office of the superintendent of bankruptcy(?: canada)?/ig,'').replace(/bankruptcy and insolvency(?: records)?(?: search)?/ig,''));
  f.result=none&&!found?'none':found&&!none?'found':(none&&found?'unclear':'unclear');
  f.date=dateNear(L,/\b(?:search date|date of search|date searched|date issued|issued|date)\b/i)||firstDate(T);
  const nm=cleanName(labelVal(L,/\b(?:name searched|searched name|subject|applicant|name)\b\s*[:\-]?/i)); if(nm) f.subject=titleCase(nm);
  if(kind==='police') f.kind=/vulnerable sector/i.test(T)?'Vulnerable sector check':'Criminal record check';
  return {f,notes:[],guess:{}};
}
/* ---------- SIN removal (ADR-005 5g): a social insurance number is never kept ---------- */
// Grouped 3-3-3 (space or dash) is always a SIN shape. Nine digits in a row are removed when they pass the SIN
// check digit (Luhn), or on documents that carry a SIN (T4, NOA, paystub). MRZ lines (with '<') are left alone.
const SIN_DOCS=['t4','noa','paystub'];
function luhnOk(d){ let sum=0; for(let i=0;i<d.length;i++){ let n=+d[d.length-1-i]; if(i%2){ n*=2; if(n>9) n-=9; } sum+=n; } return sum%10===0; }
function redactSinText(t,type){
  const s=String(t==null?'':t); if(s.includes('<<')) return s;
  return s.replace(/(?<![\w.,$-])(\d{3})([ -]?)(\d{3})\2(\d{3})(?![\w-]|[.,]\d)/g,(m,a,sep,b,c)=>(sep||luhnOk(a+b+c)||SIN_DOCS.includes(type))?'[SIN removed]':m);
}
function redactSin(L,type){ return (L||[]).map(l=>redactSinText(l,type)); }
function extractDoc(type,L,fileName,csvRows){
  L=redactSin(L,type); if(csvRows) csvRows=csvRows.map(r=>r.map(c=>redactSinText(c,type)));
  if(type==='osb'||type==='court'||type==='police') return xSearchResult(L,type);
  switch(type){ case 'id':{ const f=xId(L); const g=f.nameGuess?{name:true}:{}; delete f.nameGuess; return {f,notes:[],guess:g}; } case 'paystub':return xPaystub(L,fileName); case 'noa':return xNoa(L); case 't4':return xT4(L); case 'letter':return xLetter(L); case 'credit':return xCredit(L); case 'lease':return xLease(L); case 'bank':return xBank(L,fileName,csvRows); default:return {f:{},notes:[]}; }
}


// Node tests load this file directly; in the browser `module` is undefined and this line does nothing.
if (typeof module !== 'undefined' && module.exports) module.exports = { dnum, numsIn, datesIn, firstDate, cleanName, titleCase, nameMatch, nameInText, itemsToLines, parseMrz, mrzOk, classifyDoc, xId, xPaystub, payrollPlausibility, xNoa, xT4, xLetter, xCredit, xLease, xBank, parseCsv2, xSearchResult, extractDoc, redactSin, redactSinText };
