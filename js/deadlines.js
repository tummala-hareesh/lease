/* ======================= DEADLINES (Home "needs attention") ======================= */
// Pure Ontario date rules for Home. Tested in tests/deadlines.test.js. Information, not legal advice.
//
//   rent increase (RTA s.119, s.116): earliest = (last increase or start) + 12 months; N1 served ≥ 90 days before.
//     If that date has passed, the earliest is today + 90 days (serve the N1 now).
//     Cap = guideline for the year the increase takes effect (s.120), unless the unit was first occupied as a
//     residence after 2018-11-15 (s.6.1): then no cap, same timing.
//   fixed term ends: tenancy continues month to month (s.38); reminder only.
//
//   items ─▶ bucketFor(today, due): 'now' (past or ≤7 days) · 'month' (≤31) · 'later' (≤120) · null (hidden)
// Guidelines (ontario.ca/page/rent-increase-guideline). Add the new year each summer when it is announced.
const RENT_GUIDELINES={2024:2.5, 2025:2.5, 2026:2.1, 2027:1.9};
const RENT_CONTROL_CUTOFF='2018-11-15';

function dlParse(d){ const [y,m,dd]=d.split('-').map(Number); return {y,m,d:dd}; }
function dlFmt(y,m,d){ return y+'-'+String(m).padStart(2,'0')+'-'+String(d).padStart(2,'0'); }
function dlAddDays(iso,n){ const t=new Date(iso+'T00:00:00Z'); t.setUTCDate(t.getUTCDate()+n); return t.toISOString().slice(0,10); }
function dlAddMonths(iso,n){
  const p=dlParse(iso); const total=p.y*12+(p.m-1)+n; const y=Math.floor(total/12), m=total%12+1;
  const last=new Date(Date.UTC(y,m,0)).getUTCDate(); return dlFmt(y,m,Math.min(p.d,last));
}
function dlDaysBetween(a,b){ return Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000); }
function dlNice(iso){ const p=dlParse(iso); return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][p.m-1]+' '+p.d+', '+p.y; }
function dlMoney(n){ return '$'+Number(n).toLocaleString('en-CA',{minimumFractionDigits:n%1?2:0, maximumFractionDigits:2}); }
function guidelineFor(iso){ const y=+iso.slice(0,4); return RENT_GUIDELINES[y]!=null?RENT_GUIDELINES[y]:null; }

function currentRent(t){ const h=(t.rentHistory||[]).slice().sort((a,b)=>a.from<b.from?-1:1); return h.length?h[h.length-1]:null; }
function lastIncreaseDate(t){
  if(t.lastIncreaseDate) return t.lastIncreaseDate;
  const h=(t.rentHistory||[]).slice().sort((a,b)=>a.from<b.from?-1:1);
  return h.length>1?h[h.length-1].from:'';
}
function rentIncrease(t, unit, today){
  const cur=currentRent(t); if(!t.start||!cur) return null;
  let earliest=dlAddMonths(lastIncreaseDate(t)||t.start, 12), serveBy=dlAddDays(earliest,-90);
  if(serveBy<today){ serveBy=today; earliest=dlAddDays(today,90); }
  const exempt=unit&&unit.rentControlExempt===true;
  const g=guidelineFor(earliest);
  const maxRent=!exempt&&g!=null?Math.round(cur.amount*(1+g/100)*100)/100:null;
  return {earliest, serveBy, guideline:exempt?null:g, capped:!exempt, exemptUnknown:!unit||unit.rentControlExempt==null, currentRent:cur.amount, maxRent};
}
function tenancyStatusDL(t,today){ if(t.endedOn&&today>t.endedOn) return 'ended'; if(t.start&&today<t.start) return 'upcoming'; return 'current'; }
function bucketFor(today, due){
  const n=dlDaysBetween(today,due);
  if(n<=7) return 'now'; if(n<=31) return 'month'; if(n<=120) return 'later'; return null;
}
function unitName(d,u){ const p=(d.properties||[]).find(x=>x.id===u.propertyId); return u.label+(p?' · '+p.address:''); }

