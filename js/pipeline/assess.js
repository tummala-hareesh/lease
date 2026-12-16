/* LEASE pipeline stage 7 Assess (ADR-002, ADR-004): a review-attention band and what is missing. No outcome field
   (ADR-005 5a). Mirror of selfhost/lease_pipeline/stages/assess.py: same TABLES (strict JSON below, compared by
   selfhost/tests/test_stage_assess.py), same corpus (tests/parity/assess-cases.json). Pure.
   - Only fired signals count; passed and abstained are kept in the Assessment with 0 points.
   - Observe mode: a rule in `observe` counts 0 points (information only, like any 0-point signal).
   - Family cap 10; bands on the capped total: <3 low, 3-7 medium, >=8 high.
   - High also needs strong evidence: one counting high-precision signal, or counting medium-precision signals from
     two different families; otherwise 8+ stays medium. A rule with no precision entry never counts toward it.
   - Families: the middle part of `<D|X>-<FAMILY>-<nn>` through TABLES.families (D-PDF and X-META are one family,
     X-PAY joins D-PAY); an unknown middle part is its own family; an id outside the pattern is its own family.
   - Completeness: one item per document type the unit policy requires (js/policy.js requiredDocs), "Document: <label>"
     when none was admitted. Expired ID: an ID expiry before asOf with no current ID -> "Identity verification: ask
     for a current ID (the one supplied has expired)" plus a question; never points.
   Browser: LEASE_PIPELINE.assess. Node: module.exports. */
