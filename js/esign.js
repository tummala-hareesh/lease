/* ======================= E-SIGNING THE STANDARD LEASE (#31) ======================= */
// Pure; tested in tests/esign.test.js. The screens are in js/ui-esign.js.
// Signing happens on this device, with everyone present (or passing the phone around). No signing service and no
// server: the lease, the signatures and the signed PDF stay in this browser, like everything else in LEASE.
//
//   signingParties(owner, s) ─▶ [{key, role, name}]             same order as section 17 of the PDF
//   termsHash(crypto, owner, s) ─▶ sha256 of the terms           taken when signing starts, checked again at the end
//   newSigning(parties, termsHash, at) ─▶ session                 in memory only (ui.esign), never saved half-signed
//   signParty(session, key, {consent, method:'drawn'|'typed', image|typed}, at) ─▶ new session
//   signingStatus(session) ─▶ {signed, total, complete, label}
//   signingRecordLines(session) ─▶ lines for the "Electronic signing record" page of the signed PDF
//   signedLeaseMeta / attachedLeaseMeta ─▶ what the tenancy keeps (hashes, times, methods; never signature images)
//   leaseSignedEvent(tenancyId, meta) ─▶ audit event (ids, hashes, counts: no personal data, ADR-006)
//
// Ontario: the Electronic Commerce Act, 2000 lets an electronic signature meet a legal requirement for a signature
// (s. 11) when it reliably identifies the person and is associated with the document, and nobody has to use one
// without consenting (s. 3). The consent tick, the printed name next to each signature, the time and the terms
// fingerprint on the record page are that association. Information, not legal advice: docs/e-signing.md.
const ESIGN_CONSENT='I agree to sign this lease electronically, and that my electronic signature has the same effect as signing on paper.';
const ESIGN_MAX_ATTACH=20*1024*1024;

