// ADR-005: Ontario rules enforced in code (docs/compliance.md). Each test fails if a rule regresses.
//   5a No outcome: evidence status (n of m complete, k signals to review), never met / not met / review; the
//      landlord may record their own decision and reason, labelled as theirs; old override data is ignored.
//   5b Credit minimum is a fact ("Score 612 · your stated minimum 650"), never a pass/fail status.
//   5c Income only with credit check + references/rental history; no rent-to-income figure, no "covers rent" switch.
//   5e No fee or deposit charged to the applicant anywhere in screening (government search fees may be mentioned).
//   5h Retention periods in js/retention.js match the rule text in docs/compliance.md (90 days, 1 year).
//   5g SIN never stored: extractors and the save path drop SIN-shaped numbers.
//   ADR-004: an expired ID is a completeness item (ask for a current ID), 0 risk points.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp } = require('./load-app');
const { loadExtractors, loadModule } = require('./load-extractors');

const ROOT = path.join(__dirname, '..');
const X = loadExtractors();

function app() { const a = loadApp(); a.render = () => {}; a.toast = () => {}; return a; }
function withSample() { const a = app(); a.sampleScreening(); const s = a.__app.data.screenings[0]; a.__app.ui.id = s.id; return { a, s }; }
function el() { return { innerHTML: '' }; }
function editorHtml(a, s) { a.__app.ui = { view: 'edit', id: s.id, step: 1, dim: 'all' }; const e = el(); a.renderEditor(e); return e.innerHTML; }
function reportHtml(a, s) { a.__app.ui = { view: 'report', id: s.id }; const e = el(); a.renderReport(e); return e.innerHTML; }
// Records every string a jsPDF drawing passes to doc.text().
function fakePdf() {
  const texts = [];
  const doc = new Proxy({}, { get: (t, k) => {
    if (k === 'text') return (s) => { texts.push([].concat(s).join(' ')); };
    if (k === 'splitTextToSize') return (s) => [String(s)];
    if (k === 'getTextWidth') return () => 10;
    if (k === 'getNumberOfPages') return () => 2;
    return () => {};
  } });
  function J() { return doc; }
  return { J, texts };
}
const OUTCOME_WORDS = /Meets criteria|Does not meet|Flagged for owner review|Result against|Computed against|Outcome against|override/i;
const SIN_RX = /(?<!\d)\d{3}[ -]?\d{3}[ -]?\d{3}(?!\d)/;

/* ---------- 5a: no outcome ---------- */
test('5a evaluate() returns an evidence status, not a verdict', () => {
  const { a, s } = withSample();
  const e = a.evaluate(s);
  for (const k of ['computed', 'final', 'overridden', 'reasons', 'outcome']) assert.ok(!(k in e), 'no ' + k);
  assert.equal(typeof e.complete, 'number'); assert.equal(typeof e.total, 'number');
  assert.ok(Array.isArray(e.missing)); assert.ok(Array.isArray(e.flags)); assert.equal(typeof e.signalsToReview, 'number');
  assert.equal(e.complete, e.total); assert.equal(e.missing.length, 0); assert.equal(e.signalsToReview, 0);
});

test('5a complete + missing always add up to the total', () => {
  const a = app();
  const s = a.blankScreening();
  const e = a.evaluate(s);
  assert.ok(e.missing.includes('Criteria not locked yet'));
  assert.equal(e.complete + e.missing.length, e.total);
  assert.ok(e.total >= 5, 'criteria, identity, credit, income, references');
});

test('5a a concern is a signal to review, and an old override is ignored', () => {
  const { a, s } = withSample();
  s.checks.ltb.status = 'concern';
  s.override = { outcome: 'met', justification: 'Owner decided to accept anyway.' };
  const e = a.evaluate(s);
  assert.ok(e.flags.some(f => /LTB/.test(f)));
  assert.equal(e.signalsToReview, e.flags.length);
  assert.ok(!('final' in e));
  assert.deepEqual(s.override, { outcome: 'met', justification: 'Owner decided to accept anyway.' }, 'stored data is kept');
});