(function (root, factory) {
  const mod = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = mod;
  else (root.LEASE_PIPELINE = root.LEASE_PIPELINE || {}).assess = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const STAGE_VERSION = '1.0.0';
  const RULESET_VERSION = 'ON-2026.12';
  const TABLES = {
    "version": "1.0.0",
    "bands": {"medium": 3, "high": 8},
    "familyCap": 10,
    "families": {"MRZ": "MRZ", "DL": "DL", "ID": "ID", "PAY": "PAY", "BANK": "BANK", "PDF": "PDF", "META": "PDF",
                 "YTD": "YTD", "INC": "INC", "EMP": "EMP", "DATE": "DATE"},
    "precision": {
      "D-MRZ-01": "high", "D-MRZ-02": "high", "D-DL-01": "high", "D-DL-02": "high", "D-PAY-01": "high",
      "D-PAY-02": "medium", "D-BANK-01": "high", "D-BANK-02": "medium", "D-PDF-01": "medium", "D-PDF-02": "high",
      "X-ID-01": "medium", "X-ID-02": "high", "X-ID-04": "medium", "X-PAY-01": "medium", "X-PAY-02": "medium",
      "X-YTD-01": "high", "X-YTD-04": "high", "X-INC-01": "medium", "X-EMP-01": "medium", "X-META-01": "medium",
      "X-META-02": "high", "X-DATE-03": "high"
    },
    "policyDocs": {
      "id": {"label": "Photo ID", "types": ["passport", "drivers_licence", "pr_card"]},
      "credit": {"label": "Credit report", "types": ["credit_report"]},
      "paystub": {"label": "Paystub", "types": ["payslip"]},
      "letter": {"label": "Employment letter", "types": ["employment_letter"]},
      "bank": {"label": "Bank statement", "types": ["bank_statement"]},
      "lease": {"label": "Previous lease", "types": ["previous_lease", "reference_letter"]},
      "noa": {"label": "CRA Notice of Assessment", "types": ["notice_of_assessment"]},
      "t4": {"label": "T4 slip", "types": ["t4"]}
    },
    "idTypes": {"passport": "the passport", "drivers_licence": "the driver's licence",
                "pr_card": "the permanent resident card"},
    "expiryFields": ["expiryDate", "mrzExpiryDate"],
    "expiredId": {
      "missing": "Identity verification: ask for a current ID (the one supplied has expired)",
      "title": "Ask for a current ID: {doc} has expired",
      "evidence": "Expiry date read: {date}.",
      "question": "Please show a current, unexpired government photo ID."
    }
  };

  const RULE_ID = /^[A-Z]+-([A-Z0-9]+)-[0-9]+$/;
  const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

  function family(ruleId) {
    const m = RULE_ID.exec(ruleId);
    return m ? (TABLES.families[m[1]] || m[1]) : ruleId;
  }
  const precision = (ruleId) => TABLES.precision[ruleId] || null;
  const bandFor = (points) => (points >= TABLES.bands.high ? 'high' : points >= TABLES.bands.medium ? 'medium' : 'low');

  function observed(signals, observe) {
    const obs = new Set(observe || []);
    return (signals || []).map((s) => (obs.has(s.ruleId) && s.points ? { ...s, points: 0 } : s));
  }

  // `observed`: the rules that fired in observe mode (counted 0).
  function basis(signals, observe) {
    const obs = new Set(observe || []);
    const counting = signals.filter((s) => s.status === 'fired' && s.points > 0);
    const raw = {};
    for (const s of counting) raw[family(s.ruleId)] = (raw[family(s.ruleId)] || 0) + s.points;
    const families = {};
    for (const f of Object.keys(raw).sort()) families[f] = { points: raw[f], counted: Math.min(raw[f], TABLES.familyCap) };
    const high = counting.some((s) => precision(s.ruleId) === 'high');
    const mediumFamilies = new Set(counting.filter((s) => precision(s.ruleId) === 'medium').map((s) => family(s.ruleId)));
    return { points: Object.values(families).reduce((n, f) => n + f.counted, 0), families,
      strongEvidence: high || mediumFamilies.size >= 2,
      observed: [...new Set(signals.filter((s) => s.status === 'fired' && obs.has(s.ruleId)).map((s) => s.ruleId))] };
  }

  function expiry(fields, docId) {
    for (const name of TABLES.expiryFields) {
      for (const f of fields) {
        if (f.docId === docId && f.name === name && typeof f.value === 'string' && ISO_DATE.test(f.value)) return f.value;
      }
    }
    return null;
  }

  function completeness(docs, fields, policy, asOf) {
    const ds = docs || [], fs = fields || [];
    const ids = ds.filter((d) => d.type in TABLES.idTypes);
    const expired = [];
    let current = false;
    if (asOf) {
      for (const d of ids) {
        const exp = expiry(fs, d.id);
        if (exp != null && exp < asOf) expired.push([d, exp]);
        else if (exp != null) current = true;
      }
    }
    const needsCurrentId = expired.length > 0 && !current;
    const x = TABLES.expiredId;
    const toCollect = needsCurrentId ? expired.map(([d, exp]) => ({ docId: d.id,
      title: x.title.replace('{doc}', TABLES.idTypes[d.type]), evidence: x.evidence.replace('{date}', exp),
      question: x.question })) : [];
    const have = new Set(ds.map((d) => d.type));
    const missing = [];
    let complete = 0, total = 0;
    const required = (policy && policy.requiredDocs) || [];
    for (const key of required) {
      const spec = TABLES.policyDocs[key];
      if (!spec) throw new Error('unknown document type in the unit policy: ' + key);
      total++;
      if (key === 'id' && needsCurrentId) missing.push(x.missing);
      else if (spec.types.some((t) => have.has(t))) complete++;
      else missing.push('Document: ' + spec.label);
    }
    if (needsCurrentId && !required.includes('id')) missing.push(x.missing);
    return { complete, total, missing, toCollect };
  }

  // {assessment, completeness, basis}: the contract Assessment plus what the report explains.
  function evaluate(signals, opts) {
    const o = opts || {};
    const sigs = observed(signals, o.observe);
    const b = basis(sigs, o.observe);
    let band = bandFor(b.points);
    if (band === 'high' && !b.strongEvidence) band = 'medium';
    const comp = completeness(o.docs, o.fields, o.policy, o.asOf);
    comp.missing = [...(o.missing || []), ...comp.missing];
    return { assessment: { rulesetVersion: RULESET_VERSION, band, missing: comp.missing.slice(), signals: sigs },
      completeness: comp, basis: b };
  }

  const run = (signals, opts) => evaluate(signals, opts).assessment;

  return { STAGE_VERSION, RULESET_VERSION, TABLES, family, precision, bandFor, observed, basis, completeness, evaluate,
    run };
});
