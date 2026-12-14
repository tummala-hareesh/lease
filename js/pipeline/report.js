/* LEASE pipeline stage 8 Report (ADR-002, ADR-006 6a/6b): the evidence file (JSON) and the run's audit entries.
   Mirror of selfhost/lease_pipeline/stages/report.py (golden snapshot tests/parity/report-case.json, JS = Python).
   - run(evaluation, {documents, fields, comparisons, refused, policy, header, generatedAt, versions}) -> evidence file
     with unsealed audit events (sync, pure). seal(evidence, {at, auditLog, crypto}) -> Promise of a copy whose events
     are sealed onto auditLog with js/audit.js (appendAudit + sealAudit: the chain the app already keeps), head hash
     and event count in the footer.
   - Sections of the browser evidence file (js/evidence.js, B9a) kept as they are: header, disclaimer, completeness,
     signals (fired, each with a question), rules (one line), decision (the landlord's, left empty), footer. Added:
     documents, refused, fields (provenance), comparisons, assessment, bandBasis, versions, audit.
   - Audit events carry types, sha256, field names, stage and rule versions and rule ids only: no personal data.
   Browser: LEASE_PIPELINE.report (after js/audit.js). Node: module.exports. */
(function (root, factory) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const audit = isNode ? require('../audit.js') : root;
  const mod = factory(audit);
  if (isNode) module.exports = mod;
  else (root.LEASE_PIPELINE = root.LEASE_PIPELINE || {}).report = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (AUDIT) {
  'use strict';
  const STAGE_VERSION = '1.0.0';
  const CONTRACT_VERSION = '1.1.0';
  const RULESET_VERSION = 'ON-2026.12';
  const DISCLAIMER = 'Automated signals for review. Not a determination of authenticity.';
  const FORMAT = 'lease-evidence-file';
  const VERSION = 2;
  const BAND_NOTE = 'Review attention, not a decision about the applicant. Points of fired signals: under 3 low, 3 to 7 ' +
    'medium, 8 or more high; at most 10 points count per family of checks; high also needs one high-precision ' +
    'signal, or medium-precision signals from two families. Rules in observe mode count 0 points.';
  const DECISION = { label: "Landlord's decision and reason",
    note: 'Recorded by the landlord, in their own words. Not produced by LEASE.' };
  const FOOTER_NOTE = 'Audit log head (SHA-256). The log is tamper-evident, not tamper-proof.';
  const AUDIT_NOTE = 'Hash-chained audit log: tamper-evident, not tamper-proof. Each hash is SHA-256 of the previous ' +
    'hash followed by the event (keys sorted, without its hash). No personal data.';

  const GENESIS = '0'.repeat(64); // = AUDIT_GENESIS in js/audit.js (a const there, so not on window)
  const copy = (x) => JSON.parse(JSON.stringify(x));

  // Every rule once: fired on any document > passed on one > abstained; catalogue rules with no signal did not apply.
  function ruleStatuses(signals, catalogue) {
    const order = [...new Set([...(catalogue || []), ...signals.map((s) => s.ruleId)])];
    const seen = {};
    for (const s of signals) (seen[s.ruleId] || (seen[s.ruleId] = new Set())).add(s.status);
    const out = { fired: [], passed: [], abstained: [], notApplicable: [] };
    for (const id of order) {
      const st = seen[id] || new Set();
      out[st.has('fired') ? 'fired' : st.has('passed') ? 'passed' : st.has('abstained') ? 'abstained' : 'notApplicable'].push(id);
    }
    return out;
  }

  function rulesLine(r) {
    const n = r.fired.length + r.passed.length + r.abstained.length + r.notApplicable.length;
    let line = `${n} rules ran, the same for every applicant: ${r.fired.length} fired, ${r.passed.length} passed, ` +
      `${r.abstained.length} abstained`;
    if (r.notApplicable.length) line += `, ${r.notApplicable.length} did not apply (no document of that kind)`;
    return line + '.';
  }

  function run(evaluation, opts) {
    const o = opts || {};
    const docs = copy(o.documents || []);
    const fields = copy(o.fields || []);
    const comps = copy(o.comparisons || []);
    const refused = copy(o.refused || []);
    const assessment = copy(evaluation.assessment);
    const comp = evaluation.completeness, basis = evaluation.basis;
    const h = o.header || {};
    const v = o.versions || {};
    const ruleVersions = { ...(v.rules || {}) };
    for (const s of assessment.signals) if (!(s.ruleId in ruleVersions)) ruleVersions[s.ruleId] = s.ruleVersion;
    const statuses = ruleStatuses(assessment.signals, Object.keys(ruleVersions));
    const ref = h.ref || 'application';
    const docType = Object.fromEntries(docs.map((d) => [d.id, d.type]));
    const stages = { ...(v.stages || {}) };
    const events = [
      ...docs.map((d) => ({ type: 'document_admitted', ref, docType: d.type, sha256: d.sha256 })),
      ...refused.map((r) => ({ type: 'document_refused', ref, code: r.code, ...(r.purpose ? { purpose: r.purpose } : {}) })),
      ...fields.filter((f) => f.editedByUser).map((f) => ({ type: 'field_corrected', ref, docType: docType[f.docId] ?? null, field: f.name })),
      ...Object.entries(stages).map(([stage, version]) => ({ type: 'stage_run', ref, stage, version })),
      { type: 'signals_run', ref, ruleset: assessment.rulesetVersion, fired: statuses.fired, passed: statuses.passed,
        abstained: statuses.abstained },
    ];
    const total = comp.total;
    return {
      format: FORMAT,
      version: VERSION,
      header: { title: 'Evidence file', ref: h.ref || '', applicant: h.applicant || '', unit: h.unit || '',
        policyVersion: o.policy && o.policy.version != null ? o.policy.version : null, ruleset: RULESET_VERSION,
        generatedAt: o.generatedAt || '' },
      disclaimer: DISCLAIMER,
      completeness: { complete: comp.complete, total,
        text: total ? `Evidence: ${comp.complete} of ${total} complete` : 'Evidence: no documents required by a unit policy',
        missing: assessment.missing.slice(), toCollect: copy(comp.toCollect) },
      documents: docs,
      refused,
      fields,
      comparisons: comps,
      signals: assessment.signals.filter((s) => s.status === 'fired'),
      rules: { ruleset: assessment.rulesetVersion, ...statuses, line: rulesLine(statuses) },
      assessment,
      bandBasis: { points: basis.points, families: copy(basis.families), strongEvidence: basis.strongEvidence,
        observed: basis.observed.slice(), note: BAND_NOTE },
      versions: { contract: CONTRACT_VERSION, ruleset: RULESET_VERSION, stages, rules: ruleVersions },
      decision: { ...DECISION, text: '', date: '' },
      audit: { note: AUDIT_NOTE, prev: null, events },
      footer: { auditHead: null, auditEvents: 0, note: FOOTER_NOTE },
    };
  }

  async function seal(evidence, opts) {
    const o = opts || {};
    const prior = copy(o.auditLog || []);
    const d = { auditLog: prior.slice() };
    for (const ev of evidence.audit.events) AUDIT.appendAudit(d, ev, o.at);
    const cr = o.crypto || (globalThis.crypto && globalThis.crypto.subtle ? globalThis.crypto
      : (typeof require === 'function' ? require('node:crypto').webcrypto : null));
    const r = await AUDIT.sealAudit(d, cr);
    if (!r.ok || r.unavailable) throw new Error('audit log could not be sealed' + (r.unavailable ? ' (no WebCrypto)' : ''));
    const events = d.auditLog.slice(prior.length);
    return { ...evidence, audit: { ...evidence.audit, prev: AUDIT.auditHead(prior) || GENESIS, events },
      footer: { ...evidence.footer, auditHead: AUDIT.auditHead(d.auditLog), auditEvents: d.auditLog.length } };
  }

  return { STAGE_VERSION, CONTRACT_VERSION, RULESET_VERSION, DISCLAIMER, FORMAT, VERSION, run, seal, ruleStatuses };
});