// opts.toReview(screening) → true when evidence is missing or there are signals to review (evaluate() lives elsewhere).
// opts.outcomeOf is the older form ('incomplete' | 'review' count as to review), kept for callers that still pass it.
function attentionCandidates(d, today, opts){
  const out=[]; const o=opts||{};
  const units=d.units||[], tens=d.tenancies||[];
  for(const t of tens){
    const st=tenancyStatusDL(t,today); if(st==='ended') continue;
    const u=units.find(x=>x.id===t.unitId)||{label:'Rental'}; const name=unitName(d,u); const unitHref='#/rentals/'+(u.id||'');
    if(st==='current'&&o.arrearsOf){ const a=o.arrearsOf(t); const first=a&&a.rows.find(r=>r.owing>0);
      if(first) out.push({kind:'rent_unpaid', unitId:u.id, due:first.due, title:name+': '+dlMoney(a.rentOwing)+' rent unpaid since '+dlNice(first.due),
        detail:'Record the payment if it came in. If not, an N4 gives the tenant 7 days to pay (14 if served before Sept 21, 2026 for monthly rent).', action:{label:'Open rent', href:unitHref}}); }
    const who=(t.tenants||[]).map(x=>x.name).filter(Boolean).join(', ');
    if(st==='upcoming'&&dlDaysBetween(today,t.start)<=14){
      out.push({kind:'tenancy_start', unitId:u.id, due:t.start, title:name+': tenancy starts '+dlNice(t.start),
        detail:(who?who+'. ':'')+'Give the tenant a signed copy of the lease within 21 days and record the first rent.', action:{label:'Open rental', href:unitHref}});
    }
    const r=rentIncrease(t,u,today);
    if(r){
      const cap=r.capped?(r.guideline!=null?'Guideline '+r.guideline+'%: up to '+dlMoney(r.maxRent)+' (now '+dlMoney(r.currentRent)+').':'Guideline for '+r.earliest.slice(0,4)+' not announced yet.'):'Exempt from the guideline: no cap, same timing.';
      out.push({kind:'rent_increase', unitId:u.id, due:r.serveBy, title:name+': rent increase possible from '+dlNice(r.earliest),
        detail:'Serve an N1 by '+dlNice(r.serveBy)+' (at least 90 days before). '+cap, action:{label:'N1 on the LTB site', href:'https://tribunalsontario.ca/ltb/forms/', external:true}});
    }
    if(t.fixedTermEnd&&t.fixedTermEnd>=today){
      out.push({kind:'term_end', unitId:u.id, due:t.fixedTermEnd, title:name+': lease term ends '+dlNice(t.fixedTermEnd),
        detail:'The tenancy continues month to month automatically. Nothing to do unless you want a new lease, or you or family will move in (N12: 60 days\' notice, 120 days to avoid compensation).', action:{label:'Notices', href:'#/notices'}});
    }
    if(st==='current'&&u.id&&u.rentControlExempt==null&&!out.some(i=>i.kind==='exempt_unknown'&&i.unitId===u.id)){
      out.push({kind:'exempt_unknown', unitId:u.id, due:today, title:name+': does the rent-increase guideline apply?',
        detail:'Units first lived in after Nov 15, 2018 are exempt from the guideline cap. Set this once so rent-increase dates show the right limit.', action:{label:'Set it', href:unitHref}});
    }
  }
  const waiting=(d.screenings||[]).filter(s=>!s.leaseOnly&&!s.tenancyId&&s.createdAt&&dlDaysBetween(String(s.createdAt).slice(0,10),today)<=60
    &&(o.toReview?o.toReview(s):(o.outcomeOf&&['incomplete','review'].includes(o.outcomeOf(s)))));
  if(waiting.length) out.push({kind:'applicants', due:today, title:waiting.length+' applicant'+(waiting.length===1?'':'s')+' to review',
    detail:'Screenings with evidence still missing or points for you to review.', action:{label:'Open applicants', href:'#/applicants'}});
  const hasData=(d.screenings||[]).length||units.length;
  if(hasData){
    if(!d.lastBackupAt) out.push({kind:'backup', due:today, title:'Never backed up', detail:'Everything is saved only in this browser. Export an encrypted backup file.', action:{label:'Back up now', href:'#/settings/backup'}});
    else { const age=dlDaysBetween(String(d.lastBackupAt).slice(0,10),today);
      if(age>30) out.push({kind:'backup', due:today, title:'Last backup '+age+' days ago', detail:'Export a fresh encrypted backup so a cleared browser doesn\'t lose your records.', action:{label:'Back up now', href:'#/settings/backup'}}); }
  }
  const ow=d.owner||{};
  if(hasData&&!(ow.name&&ow.address)) out.push({kind:'owner_missing', due:today, title:'Add your owner details', detail:'Your legal name and address for service fill in leases and notices.', action:{label:'Open settings', href:'#/settings/edit'}});
  return out.sort((a,b)=>a.due<b.due?-1:a.due>b.due?1:0);
}
function attentionItems(d, today, opts){
  return attentionCandidates(d,today,opts).map(i=>Object.assign(i,{bucket:bucketFor(today,i.due)})).filter(i=>i.bucket);
}
function nextDate(d, today, opts){ return attentionCandidates(d,today,opts).find(i=>!bucketFor(today,i.due))||null; }

if (typeof module !== 'undefined' && module.exports) module.exports = { dlAddDays, dlAddMonths, dlDaysBetween, guidelineFor, rentIncrease, bucketFor, attentionItems, nextDate };
