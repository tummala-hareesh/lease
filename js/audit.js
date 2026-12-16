/* ======================= AUDIT LOG (ADR-006 6a) ======================= */
// Append-only and hash-chained: tamper-EVIDENT, not tamper-proof. In a browser the landlord controls the data, so
// anyone can rewrite the whole chain; what the chain gives is that an edit, a deletion or a reordering of an entry
// after it was sealed shows up as a break, and an exported head hash pins what existed at that moment.
// Pure; tested in tests/audit.test.js. No personal data in any event (ids, types, hashes, counts only).
//
//   appendAudit(data, event, at)  SYNCHRONOUS ─▶ {seq, at, type, ref, …event, prev:null, hash:null}   (unsealed)
//   sealAudit(data, crypto)       ASYNC (WebCrypto SHA-256) ─▶ for each unsealed entry at the tail, in order:
//                                   seq (if missing), prev = previous hash (genesis: 64 zeros),
//                                   hash = hex sha256(prev + canonicalJSON(entry without hash))
//   verifyAudit(log, crypto)      ASYNC ─▶ {ok, brokenAt (index), sealed, pending, head}
//
// Why two steps: hashing in the browser (crypto.subtle) is async, and the callers that log (policy lock, retention,
// consent, document read, decision) are synchronous. They append; save() then queues sealAudit, and every export
// awaits it first. Entries written before the chain existed (B10: {at,type,ref[,counts]}) are simply unsealed
// entries: the first seal gives them seq/prev/hash once; a sealed entry is never rewritten. An unsealed entry
// BEFORE a sealed one is a break (nothing legitimate produces it), and sealAudit refuses to paper over it.
// Without WebCrypto (the app opened as a file, not from its web address) entries stay unsealed until it is.
const AUDIT_GENESIS='0'.repeat(64);

function canonicalJSON(v){
  if(v===null||typeof v!=='object') return JSON.stringify(v===undefined?null:v);
  if(Array.isArray(v)) return '['+v.map(x=>canonicalJSON(x===undefined?null:x)).join(',')+']';
  return '{'+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canonicalJSON(v[k])).join(',')+'}';
}
function auditSealed(e){ return !!(e&&typeof e.hash==='string'&&e.hash); }
function auditPending(log){ return (log||[]).filter(e=>!auditSealed(e)).length; }
function auditHead(log){ const l=log||[]; for(let i=l.length-1;i>=0;i--) if(auditSealed(l[i])) return l[i].hash; return null; }
function auditNextSeq(log){ let m=0; for(const e of log||[]) if(typeof e.seq==='number'&&e.seq>m) m=e.seq; return Math.max(m,(log||[]).length)+1; }
function appendAudit(d,event,at){
  if(!Array.isArray(d.auditLog)) d.auditLog=[];
  const ev=Object.assign({},event||{}); delete ev.seq; delete ev.at; delete ev.prev; delete ev.hash;
  const e=Object.assign({seq:auditNextSeq(d.auditLog), at:at||new Date().toISOString()}, ev, {prev:null, hash:null});
  d.auditLog.push(e); return e;
}
function auditCrypto(c){ const x=c||(typeof crypto!=='undefined'?crypto:null); return x&&x.subtle?x:null; }
async function auditSha256(c,str){
  const h=await c.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
async function auditEntryHash(c,e){ const rest=Object.assign({},e); delete rest.hash; return auditSha256(c,(e.prev||'')+canonicalJSON(rest)); }
// Index of the first unsealed entry, or -1 if an unsealed entry sits before a sealed one (a break).
function auditTail(log){
  const i=log.findIndex(e=>!auditSealed(e)); if(i<0) return log.length;
  for(let j=i+1;j<log.length;j++) if(auditSealed(log[j])) return -1;
  return i;
}
async function sealAudit(d,c){
  const cr=auditCrypto(c); const log=(d&&Array.isArray(d.auditLog))?d.auditLog:[];
  if(!cr) return {ok:true, sealed:0, unavailable:true};
  const start=auditTail(log); if(start<0) return {ok:false, sealed:0};
  let n=0;
  for(let i=start;i<log.length;i++){ // log.length re-read: entries appended while hashing are sealed too
    const e=log[i]; if(auditSealed(e)) continue;
    if(typeof e.seq!=='number') e.seq=i>0&&typeof log[i-1].seq==='number'?log[i-1].seq+1:i+1;
    e.prev=i>0?log[i-1].hash:AUDIT_GENESIS;
    if(!e.prev) return {ok:false, sealed:n};
    delete e.hash; e.hash=await auditEntryHash(cr,e); n++;
  }
  return {ok:true, sealed:n};
}
async function verifyAudit(log,c){
  const l=log||[]; const cr=auditCrypto(c); const pending=auditPending(l);
  const tail=auditTail(l);
  let sealed=0, prev=AUDIT_GENESIS, brokenAt=null;
  const upto=tail<0?l.length:tail;
  for(let i=0;i<upto;i++){
    const e=l[i];
    if(!auditSealed(e)){ brokenAt=i; break; }
    if(e.prev!==prev){ brokenAt=i; break; }
    if(cr&&(await auditEntryHash(cr,e))!==e.hash){ brokenAt=i; break; }
    prev=e.hash; sealed++;
  }
  if(brokenAt===null&&tail<0) brokenAt=l.findIndex(e=>!auditSealed(e));
  return {ok:brokenAt===null, brokenAt, sealed, pending, head:auditHead(l)};
}
function auditStatusText(v,n){
  const ev=n+' event'+(n===1?'':'s');
  if(!v) return 'Audit log: '+ev;
  if(!v.ok) return 'Audit log: '+ev+' · chain broken at event '+((v.brokenAt||0)+1)+': entries from there on were changed, removed or reordered';
  if(v.pending) return 'Audit log: '+ev+' · '+v.pending+' event'+(v.pending===1?'':'s')+' waiting to be sealed'+(v.sealed?' · the rest verified ✓':'');
  return 'Audit log: '+ev+(n?' · chain verified ✓':'');
}
function auditExportJSON(log,at){
  return JSON.stringify({format:'lease-audit-log', version:1, exportedAt:at,
    note:'Hash-chained audit log: tamper-evident, not tamper-proof. Each hash is SHA-256 of the previous hash followed by the event (keys sorted, without its hash). No personal data.',
    genesis:AUDIT_GENESIS, head:auditHead(log), events:log||[]},null,2);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { AUDIT_GENESIS, canonicalJSON, appendAudit, sealAudit, verifyAudit, auditPending, auditHead, auditStatusText, auditExportJSON };
