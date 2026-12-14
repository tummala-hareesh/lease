/* LEASE pipeline end-to-end runner (ADR-002): stages 0-8 over the files of one application -> the evidence file.
   Mirror of selfhost/lease_pipeline/pipeline.py: same JSON for the same inputs (selfhost/tests/test_pipeline_parity.py
   on every fixture folder; goldens in tests/parity/evidence/).

     run(files, {consent, policy, now, header, auditLog, observe, textlayerOf, crossDocSignals}) -> Promise<evidence>

   files     [{id, bytes (Uint8Array | ArrayBuffer), name?, type?, textlayer?}] in the order the landlord added them.
             type: the type the landlord gave the file (declared type for consent; wins over the classifier).
             textlayer: the text-layer JSON for a PDF (js/pipeline/pdfjs-textlayer.js in the browser, the fixtures'
             textlayer/*.json in Node); or give opts.textlayerOf(bytes, id) -> Promise<textlayer>.
   consent   the purposes the applicant consented to (ADR-005 5f); none -> every file is refused unread.
   policy    the unit policy (js/policy.js) for completeness; now: injected clock (ISO 8601; default new Date()), also
             the as-of date for ID expiry; header {ref, applicant, unit}; auditLog: the log to chain onto; observe:
             rule ids counted 0 (default: each stage's observe set; [] turns observe mode off).
   crossDocSignals: stage 6 module ({STAGE_VERSION, RULES, OBSERVE, run(docs, fields, comparisons, observe)});
             default js/pipeline/cross-doc-signals.js (B8b; LEASE_PIPELINE.crossDocSignals in the browser, loaded
             after resolve.js and per-doc-signals.js), else a stage that returns no signals.
   Browser: LEASE_PIPELINE.run (after admit, classify, extract, normalize, resolve, per-doc-signals,
   cross-doc-signals, assess, report).
   Node: module.exports. */
(function (root, factory) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const P = isNode ? null : (root.LEASE_PIPELINE || {});
  const optional = (rel) => {
    try { return require(rel); } catch (e) { if (e && e.code === 'MODULE_NOT_FOUND' && e.message.includes(rel.slice(2))) return null; throw e; }
  };
  const M = isNode ? {
    admit: require('./admit.js'), classify: require('./classify.js'), extract: require('./extract.js'),
    normalize: require('./normalize.js'), resolve: require('./resolve.js'), perDoc: require('./per-doc-signals.js'),
    crossDoc: optional('./cross-doc-signals.js'), assess: require('./assess.js'), report: require('./report.js'),
  } : {
    admit: typeof LeaseAdmit !== 'undefined' ? LeaseAdmit : null,
    classify: typeof LeaseClassify !== 'undefined' ? LeaseClassify : null,
    extract: P.extract, normalize: P.normalize, resolve: P.resolve, perDoc: P.perDocSignals,
    crossDoc: P.crossDocSignals || null, assess: P.assess, report: P.report,
  };
  const mod = factory(M);
  if (isNode) module.exports = mod;
  else (root.LEASE_PIPELINE = root.LEASE_PIPELINE || {}).run = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (M) {
  'use strict';
  // Fallback when stage 6 is not loaded (e.g. a page without cross-doc-signals.js): no signals.
  const CROSS_DOC_STUB = { STAGE_VERSION: '0.0.1', RULES: [], OBSERVE: new Set(), run: () => [] };

  const stageVersions = (crossDoc) => {
    const x = crossDoc || M.crossDoc || CROSS_DOC_STUB;
    return { admit: M.admit.STAGE_VERSION, classify: M.classify.STAGE_VERSION, extract: M.extract.STAGE_VERSION,
      normalize: M.normalize.STAGE_VERSION, resolve: M.resolve.STAGE_VERSION, per_doc_signals: M.perDoc.STAGE_VERSION,
      cross_doc_signals: x.STAGE_VERSION, assess: M.assess.STAGE_VERSION, report: M.report.STAGE_VERSION };
  };
  const ruleCatalogue = (crossDoc) => Object.fromEntries([...M.perDoc.RULES, ...((crossDoc && crossDoc.RULES) || [])]
    .map((r) => [r.ruleId, r.ruleVersion]));
  const defaultObserve = (crossDoc) => new Set([...M.perDoc.OBSERVE, ...((crossDoc && crossDoc.OBSERVE) || [])]);
  const pdfInfoOf = (tl) => ({ numPages: tl.numPages, info: tl.info, pageTexts: tl.pages.map((p) => p.text) });
  const textOf = (tl) => (tl ? tl.pages.map((p) => p.text).join('\n') : '');
  const toBytes = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));

  function nowIso() { return new Date().toISOString(); }

  async function run(files, opts) {
    const o = opts || {};
    const consented = Array.from(o.consent || []);
    const now = o.now || nowIso();
    const crossDoc = o.crossDocSignals || M.crossDoc || CROSS_DOC_STUB;
    const docs = [], layers = {}, refused = [], seen = new Set();
    let i = 0;
    for (const f of files || []) {
      i++;
      const docId = f.id || 'doc' + i;
      if (seen.has(docId)) throw new Error('duplicate document id: ' + docId);
      seen.add(docId);
      const userType = f.type == null ? null : f.type;
      if (userType != null && !M.classify.RULES.typeOrder.includes(userType)) throw new Error('unknown document type: ' + userType);
      const bytes = toBytes(f.bytes);
      let layer = f.textlayer || null;
      if (!layer && M.admit.sniff(bytes) === 'pdf' && !o.textlayerOf) {
        throw new TypeError(`run: the PDF "${docId}" needs its text layer (file.textlayer or opts.textlayerOf)`);
      }
      const getLayer = async (u8) => { if (!layer) layer = await o.textlayerOf(u8, docId); return layer; };
      const a = await M.admit.admit(bytes, { docId, name: f.name || '', consented, declaredType: userType,  // stage 0
        pdfInfo: async (u8) => pdfInfoOf(await getLayer(u8)) });
      if (a.refusal) { refused.push({ id: docId, ...a.refusal }); continue; }
      if (a.document.source === 'image') layer = null;
      const doc = M.classify.classify(a.document, textOf(layer), { override: userType });  // stage 1
      const r = M.admit.recheckConsent(doc, consented);
      if (r) { refused.push({ id: docId, ...r }); continue; }
      docs.push(doc);
      layers[docId] = layer;
    }
    const fields = M.normalize.run(docs.flatMap((d) => M.extract.run(d, layers[d.id])), docs);  // stages 2-3
    const comparisons = M.resolve.run(docs, fields);  // stage 4
    const obs = o.observe == null ? defaultObserve(crossDoc) : new Set(o.observe);
    const signals = M.perDoc.run(docs, fields, undefined, obs).concat(crossDoc.run(docs, fields, comparisons, obs));  // 5, 6
    const evaluation = M.assess.evaluate(signals, { docs, fields, policy: o.policy || null, asOf: now.slice(0, 10),  // 7
      observe: [...obs] });
    const evidence = M.report.run(evaluation, { documents: docs, fields, comparisons, refused, policy: o.policy || null,  // 8
      header: o.header || null, generatedAt: now, versions: { stages: stageVersions(crossDoc), rules: ruleCatalogue(crossDoc) } });
    return M.report.seal(evidence, { at: now, auditLog: o.auditLog || [] });
  }

  return { run, stageVersions, ruleCatalogue, CROSS_DOC_STUB };
});
