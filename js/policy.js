/* ======================= SCREENING POLICY PER UNIT (ADR-005 5d) ======================= */
// Same rules for every applicant. Pure; tested in tests/policy.test.js.
//
//   unit.policies[] = {version, lockedAt, criteria:{minCredit, refRequired:true}, requiredDocs:[…]}   (append-only)
//   lockUnitPolicy()  ─▶ version n+1 (v1 when none) + data.auditLog {at, type:'policy_created'|'policy_versioned', ref}
//   applyUnitPolicy() ─▶ a screening for the unit snapshots the current version once (s.policyVersion, s.criteria,
//                        s.requiredDocs); later versions apply to new applicants only.
// Screenings not linked to a unit keep their own per-screening criteria. Screenings locked before their unit had a
// policy keep the criteria they were locked with (no rewrite). The audit log holds no personal data.
const POLICY_DOC_TYPES=['id','credit','paystub','letter','bank','lease','noa','t4'];
const DEFAULT_REQUIRED_DOCS=['id','credit','paystub','bank','lease'];

function policyError(code,msg){ const e=new Error(msg); e.code=code; return e; }
function auditAppend(d,at,type,ref,extra){
  if(!Array.isArray(d.auditLog)) d.auditLog=[];
  const ev=Object.assign({at,type,ref},extra||{}); d.auditLog.push(ev); return ev;
}
function currentPolicy(u){ const ps=(u&&Array.isArray(u.policies))?u.policies:[]; return ps.length?ps[ps.length-1]:null; }
function policyDocs(list){
  const src=Array.isArray(list)?list:DEFAULT_REQUIRED_DOCS;
  return POLICY_DOC_TYPES.filter(t=>src.includes(t));
}
function lockUnitPolicy(d,unitId,f,at){
  const u=(d.units||[]).find(x=>x.id===unitId); if(!u) throw policyError('not_found','Unit not found.');
  const mc=parseInt(f&&f.minCredit,10);
  if(!(mc>=300&&mc<=900)) throw policyError('min_credit','Enter a minimum credit score between 300 and 900.');
  const docs=policyDocs(f&&f.requiredDocs);
  const prev=currentPolicy(u);
  if(prev&&prev.criteria.minCredit===mc&&JSON.stringify(prev.requiredDocs)===JSON.stringify(docs)) throw policyError('unchanged','Nothing changed: the policy is the same as version '+prev.version+'.');
  const p={version:prev?prev.version+1:1, lockedAt:at, criteria:{minCredit:mc, refRequired:true}, requiredDocs:docs};
  if(!Array.isArray(u.policies)) u.policies=[];
  u.policies.push(p);
  auditAppend(d,at,prev?'policy_versioned':'policy_created','unit:'+u.id+'@v'+p.version);
  return p;
}
// Snapshot the unit's current policy onto a screening that has no criteria locked yet. Returns the policy, or null
// when there is nothing to apply (not linked, no policy, already snapshotted, or locked with its own criteria).
function applyUnitPolicy(d,s){
  if(!s||!s.unitId||s.policyVersion!=null||(s.criteria&&s.criteria.lockedAt)) return null;
  const p=currentPolicy((d.units||[]).find(x=>x.id===s.unitId)); if(!p) return null;
  s.criteria={minCredit:p.criteria.minCredit, refRequired:true, lockedAt:p.lockedAt};
  s.requiredDocs=p.requiredDocs.slice(); s.policyVersion=p.version;
  return p;
}
//   unlinked               not linked to a unit: per-screening criteria
//   unit_policy            snapshotted unit policy (policy = that version)
//   own_criteria           linked, locked with its own criteria (before the unit had a policy)
//   unit_policy_available  linked, not locked, the unit has a policy to apply
//   unit_no_policy         linked, not locked, the unit has no policy yet (the first lock creates v1)
function policyState(d,s){
  const u=s&&s.unitId&&(d.units||[]).find(x=>x.id===s.unitId);
  if(!u) return {kind:'unlinked'};
  const cur=currentPolicy(u);
  if(s.policyVersion!=null) return {kind:'unit_policy', unit:u, policy:(u.policies||[]).find(p=>p.version===s.policyVersion)||null, latest:cur};
  if(s.criteria&&s.criteria.lockedAt) return {kind:'own_criteria', unit:u, latest:cur};
  return cur?{kind:'unit_policy_available', unit:u, latest:cur}:{kind:'unit_no_policy', unit:u, latest:null};
}

if (typeof module !== 'undefined' && module.exports) module.exports = { POLICY_DOC_TYPES, DEFAULT_REQUIRED_DOCS, lockUnitPolicy, applyUnitPolicy, currentPolicy, policyState, auditAppend };
