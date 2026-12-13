/* ======================= STORE (v2) ======================= */
// Where the app's data lives, and the one-time upgrade from the v1 format. Pure parts tested in tests/store.test.js.
//
//   localStorage['lease:v2']           ◀── save() writes the whole store (rev+1)
//   localStorage['tenantScreening:v1'] ◀── save() also writes projectToV1(data), so redeploying the old app
//                                          (rollback) still shows current screenings and owner profiles
//
//   first load:  lease:v2 present? ── yes ─▶ use it (unreadable → read-only + "nothing was deleted" + export)
//                     │ no
//                     ▼
//               tenantScreening:v1 present? ── no ─▶ empty store (nothing written until the first change)
//                     │ yes
//                     ▼
//               migrateV1() ─▶ write lease:v2 ─▶ toast "Upgraded…"   (v1 key is never deleted)
//                     │ fails
//                     ▼
//               read-only; v1 untouched; offer export of the raw saved data
//
// v2 = the v1 fields the existing screens use (screenings, owner, ownerProfiles, settings, lastBackupAt)
//    + schema, rev, updatedAt, properties[], units[], tenancies[], ledger[], notices[],
//    + auditLog[] (append-only, hash-chained events, no personal data: js/audit.js) and retainedRecords[] (ADR-005 5h minimal records), added
//      to older v2 data on load. units[].policies[] (ADR-005 5d) appear when a unit's screening policy is locked.
// The lease stays in screening.agreement for now; a tenancy points at it through screeningId (one copy only).
const STORE_V1_KEY='tenantScreening:v1', STORE_V2_KEY='lease:v2', STORE_SCHEMA=2;
const V1_FIELDS=['screenings','owner','ownerProfiles','settings','lastBackupAt'];