function esignError(code,msg){ const e=new Error(msg||code); e.code=code; return e; }
function esignNorm(n){ return String(n||'').trim().replace(/\s+/g,' ').toLowerCase(); }
// people: everyone renting (leaseTenants in js/lease-form.js); without it, the applicant and the typed-in names.
function signingParties(owner,s,people){
  const ag=(s&&s.agreement)||{}, o=owner||{}, a=(s&&s.applicant)||{};
  const out=[{key:'landlord', role:'Landlord', name:String(o.name||'').trim()}];
  if(String(ag.coLandlord||'').trim()) out.push({key:'co-landlord', role:'Co-landlord', name:String(ag.coLandlord).trim()});
  if(people){ people.forEach((p,i)=>out.push({key:i?'tenant-'+(i+1):'tenant', role:i?'Additional Tenant':'Tenant', name:p.name})); return out; }
  out.push({key:'tenant', role:'Tenant', name:String(a.name||'').trim()});
  String(ag.additionalTenants||'').split('\n').map(x=>x.trim()).filter(Boolean)
    .forEach((n,i)=>out.push({key:'tenant-'+(i+2), role:'Additional Tenant', name:n}));
  return out;
}
function esignCanonical(v){
  if(v===null||typeof v!=='object') return JSON.stringify(v===undefined?null:v);
  if(Array.isArray(v)) return '['+v.map(esignCanonical).join(',')+']';
  return '{'+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+esignCanonical(v[k])).join(',')+'}';
}
function termsOf(owner,s,people){
  const o=owner||{}, a=(s&&s.applicant)||{}, ag=Object.assign({},(s&&s.agreement)||{});
  delete ag.generatedAt;
  return {landlord:{name:o.name||'', address:o.address||'', phone:o.phone||'', email:o.email||''},
    tenant:{name:a.name||'', email:a.email||'', phone:a.phone||''}, rental:(s&&s.rental)||{}, agreement:ag,
    people:people?people.map(p=>({name:p.name, email:p.email||'', phone:p.phone||''})):undefined};
}
async function termsHash(c,owner,s,people){
  const h=await c.subtle.digest('SHA-256', new TextEncoder().encode(esignCanonical(termsOf(owner,s,people))));
  return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
async function bytesSha256(c,bytes){
  const h=await c.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function newSigning(parties,terms,at){
  const missing=parties.find(p=>!p.name);
  if(missing) throw esignError('party_name_missing','Add the '+missing.role.toLowerCase()+"'s name before signing.");
  return {startedAt:at, termsSha256:terms, parties:parties.map(p=>({key:p.key, role:p.role, name:p.name, signedAt:null, method:null, consent:false, image:null, typed:null}))};
}
function signParty(sess,key,sig,at){
  const i=sess.parties.findIndex(p=>p.key===key);
  if(i<0) throw esignError('unknown_party','Unknown party.');
  const p=sess.parties[i], g=sig||{};
  if(p.signedAt) throw esignError('already_signed',p.role+' has already signed.');
  if(g.consent!==true) throw esignError('consent_required','Tick the box to agree to sign electronically.');
  let image=null, typed=null;
  if(g.method==='drawn'){ if(!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(String(g.image||''))) throw esignError('signature_required','Draw a signature first.'); image=g.image; }
  else if(g.method==='typed'){ if(!esignNorm(g.typed)) throw esignError('signature_required','Type your full name to sign.');
    if(esignNorm(g.typed)!==esignNorm(p.name)) throw esignError('typed_name_mismatch','Type your name exactly as printed: '+p.name+'.'); typed=String(g.typed).trim().replace(/\s+/g,' '); }
  else throw esignError('signature_required','Draw a signature or type your name.');
  const parties=sess.parties.slice(); parties[i]=Object.assign({},p,{signedAt:at, method:g.method, consent:true, image, typed});
  return Object.assign({},sess,{parties});
}
function signingStatus(sess){
  const total=sess?sess.parties.length:0, signed=sess?sess.parties.filter(p=>p.signedAt).length:0;
  const complete=total>0&&signed===total;
  return {signed, total, complete, label:complete?'Signed by everyone':signed?signed+' of '+total+' signed':'Not signed yet'};
}
function esignUtc(iso){ return String(iso||'').replace('T',' ').slice(0,16)+' UTC'; }
function signingRecordLines(sess){
  return [
    'Consent: each person below ticked "'+ESIGN_CONSENT+'"',
    ...sess.parties.map(p=>p.role+': '+p.name+' · '+(p.method==='drawn'?'drew a signature':p.method==='typed'?'typed their name':'not signed')+(p.signedAt?' · '+esignUtc(p.signedAt):'')),
    'Signed together on one device. Signing started '+esignUtc(sess.startedAt)+'.',
    'Terms fingerprint (SHA-256 of the parties, unit, rent and every lease term when signing started; unchanged at the end):',
    sess.termsSha256,
  ];
}
function signedLeaseMeta(sess,sha,storeKey,at,attachmentSha){
  if(!signingStatus(sess).complete) throw esignError('not_complete','Everyone has to sign first.');
  return {completedAt:at, sha256:sha, termsSha256:sess.termsSha256, source:'signed-here', storeKey, ...(attachmentSha?{attachmentSha256:attachmentSha}:{}),
    parties:sess.parties.map(p=>({role:p.role, name:p.name, method:p.method, signedAt:p.signedAt}))};
}
function attachedLeaseMeta(file,sha,storeKey,at){
  const f=file||{};
  if(!(f.type==='application/pdf'||/\.pdf$/i.test(f.name||''))) throw esignError('not_pdf','Attach the signed lease as a PDF.');
  if(f.size>ESIGN_MAX_ATTACH) throw esignError('too_large','That PDF is over 20 MB.');
  return {completedAt:at, sha256:sha, source:'attached', storeKey, parties:[]};
}
function leaseSignedEvent(tenancyId,meta){
  return {type:'lease_signed', ref:'tenancy:'+tenancyId, sha256:meta.sha256, source:meta.source, parties:(meta.parties||[]).length};
}

// Node tests load this file directly; in the browser `module` is undefined and this line does nothing.
if (typeof module !== 'undefined' && module.exports) module.exports = { ESIGN_CONSENT, signingParties, termsHash, bytesSha256, newSigning, signParty, signingStatus, signingRecordLines, signedLeaseMeta, attachedLeaseMeta, leaseSignedEvent };
