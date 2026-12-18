/* ======================= RENTALS (properties, units, tenancies) ======================= */
// Pure data operations on the v2 store. Tested in tests/rentals.test.js.
//   property 1─* unit 1─* tenancy (one open at a time; history kept)   screening ─tenancyId─▶ tenancy
// Address parsing and keys come from js/store.js (splitAddress, addrKey, rentNumber).
const RNT=(typeof splitAddress!=='undefined')?{splitAddress, addrKey, rentNumber, tenancyStatus}:require('./store.js');

function rentalError(code,msg){ const e=new Error(msg); e.code=code; return e; }
function exemptValue(v){ return v===true||v==='yes'?true:v===false||v==='no'?false:null; }
function addRental(d,{address,label,exempt},mkId){
  const addr=String(address||'').replace(/\s+/g,' ').trim(); if(!addr) throw rentalError('address_required','Enter the rental address.');
  const lab=String(label||'').replace(/\s+/g,' ').trim()||'Main unit';
  const key=RNT.addrKey(addr);
  let p=d.properties.find(x=>RNT.addrKey(x.address)===key);
  if(!p){ p={id:mkId(), address:addr}; d.properties.push(p); }
  if(d.units.some(u=>u.propertyId===p.id&&u.label.toLowerCase()===lab.toLowerCase())) throw rentalError('duplicate_unit','That unit already exists at this address.');
  const u={id:mkId(), propertyId:p.id, label:lab, rentControlExempt:exemptValue(exempt)}; d.units.push(u); return u;
}
function parseTenants(v,email,phone){
  const names=Array.isArray(v)?v.map(x=>typeof x==='string'?x:x.name):String(v||'').split(/[,;\n]/);
  return names.map(x=>String(x||'').trim()).filter(Boolean).map((name,i)=>({name, email:i===0?(email||''):'', phone:i===0?(phone||''):''}));
}
function checkTenancyFields(f){
  const tenants=parseTenants(f.tenants,f.email,f.phone); if(!tenants.length) throw rentalError('tenant_required','Enter at least one tenant name.');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(f.start||'')) throw rentalError('start_required','Enter the date the tenancy starts.');
  const rent=RNT.rentNumber(f.rent); if(!rent) throw rentalError('rent_required','Enter the monthly rent.');
  const term=f.term==='fixed'?'fixed':'monthly';
  if(term==='fixed'&&f.fixedTermEnd&&f.fixedTermEnd<=f.start) throw rentalError('term_end_before_start','The fixed term must end after it starts.');
  const day=Math.min(31,Math.max(1,parseInt(f.rentDueDay,10)||1));
  return {tenants, start:f.start, rent, term, fixedTermEnd:term==='fixed'?(f.fixedTermEnd||''):'', rentDueDay:day, deposit:RNT.rentNumber(f.deposit)};
}
function unitIsFree(d,unitId,start,exceptId){
  return d.tenancies.filter(t=>t.unitId===unitId&&t.id!==exceptId).every(t=>t.endedOn&&start>t.endedOn);
}
function addTenancy(d,unitId,f,mkId){
  const c=checkTenancyFields(f);
  if(!unitIsFree(d,unitId,c.start)) throw rentalError('unit_occupied','This unit already has a tenancy for that date. End it first.');
  const t={id:mkId(), unitId, tenants:c.tenants, start:c.start, term:c.term, fixedTermEnd:c.fixedTermEnd, rentPeriod:'monthly',
    rentDueDay:c.rentDueDay, rentHistory:[{from:c.start, amount:c.rent}], deposit:c.deposit, lastIncreaseDate:null, screeningId:f.screeningId||null, endedOn:null};
  d.tenancies.push(t); return t;
}
// Edits details; rent changes after the start go through recordIncrease so history stays right.
function updateTenancy(d,t,f){
  const c=checkTenancyFields(Object.assign({rent:(t.rentHistory[0]||{}).amount},f));
  if(!unitIsFree(d,t.unitId,c.start,t.id)) throw rentalError('unit_occupied','Another tenancy covers that start date.');
  const tenants=c.tenants.map(n=>{ const old=t.tenants.find(x=>x.name===n.name)||{}; return Object.assign({},old,n,{email:n.email||old.email||'', phone:n.phone||old.phone||''}); });
  Object.assign(t,{tenants, start:c.start, term:c.term, fixedTermEnd:c.fixedTermEnd, rentDueDay:c.rentDueDay, deposit:c.deposit});
  if(t.rentHistory.length<=1) t.rentHistory=[{from:c.start, amount:c.rent}]; else t.rentHistory[0].from=c.start;
  return t;
}
function endTenancy(d,id,endedOn){
  const t=d.tenancies.find(x=>x.id===id); if(!t) throw rentalError('not_found','Tenancy not found.');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(endedOn||'')) throw rentalError('date_required','Enter the last day of the tenancy.');
  if(endedOn<t.start) throw rentalError('end_before_start','The last day must be on or after the start.');
  t.endedOn=endedOn; return t;
}
function recordIncrease(t,from,amount){
  const a=RNT.rentNumber(amount); if(!a) throw rentalError('rent_required','Enter the new monthly rent.');
  const last=t.rentHistory.length?t.rentHistory[t.rentHistory.length-1].from:t.start;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(from||'')||from<=last) throw rentalError('increase_before_last','The increase must take effect after '+last+'.');
  t.rentHistory.push({from, amount:a}); t.lastIncreaseDate=from; return t;
}
function currentTenancy(d,unitId,today){
  const ts=d.tenancies.filter(t=>t.unitId===unitId&&!(t.endedOn&&today>t.endedOn));
  const live=ts.filter(t=>t.start<=today).sort((a,b)=>a.start<b.start?1:-1)[0];
  return live||ts.sort((a,b)=>a.start<b.start?-1:1)[0]||null;
}
// When a lease is generated from a screening: find or create its unit and tenancy (once).
function ensureTenancyForScreening(d,s,mkId){
  if(s.tenancyId){ const t=d.tenancies.find(x=>x.id===s.tenancyId); if(t) return t; }
  const a=RNT.splitAddress(s.rental&&s.rental.property); if(!a) return null;
  const key=RNT.addrKey(a.property);
  let p=d.properties.find(x=>RNT.addrKey(x.address)===key); if(!p){ p={id:mkId(), address:a.property}; d.properties.push(p); }
  let u=d.units.find(x=>x.propertyId===p.id&&x.label.toLowerCase()===a.unit.toLowerCase());
  if(!u){ u={id:mkId(), propertyId:p.id, label:a.unit, rentControlExempt:null}; d.units.push(u); }
  s.unitId=u.id;
  const ag=s.agreement||{}, ap=s.applicant||{}, rent=RNT.rentNumber(s.rental.rent), start=s.rental.moveIn||'';
  const t={id:mkId(), unitId:u.id, tenants:[{name:ap.name||'', email:ap.email||'', phone:ap.phone||''}], start,
    term:ag.termType==='fixed'?'fixed':'monthly', fixedTermEnd:ag.termType==='fixed'?(ag.termEnd||''):'', rentPeriod:'monthly',
    rentDueDay:parseInt(ag.rentDay,10)||1, rentHistory:rent?[{from:start, amount:rent}]:[], deposit:null, lastIncreaseDate:null, screeningId:s.id, endedOn:null};
  d.tenancies.push(t); s.tenancyId=t.id; return t;
}

if (typeof module !== 'undefined' && module.exports) module.exports = { addRental, addTenancy, updateTenancy, endTenancy, recordIncrease, currentTenancy, ensureTenancyForScreening, parseTenants };