function storeError(code,msg){ const e=new Error(msg); e.code=code; return e; }
function blankOwner(){ return {name:'',address:'',phone:'',email:''}; }
function cleanSpaces(s){ return String(s||'').replace(/\s+/g,' ').trim(); }
function addrKey(s){ return cleanSpaces(String(s||'').toLowerCase().replace(/[.,#]/g,' ')); }
function rentNumber(v){ const n=parseFloat(String(v==null?'':v).replace(/[$,\s]/g,'')); return isFinite(n)&&n>0?n:null; }

// "12 Elm St, Unit 2, Oakville" → {property:"12 Elm St, Oakville", unit:"Unit 2"}; no designator → "Main unit".
const UNIT_NUMBERED=/(?:^|[\s,])(unit|apt\.?|apartment|suite|ste\.?)\s*#?\s*([0-9]+[a-z]?|[a-z])(?=$|[\s,])|(?:^|[\s,])#\s*([0-9]+[a-z]?)(?=$|[\s,])/i;
const UNIT_NAMED=/(?:^|[\s,])(basement|upper|lower|main floor|ground floor|rear|front|coach house|loft|garden suite)(?=$|[\s,])/i;
function titleWord(w){ return w.replace(/\.$/,'').toLowerCase().replace(/(^|\s)\S/g,c=>c.toUpperCase()); }
function splitAddress(raw){
  const s=cleanSpaces(raw); if(!s) return null;
  let unit='Main unit', rest=s, m;
  if((m=s.match(UNIT_NUMBERED))){
    const word=m[1]?titleWord(m[1]):'Unit'; const num=(m[2]||m[3]).toUpperCase();
    unit=(/^(Apartment|Ste)$/.test(word)?(word==='Ste'?'Suite':'Apt'):word)+' '+num; rest=s.replace(m[0],' ');
  } else if((m=s.match(UNIT_NAMED))){ unit=titleWord(m[1]); rest=s.replace(m[0],' '); }
  rest=cleanSpaces(rest.replace(/\s*,\s*(,\s*)+/g,', ').replace(/^[\s,]+|[\s,]+$/g,'').replace(/\s+,/g,','));
  return {property:rest||s, unit};
}

function blankV2(now){
  return {schema:STORE_SCHEMA, rev:1, updatedAt:now, migratedFromV1At:null, lastBackupAt:null, settings:{},
    owner:blankOwner(), ownerProfiles:[], screenings:[], properties:[], units:[], tenancies:[], ledger:[], notices:[], auditLog:[], retainedRecords:[]};
}
function ensureV2Shape(d){
  for(const k of ['screenings','ownerProfiles','properties','units','tenancies','ledger','notices','auditLog','retainedRecords']) if(!Array.isArray(d[k])) d[k]=[];
  if(!d.owner||typeof d.owner!=='object') d.owner=blankOwner();
  if(!d.settings||typeof d.settings!=='object') d.settings={};
  if(typeof d.rev!=='number') d.rev=1;
  return d;
}
// Accepts: null (nothing saved), v1 data, an old export {exportedAt, data}, or v2 data (returned as is). Throws code bad_data.
function migrateV1(input, opts){
  const o=opts||{}; const mkId=o.uid||(typeof uid==='function'?uid:()=>Math.random().toString(36).slice(2,10));
  const now=(o.now||(()=>new Date().toISOString()))();
  if(input==null) return blankV2(now);
  if(typeof input!=='object'||Array.isArray(input)) throw storeError('bad_data','This is not LEASE data.');
  let src=input; if(!Array.isArray(src.screenings)&&src.data&&typeof src.data==='object') src=src.data;
  if(src.schema===STORE_SCHEMA) return ensureV2Shape(JSON.parse(JSON.stringify(src)));
  if(!Array.isArray(src.screenings)) throw storeError('bad_data','This is not LEASE data.');
  const v1=JSON.parse(JSON.stringify(src)); const d=blankV2(now);
  for(const k of V1_FIELDS) if(v1[k]!==undefined) d[k]=v1[k];
  if(!d.owner||typeof d.owner!=='object') d.owner=blankOwner();
  if(!Array.isArray(d.ownerProfiles)) d.ownerProfiles=[];
  if(!d.settings||typeof d.settings!=='object') d.settings={};
  d.migratedFromV1At=now;
  const props=new Map(), units=new Map();
  for(const s of d.screenings){
    const a=splitAddress(s&&s.rental&&s.rental.property); if(!a) continue;
    const pk=addrKey(a.property);
    if(!props.has(pk)){ const p={id:mkId(), address:a.property}; props.set(pk,p); d.properties.push(p); }
    const p=props.get(pk), uk=pk+'|'+a.unit.toLowerCase();
    if(!units.has(uk)){ const u={id:mkId(), propertyId:p.id, label:a.unit, rentControlExempt:null}; units.set(uk,u); d.units.push(u); }
    s.unitId=units.get(uk).id;
    const ag=s.agreement||{};
    if(ag.generatedAt){
      const start=(s.rental&&s.rental.moveIn)||''; const rent=rentNumber(s.rental&&s.rental.rent);
      const ap=s.applicant||{};
      const t={id:mkId(), unitId:s.unitId, tenants:[{name:ap.name||'', email:ap.email||'', phone:ap.phone||''}],
        start, term:ag.termType==='fixed'?'fixed':'monthly', fixedTermEnd:ag.termType==='fixed'?(ag.termEnd||''):'',
        rentPeriod:'monthly', rentDueDay:parseInt(ag.rentDay,10)||1, rentHistory:rent?[{from:start, amount:rent}]:[],
        deposit:null, lastIncreaseDate:null, screeningId:s.id, endedOn:null};
      d.tenancies.push(t); s.tenancyId=t.id;
    }
  }
  return d;
}
function projectToV1(d){ const o={}; for(const k of V1_FIELDS) if(d[k]!==undefined) o[k]=d[k]; return o; }
// A fixed term ending does not end an Ontario tenancy (it continues month to month), so only endedOn ends it.
function tenancyStatus(t, todayISO){
  if(t.endedOn&&todayISO>t.endedOn) return 'ended';
  if(t.start&&todayISO<t.start) return 'upcoming';
  return 'current';
}
function isStale(ourRev, storedText){
  if(!storedText) return false; let j; try{ j=JSON.parse(storedText); }catch(e){ return false; }
  return !!j&&typeof j.rev==='number'&&j.rev>ourRev;
}

/* ---------- browser side (uses localStorage; not run in Node tests) ---------- */
let storeReadOnly=false, storeStartup=null;
function load(){
  storeReadOnly=false; storeStartup=null;
  const v2=localStorage.getItem(STORE_V2_KEY);
  if(v2){
    try{ data=migrateV1(JSON.parse(v2)); }
    catch(e){ data=migrateV1(null); storeReadOnly=true; storeStartup={kind:'unreadable', key:STORE_V2_KEY}; }
    return;
  }
  const v1=localStorage.getItem(STORE_V1_KEY);
  if(!v1){ data=migrateV1(null); return; }
  try{ data=migrateV1(JSON.parse(v1)); }
  catch(e){ data=migrateV1(null); storeReadOnly=true; storeStartup={kind:'upgrade_failed', key:STORE_V1_KEY}; return; }
  try{ localStorage.setItem(STORE_V2_KEY, JSON.stringify(data)); }
  catch(e){ storeStartup={kind:'upgrade_unsaved'}; return; }
  storeStartup={kind:'upgraded', screenings:data.screenings.length, units:data.units.length};
}
function save(){
  if(storeReadOnly){ toast('Not saved: your saved data could not be read. Export it from Settings before changing anything.'); return false; }
  if(isStale(data.rev, localStorage.getItem(STORE_V2_KEY))){ reloadFromStorage('Another tab saved newer data, so it was loaded here. Your last change was not saved: please redo it.'); return false; }
  data.rev=(data.rev||0)+1; data.updatedAt=new Date().toISOString();
  try{ localStorage.setItem(STORE_V2_KEY, JSON.stringify(data)); }
  catch(e){ data.rev--; toast('Not saved: this browser\'s storage is full. Export a backup, then delete old screenings.'); return false; }
  try{ localStorage.setItem(STORE_V1_KEY, JSON.stringify(projectToV1(data))); }
  catch(e){ console.warn('LEASE: rollback copy (v1) not written:', e && e.name); }
  if(typeof queueAuditSeal==='function') queueAuditSeal(); // ADR-006 6a: hash new audit events (async), then save again
  return true;
}
// Replace everything (backup import). Keeps rev ahead of what is stored so save() doesn't treat it as stale.
function replaceData(next){
  let stored=0; try{ stored=(JSON.parse(localStorage.getItem(STORE_V2_KEY)||'{}').rev)||0; }catch(e){}
  next.rev=Math.max(stored, data.rev||0, next.rev||0); data=next; storeReadOnly=false; return save();
}
function reloadFromStorage(msg){
  try{ data=migrateV1(JSON.parse(localStorage.getItem(STORE_V2_KEY))); storeReadOnly=false; }catch(e){ return; }
  render(); if(msg) toast(msg);
}
function exportStoredRaw(){
  const key=(storeStartup&&storeStartup.key)||STORE_V2_KEY; const raw=localStorage.getItem(key)||'';
  downloadText(raw, 'lease-saved-data-'+key.replace(/[^a-z0-9]/gi,'-')+'.json'); toast('Saved data exported as it is stored');
}
function storeStartupMessage(){
  const s=storeStartup; if(!s) return;
  if(s.kind==='upgraded'&&s.screenings) toast('LEASE upgraded. '+s.screenings+' screening'+(s.screenings===1?'':'s')+' carried over'+(s.units?', '+s.units+' rental unit'+(s.units===1?'':'s')+' found':'')+'.');
  if(s.kind==='upgrade_unsaved') toast('LEASE upgraded for this visit, but could not save the upgrade: storage is full. Export a backup.');
  if(s.kind==='unreadable'||s.kind==='upgrade_failed') toast('Your saved data could not be read. Nothing was deleted. Export it from Owner profile > Backup.');
}
function onStorageEvent(e){ if(e.key===STORE_V2_KEY&&e.newValue) reloadFromStorage('Updated from another tab.'); }

if (typeof module !== 'undefined' && module.exports) module.exports = { STORE_V1_KEY, STORE_V2_KEY, migrateV1, projectToV1, splitAddress, addrKey, rentNumber, tenancyStatus, isStale };
