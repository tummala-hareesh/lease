/* ======================= STAGE 1 CLASSIFY (ADR-002) ======================= */
// Rules first over the text layer; the user can override and always wins. Browser twin of
// selfhost/lease_pipeline/stages/classify.py: same rules (js/pipeline/classify-rules.js), same normalisation, same
// integer confidence formula, so both give the same type, typeConfidence and cues (tests/parity-classify.test.js).
//   classify(doc, text, {override}) -> a new contract Document (input not mutated)
//   typeConfidence = (40 + 3*min(best,10) + floor(30*(best-second)/best)) / 100; below the threshold: unknown, 0, no cues.
// Pure; no DOM. js/extract.js classifyDoc stays as it is until the browser switches to this pipeline (B11).
const LeaseClassify = (() => {
  const RULES = (typeof LEASE_CLASSIFY_RULES !== 'undefined') ? LEASE_CLASSIFY_RULES : require('./classify-rules.js');
  const STAGE_VERSION = '1.0.0';
  const COMPILED = RULES.rules.map((r) => ({ rule: r, rx: new RegExp(r.pattern) }));
  const SPACES = /[ \t\f\v   -   　]+/g;
  const QUOTES = /[‘’ʼ]/g;

  function normalize(text) {
    return String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').toLowerCase().replace(QUOTES, "'").replace(SPACES, ' ');
  }

  function score(text) {
    const t = normalize(text);
    const lines = t.split('\n').map((l) => l.replace(/^ +| +$/g, '')).filter(Boolean);
    const scores = {}, cues = {};
    for (const { rule, rx } of COMPILED) {
      const hit = rule.on === 'line'
        ? lines.some((l) => rx.test(rule.compact ? l.replace(/ /g, '') : l))
        : rx.test(t);
      if (!hit) continue;
      for (const ty of rule.types) {
        scores[ty] = (scores[ty] || 0) + rule.weight;
        (cues[ty] || (cues[ty] = [])).push(rule.cue);
      }
    }
    return { scores, cues };
  }

  function decide(text) {
    const { scores, cues } = score(text);
    const order = RULES.typeOrder;
    const ranked = Object.keys(scores).sort((a, b) => (scores[b] - scores[a]) || (order.indexOf(a) - order.indexOf(b)));
    const best = ranked.length ? scores[ranked[0]] : 0;
    if (best < RULES.threshold) return { type: 'unknown', typeConfidence: 0, typeCues: [] };
    const second = ranked.length > 1 ? scores[ranked[1]] : 0;
    const hundredths = 40 + 3 * Math.min(best, 10) + Math.floor((30 * (best - second)) / best);
    return { type: ranked[0], typeConfidence: hundredths / 100, typeCues: cues[ranked[0]].slice() };
  }

  function classify(doc, text, opts) {
    const override = opts && opts.override;
    if (override != null) {
      if (!RULES.typeOrder.includes(override)) throw new Error('unknown document type for override: ' + override);
      return { ...doc, type: override, typeConfidence: 1, typeCues: ['user_override'], typeOverriddenByUser: true };
    }
    if (doc.typeOverriddenByUser) return { ...doc, typeCues: (doc.typeCues || []).slice() };
    return { ...doc, ...decide(text), typeOverriddenByUser: false };
  }

  return { STAGE_VERSION, RULES, normalize, score, decide, classify };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = LeaseClassify;
