/* ======================= RENT LEDGER ======================= */
// Pure. Tested in tests/rentals.test.js.
//   periods: first rent due on the start date, then on rentDueDay each month (clamped to month end),
//            amount = rent in effect on the due date (rentHistory), until today / the end of the tenancy.
//   entries: one per tenancy+month {paid, paidOn, amountDue?, nsfFee?, note?}
//   arrears: rent owing only. NSF and other fees are tracked apart: an N4 can claim rent only.
function lgDays(iso,n){ const t=new Date(iso+'T00:00:00Z'); t.setUTCDate(t.getUTCDate()+n); return t.toISOString().slice(0,10); }
function lgMonthDue(y,m,day){ const last=new Date(Date.UTC(y,m,0)).getUTCDate(); return y+'-'+String(m).padStart(2,'0')+'-'+String(Math.min(day,last)).padStart(2,'0'); }
function rentOn(t,iso){ const h=(t.rentHistory||[]).slice().sort((a,b)=>a.from<b.from?-1:1); let a=h.length?h[0].amount:0; for(const x of h) if(x.from<=iso) a=x.amount; return a; }
function periodsDue(t,until){
  if(!t.start||!(t.rentHistory||[]).length) return [];
  const end=t.endedOn&&t.endedOn<until?t.endedOn:until; const out=[];
  let y=+t.start.slice(0,4), m=+t.start.slice(5,7);
  out.push({period:t.start.slice(0,7), due:t.start, amount:rentOn(t,t.start)});
  for(let i=0;i<600;i++){
    m++; if(m>12){ m=1; y++; }
    const due=lgMonthDue(y,m,t.rentDueDay||1); if(due>end) break;
    out.push({period:due.slice(0,7), due, amount:rentOn(t,due)});
  }
  return out.filter(p=>p.due<=end);
}
function arrears(t,entries,today){
  const mine=(entries||[]).filter(e=>e.tenancyId===t.id);
  const rows=periodsDue(t,today).map(p=>{
    const e=mine.find(x=>x.period===p.period)||{};
    const amount=e.amountDue!=null?e.amountDue:p.amount, paid=e.paid||0;
    return {period:p.period, due:p.due, amount, paid, owing:Math.max(0,Math.round((amount-paid)*100)/100), paidOn:e.paidOn||'', nsfFee:e.nsfFee||0, note:e.note||''};
  });
  const rentOwing=Math.round(rows.reduce((a,r)=>a+r.owing,0)*100)/100;
  const feesOwing=Math.round(mine.reduce((a,e)=>a+(e.nsfFee||0),0)*100)/100;
  return {rows, rentOwing, feesOwing};
}
// Fields for the N4 draft: from the first unpaid rent period to the day before the period after the last unpaid one.
function n4Fields(t,entries,today){
  const a=arrears(t,entries,today); const unpaid=a.rows.filter(r=>r.owing>0); if(!unpaid.length) return null;
  const first=unpaid[0], last=unpaid[unpaid.length-1];
  const lastIdx=a.rows.indexOf(last); const y=+last.due.slice(0,4), m=+last.due.slice(5,7);
  const nextDue=lastIdx<a.rows.length-1?a.rows[lastIdx+1].due:lgMonthDue(m===12?y+1:y, m===12?1:m+1, t.rentDueDay||1);
  return {periodFrom:first.due, periodTo:lgDays(nextDue,-1), amountOwed:a.rentOwing, rentAmount:rentOn(t,today)};
}
function setEntry(entries,tenancyId,period,fields,mkId){
  for(const k of ['paid','amountDue','nsfFee']) if(fields[k]!=null&&!(isFinite(fields[k])&&fields[k]>=0)) { const e=new Error('Amounts must be zero or more.'); e.code='bad_amount'; throw e; }
  let e=entries.find(x=>x.tenancyId===tenancyId&&x.period===period);
  if(!e){ e={id:mkId(), tenancyId, period}; entries.push(e); }
  Object.assign(e,fields); return e;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { periodsDue, arrears, n4Fields, setEntry, rentOn };