test('5a applicant list shows "n of m · k to review" chips, not outcome chips', () => {
  const { a, s } = withSample();
  let h = a.applicantsPageHtml();
  assert.match(h, /5 of 5/); assert.doesNotMatch(h, OUTCOME_WORDS);
  s.checks.ltb.status = 'concern';
  h = a.applicantsPageHtml();
  assert.match(h, /5 of 5 · 1 to review/);
});

test('5a Result step shows the evidence status and the landlord\'s own decision, with no override control', () => {
  const { a, s } = withSample();
  const h = a.evidenceStatusHtml(s);
  assert.match(h, /Evidence: 5 of 5 complete · 0 signals to review/);
  assert.match(h, /Landlord's decision and reason/);
  assert.match(h, /decision\.text/); assert.match(h, /decision\.date/);
  assert.doesNotMatch(h, OUTCOME_WORDS);
  assert.doesNotMatch(h, /override\./);
});

test('5a screening report (HTML and PDF) shows evidence status and the landlord decision labelled as theirs', () => {
  const { a, s } = withSample();
  s.decision = { text: 'Offered the unit: first complete application received.', date: '2026-12-10' };
  s.override = { outcome: 'not_met', justification: 'Old data from before ADR-005.' };
  const h = reportHtml(a, s);
  assert.match(h, /Evidence: 5 of 5 complete · 0 signals to review/);
  assert.match(h, /Landlord's decision and reason/); assert.match(h, /first complete application/);
  assert.doesNotMatch(h, OUTCOME_WORDS); assert.doesNotMatch(h, /Old data from before/);
  const m = a.reportModel(s);
  assert.ok(!('outcome' in m)); assert.equal(m.evidence.complete, 5);
  const { J, texts } = fakePdf();
  a.buildPdf(m, J);
  const all = texts.join('\n');
  assert.match(all, /5 of 5 complete/); assert.match(all, /first complete application/);
  assert.doesNotMatch(all, OUTCOME_WORDS);
});

test('5a realtor summary carries evidence status, not an outcome', () => {
  const { a, s } = withSample();
  a.__app.data.settings = { agent: { name: 'Pat Agent', brokerage: 'Maple Realty Inc., Brokerage' } };
  const inp = a.realtorInput(s);
  assert.ok(!('outcome' in inp)); assert.match(inp.evidence, /5 of 5 complete/);
  const m = a.realtorSummary(inp);
  assert.ok(!('outcome' in m));
  const { J, texts } = fakePdf();
  a.buildRealtorPdf(m, J);
  const all = texts.join('\n');
  assert.match(all, /Evidence: 5 of 5 complete/);
  assert.doesNotMatch(all, OUTCOME_WORDS);
});

test('5a Rent Roll export sends no outcome and no rent-to-income', () => {
  const { a, s } = withSample();
  s.override = { outcome: 'met', justification: 'Old data from before ADR-005.' };
  const p = a.buildRentRollPackage(s);
  assert.ok(!('outcome' in p));
  assert.ok(!('r2i' in p.report)); assert.ok(!('incomeSufficient' in p.report));
  assert.equal(p.evidence.complete, 5); assert.equal(p.evidence.total, 5);
  assert.doesNotMatch(JSON.stringify(p), /not_met|"final"|justification|Old data/);
});

test('5a Home lists applicants with missing evidence or signals to review', () => {
  const { a, s } = withSample();
  const today = a.todayISO();
  const opts = { toReview: x => a.needsReview(x) };
  assert.ok(!a.attentionItems(a.__app.data, today, opts).some(i => i.kind === 'applicants'));
  s.checks.ltb.status = 'concern';
  assert.ok(a.attentionItems(a.__app.data, today, opts).some(i => i.kind === 'applicants'));
});

/* ---------- 5b: credit minimum is a fact ---------- */
test('5b a score below the stated minimum is recorded, never a concern', () => {
  const { a, s } = withSample();
  s.credit.score = '612'; s.criteria.minCredit = 650;
  assert.equal(a.dimStatus(s, 'credit'), 'recorded');
  const e = a.evaluate(s);
  assert.equal(e.signalsToReview, 0); assert.ok(!e.flags.some(f => /credit/i.test(f)));
  assert.equal(a.creditFactLine(s), 'Score 612 · your stated minimum 650');
  const r = a.reportModel(s).dims.find(d => d.key === 'credit');
  assert.equal(r.status, 'recorded'); assert.match(r.note, /Score 612 · your stated minimum 650/);
  assert.doesNotMatch(a.sectionChecks(s, 'credit').map(c => c.txt).join(' '), /below|meets/i);
  assert.ok(!a.sectionChecks(s, 'credit').some(c => /Score 612/.test(c.txt) && c.st === 'bad'));
});

test('5b credit chips carry no pass/fail colour', () => {
  const { a, s } = withSample();
  s.credit.score = '612';
  assert.match(a.chip(a.dimStatus(s, 'credit')), /c-recorded/);
});

/* ---------- 5c: income gate, no rent-to-income ---------- */
test('5c income only when locked criteria include credit check and references/rental history', () => {
  const a = app();
  const s = a.blankScreening();
  assert.equal(a.incomeAllowed(s), false, 'criteria not locked');
  s.criteria = { minCredit: 650, refRequired: false, lockedAt: '2026-01-01T00:00:00Z' };
  assert.equal(a.incomeAllowed(s), false, 'locked without references');
  s.criteria.refRequired = true;
  assert.equal(a.incomeAllowed(s), true);
});

test('5c references cannot be switched off when locking criteria', () => {
  const a = app();
  a.newScreening();
  const s = a.__app.data.screenings[0];
  s.applicant.name = 'Jordan Lee'; s.criteria.minCredit = 650; s.criteria.refRequired = false;
  const h = editorHtml(a, s);
  assert.doesNotMatch(h, /References required<\/label><select/);
  assert.doesNotMatch(h, /option value="no"/);
  assert.match(h, /O\. Reg\. 290\/98/);
  a.__app.ui.id = s.id; a.lockCriteria();
  assert.equal(s.criteria.refRequired, true);
  assert.equal(a.incomeAllowed(s), true);
});

test('5c old screening locked without references: income is locked, not counted, and explained', () => {
  const { a, s } = withSample();
  s.criteria.refRequired = false;
  assert.equal(a.dimStatus(s, 'income'), 'unchecked', 'stored income is not shown as evidence');
  const e = a.evaluate(s);
  assert.equal(e.total, 3, 'criteria, identity, credit'); assert.ok(!e.missing.some(m => /income/i.test(m)));
  const h = a.incomeBodyHtml(s);
  assert.doesNotMatch(h, /income\.monthly/);
  assert.match(h, /references and rental history/i);
});

test('5c income is recorded evidence: no rent-to-income figure and no covers-rent switch', () => {
  const { a, s } = withSample();
  s.docs = [{ id: 'p1', type: 'paystub', fileName: 'stub.pdf', f: { employer: 'Acme Ltd', gross: 3000, freq: 'biweekly', monthly: 6500 }, notes: [], over: {}, guess: {} }];
  const h = a.incomeBodyHtml(s) + editorHtml(a, s) + reportHtml(a, s);
  assert.doesNotMatch(h, /rent-to-income|% of income|income\.sufficient|cover the rent|covers rent|rent ÷/i);
  assert.match(a.incomeBodyHtml(s), /income\.monthly/);
  s.income = { monthly: '', sufficient: 'yes' };
  assert.equal(a.dimStatus(s, 'income'), 'unchecked', 'the old yes/no no longer sets the status');
  s.income = { monthly: '6400', sufficient: 'no' };
  assert.equal(a.dimStatus(s, 'income'), 'recorded', 'the old yes/no no longer makes a concern');
  assert.equal(a.evaluate(s).signalsToReview, 0);
  assert.equal(typeof a.r2i, 'undefined'); assert.equal(typeof a.liveR2I, 'undefined');
});

/* ---------- 5e: no fees ---------- */
const FEE_ALLOW = [ // government search fees: information only, paid by whoever runs the official search
  /A small fee applies on the government search/,
  /a fee of about \$8 applies/,
  /Pay the fee and download the result/,
  /OSB records search \(min\. \$8\)/,
];
test('5e no UI string offers an application fee or deposit charged to the applicant', () => {
  const files = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js') && f !== 'ltb-data.js').map(f => 'js/' + f).concat('app.html');
  const bad = [];
  for (const f of files) {
    const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
    for (const m of text.matchAll(/[^\n]{0,80}(?:(?:application|screening|processing|holding|admin(?:istration)?|background[- ]check|credit[- ]check)\s+(?:fee|deposit)s?|charge (?:the )?applicants?|applicants? (?:pays?|is charged)|fee (?:to|from) the applicant)[^\n]{0,40}/gi))
      bad.push(f + ': ' + m[0].trim());
  }
  assert.deepEqual(bad, []);
});

test('5e the screening screens and report mention no fee except the whitelisted government search fee', () => {
  const { a, s } = withSample();
  let h = editorHtml(a, s) + reportHtml(a, s) + a.applicantsPageHtml();
  for (const ok of FEE_ALLOW) h = h.replace(new RegExp(ok.source, 'g'), '');
  const hits = (h.match(/[^<>]{0,60}\b(?:fees?|deposits?)\b[^<>]{0,40}/gi) || []).filter(x => !/payroll deposit|bank deposit|deposits to compare/i.test(x));
  assert.deepEqual(hits, []);
});

test('5e no stored screening field is a fee or deposit', () => {
  const { a, s } = withSample();
  const keys = [];
  (function walk(o, p) { for (const k of Object.keys(o || {})) { const q = p ? p + '.' + k : k; keys.push(q); if (o[k] && typeof o[k] === 'object') walk(o[k], q); } })(s, '');
  // The lease (agreement.*) may record a last-month rent deposit or key deposit (RTA ss. 105-106); not an applicant fee.
  assert.deepEqual(keys.filter(k => /fee|deposit/i.test(k) && !/^agreement\./.test(k)), []);
});

/* ---------- 5g: SIN never stored ---------- */
const T4_TEXT = [
  'Canada Revenue Agency',
  'T4 Statement of Remuneration Paid 2025',
  "Employer's name: Northwind Logistics Inc.",
  "Employee's name: Jordan Lee",
  'Box 12 Social insurance number 046 454 286',
  'Box 14 Employment income 68,250.00',
  'Box 22 Income tax deducted 11,420.55',
];
const NOA_TEXT = [
  'Canada Revenue Agency',
  'Notice of Assessment',
  'Tax year 2025',
  'Jordan Lee',
  'Social insurance number: 046-454-286',
  'SIN 046454286',
  'Line 15000 Total income 68,250.00',
  'Line 23600 Net income 64,900.00',
];
test('5g extractors drop SIN-shaped numbers (T4 and NOA)', () => {
  for (const [type, L] of [['t4', T4_TEXT], ['noa', NOA_TEXT]]) {
    const ex = X.extractDoc(type, L, type + '.pdf');
    assert.doesNotMatch(JSON.stringify(ex), SIN_RX, type);
  }
  const t4 = X.extractDoc('t4', T4_TEXT, 't4.pdf').f;
  assert.equal(t4.employment, 68250); assert.equal(t4.employee, 'Jordan Lee');
  assert.equal(X.extractDoc('noa', NOA_TEXT, 'noa.pdf').f.totalIncome, 68250);
});

test('5g redactSin keeps phone numbers, amounts and MRZ lines', () => {
  const L = X.redactSin(['Phone 905 555 0100', 'Total 123,456,789.00', 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', 'L898902C36UTO7408122F1204159ZE184226B<<<<<10', 'SIN 046 454 286', 'sin: 046454286']);
  assert.equal(L[0], 'Phone 905 555 0100'); assert.equal(L[1], 'Total 123,456,789.00');
  assert.match(L[3], /L898902C36/);
  assert.doesNotMatch(L[4], SIN_RX); assert.doesNotMatch(L[5], SIN_RX);
});

test('5g reading a T4 and saving the store keeps no SIN anywhere in storage', async () => {
  const a = app();
  a.TextDecoder = TextDecoder;
  a.newScreening();
  const s = a.__app.data.screenings[0];
  a.__app.ui.id = s.id;
  s.criteria = { minCredit: 650, refRequired: true, lockedAt: '2026-12-01T00:00:00Z' };
  // 5f consent first: income documents are read only once the income consent is recorded.
  a.recordConsent(a.__app.data, s, { purposes: ['income'], date: '2026-12-01', how: 'paper' }, '2026-12-01T00:00:00Z');
  for (const [name, L] of [['T4 046454286.txt', T4_TEXT], ['noa.txt', NOA_TEXT]]) {
    const bytes = new TextEncoder().encode(L.join('\n'));
    await a.readOne(s, { name, type: 'text/plain', size: bytes.length, arrayBuffer: async () => bytes.buffer });
  }
  assert.equal(s.docs.length, 2);
  assert.equal(s.docs[0].type, 't4');
  a.save();
  for (const k of ['lease:v2', 'tenantScreening:v1']) {
    const raw = a.localStorage.getItem(k);
    assert.ok(raw && raw.includes('Northwind'), k + ' was written');
    assert.doesNotMatch(raw, SIN_RX, k);
  }
});

/* ---------- ADR-004: expired ID is a completeness item ---------- */
test('ADR-004 expired ID: 0 risk points, a completeness item "ask for a current ID"', () => {
  const K = loadModule('risk');
  const h = { nameMatch: X.nameMatch, orgSame: () => null, today: '2026-12-01', sourceVerified: false };
  const r = K.assessRisk({ applicant: { name: 'Jordan Lee' }, docs: [{ id: 'i', type: 'id', fileName: 'id.jpg', f: { name: 'Jordan Lee', expiry: '2026-01-01' }, notes: [] }] }, h);
  assert.ok(!r.signals.some(x => x.id === 'id_expired'));
  assert.equal(r.score, 0); assert.equal(r.band, 'low');
  const c = r.completeness.find(x => x.id === 'id_expired');
  assert.ok(c); assert.equal(c.points, 0); assert.match(c.title, /current ID/i);
});

test('ADR-004 expired ID shows as missing evidence in the screening, not a concern', () => {
  const { a, s } = withSample();
  s.docs = [{ id: 'i', type: 'id', fileName: 'id.jpg', f: { name: 'Sample Applicant', expiry: '2020-01-01' }, notes: [], over: {}, guess: {} }];
  s.checks.identity = { status: 'unchecked' };
  const e = a.evaluate(s);
  assert.ok(e.missing.some(m => /current ID/i.test(m)));
  assert.equal(e.signalsToReview, 0);
});

/* ---------- wording ---------- */
test('screening screens use no approve / reject / decline / pass-fail / fraud score / rent-to-income wording', () => {
  const { a, s } = withSample();
  s.checks.ltb.status = 'concern';
  a.__app.data.settings = { agent: { name: 'Pat Agent', brokerage: 'Maple Realty Inc., Brokerage' } };
  const all = editorHtml(a, s) + reportHtml(a, s) + a.applicantsPageHtml() + a.homePageHtml() + a.rrPanelHtml(s) + JSON.stringify(a.realtorSummary(a.realtorInput(s)));
  assert.doesNotMatch(all, /\bapprov|\breject|\bdeclin|pass\/fail|pass or fail|fraud score|rent-to-income/i);
});

/* ---------- old saved data still works ---------- */
test('old saved screenings (override, income yes/no, references off) load, render and keep their stored fields', () => {
  const a = app();
  const old = {
    schema: 2, rev: 3, updatedAt: '2026-06-01T00:00:00Z', settings: {}, owner: { name: 'Owner', address: '1 Main St' }, ownerProfiles: [],
    properties: [], units: [], tenancies: [], ledger: [], notices: [],
    screenings: [
      { id: 'old1', createdAt: '2026-06-01T00:00:00Z', updatedAt: '2026-06-01T00:00:00Z', applicant: { name: 'Old Applicant', email: '', phone: '', address: '' },
        rental: { property: '9 Old Rd', rent: '1900', moveIn: '' }, criteria: { minCredit: 700, refRequired: false, lockedAt: '2026-06-01T00:00:00Z' },
        consents: { credit: { given: true, at: '2026-06-01T00:00:00Z' } }, checks: { identity: { status: 'clear' } }, credit: { score: '640' },
        income: { monthly: '5000', sufficient: 'no' }, override: { outcome: 'not_met', justification: 'Income does not cover rent.' }, applicantResponse: '',
        docCheck: null, sourceVerified: { method: '', date: '', steps: [] }, attestation: { given: false, at: null }, docs: [], docConfirm: {}, manual: {}, agreement: {} },
    ],
  };
  a.localStorage.setItem('lease:v2', JSON.stringify(old));
  a.load();
  const s = a.__app.data.screenings[0];
  assert.equal(s.id, 'old1');
  const html = editorHtml(a, s) + reportHtml(a, s) + a.applicantsPageHtml() + a.homePageHtml();
  assert.doesNotMatch(html, OUTCOME_WORDS);
  assert.doesNotMatch(html, /Income does not cover rent/);
  assert.equal(a.dimStatus(s, 'credit'), 'recorded');
  assert.doesNotThrow(() => a.buildRentRollPackage(s));
  a.__app.ui.id = s.id; a.setv('applicantResponse', 'x');
  const saved = JSON.parse(a.localStorage.getItem('lease:v2')).screenings[0];
  assert.deepEqual(saved.override, old.screenings[0].override);
  assert.equal(saved.income.sufficient, 'no'); assert.equal(saved.criteria.minCredit, 700);
});

/* ---------- regression guard (style of tests/split.test.js) ---------- */
test('no banned outcome or rent-to-income identifiers or labels come back in js/ or app.html', () => {
  const BANNED = [/r2i/i, /not_met/, /rent-to-income/i, /Outcome against/, /OUTCOME_LABEL/, /income\.sufficient/, /override\.outcome/, /% of income/, /Does income cover/];
  const ALLOW = []; // [file, regex] pairs, if one is ever needed
  const files = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f).concat('app.html');
  const hits = [];
  for (const f of files) {
    const lines = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n');
    lines.forEach((l, i) => BANNED.forEach(rx => { if (rx.test(l) && !ALLOW.some(([af, ar]) => af === f && ar.test(l))) hits.push(`${f}:${i + 1} ${rx}`); }));
  }
  assert.deepEqual(hits, []);
});

/* ---------- 5h: retention periods match ADR-005 ---------- */
test('5h retention rule numbers (90 days / 365 days) match ADR-005 as written in docs/compliance.md', () => {
  const adr = fs.readFileSync(path.join(ROOT, 'docs/compliance.md'), 'utf8');
  const h = adr.split('\n').join(' ').match(/\*\*5h[\s\S]*?(?=- \*\*5i)/);
  assert.ok(h, 'ADR-005 5h text found');
  const days = Number((h[0].match(/\*\*(\d+) days\*\*/) || [])[1]);
  const years = Number((h[0].match(/\*\*(\d+) years?\*\*/) || [])[1]);
  assert.equal(days, 90); assert.equal(years, 1);
  const { RETENTION } = loadModule('retention');
  assert.equal(RETENTION.reduceAfterDays, days);
  assert.equal(RETENTION.deleteAfterDays, years * 365);
});
