// Run: node --test tests/*.test.js
// B5 stage 1 Classify, browser side (js/pipeline/classify.js; Python twin selfhost/lease_pipeline/stages/classify.py).
// Rules first over the text layer (bilingual EN/FR cues, MRZ line), typeConfidence 0-1, matched cues kept for the
// evidence file, user override always wins. js/extract.js classifyDoc is not changed (the app keeps using it until B11).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { validate, schema } = require('./json-schema.js');
const { FIX, fixtureDocs, pdfInfoOf } = require('./fixture-docs.js');

const C = require('../js/pipeline/classify.js');
const A = require('../js/pipeline/admit.js');
const RULES = require('../js/pipeline/classify-rules.js');
const { classifyDoc } = require('../js/extract.js');

const D = schema('Document');
const ALL = ['identity', 'credit', 'references', 'income', 'employment', 'public'];
const stub = (source = 'pdf_text') => ({ id: 'd1', type: 'unknown', typeConfidence: 0, source, sha256: '0'.repeat(64), pages: 1, pdfMeta: null });

test('rules: unique cue ids, valid regexes, contract types only', () => {
  const types = new Set(D.properties.type.enum);
  const cues = RULES.rules.map((r) => r.cue);
  assert.equal(new Set(cues).size, cues.length);
  for (const t of RULES.typeOrder) assert.ok(types.has(t), t);
  for (const r of RULES.rules) {
    assert.doesNotThrow(() => new RegExp(r.pattern), r.cue);
    assert.ok(r.types.every((t) => types.has(t)) && ['text', 'line'].includes(r.on) && r.weight > 0, r.cue);
  }
});

const CASES = [
  ['PASSPORT / PASSEPORT\nP<CANDOE<<JANE<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<\nAB123456<4CAN9001011F3001017<<<<<<<<<<<<<<02', 'passport'],
  ["ONTARIO DRIVER'S LICENCE / PERMIS DE CONDUIRE\nDOB 1990/01/01\nCLASS G EXP 2030/01/01", 'drivers_licence'],
  ['PERMIS DE CONDUIRE\nDate de naissance 1990-01-01', 'drivers_licence'],
  ['Permanent Resident Card / Carte de résident permanent\nDate of birth', 'pr_card'],
  ['Earnings Statement\nPay Period 2026-03-01 to 2026-03-14\nGross Pay 2,400.00\nNet Pay 1,859.13', 'payslip'],
  ['Bulletin de paie\nSalaire brut 2 400,00\nSalaire net 1 859,13\nPériode de paie', 'payslip'],
  ['Chequing Account Statement\nStatement period 2026-01-01 to 2026-01-31\nOpening balance 1.00\nClosing balance 2.00', 'bank_statement'],
  ["Relevé de compte\nSolde d'ouverture 1,00\nSolde de clôture 2,00\nPériode du relevé", 'bank_statement'],
  ['To whom it may concern:\nThis letter confirms that Jane Doe is employed full-time.\nSincerely,', 'employment_letter'],
  ['À qui de droit,\nNous confirmons que Jane Doe est à notre emploi à temps plein.\nVeuillez agréer', 'employment_letter'],
  ['Equifax Canada\nCredit Report\nCredit score 712\nTrade lines', 'credit_report'],
  ['Canada Revenue Agency\nNotice of Assessment\nLine 15000 Total income', 'notice_of_assessment'],
  ['Agence du revenu du Canada\nAvis de cotisation\nLigne 15000 Revenu total', 'notice_of_assessment'],
  ['T4 Statement of Remuneration Paid\nBox 14 Employment income', 't4'],
  ["T4 État de la rémunération payée\nCase 14 Revenus d'emploi", 't4'],
  ['Residential Tenancy Agreement (Standard Form of Lease)\nLandlord\nTenant\nRental unit', 'previous_lease'],
  ['Grocery list: eggs, milk', 'unknown'],
  ['', 'unknown'],
];

test('classifies bilingual cues (same table as the Python test)', () => {
  for (const [text, want] of CASES) {
    const d = C.classify(stub(), text);
    assert.equal(d.type, want, text + ' ' + JSON.stringify(d.typeCues));
    assert.deepEqual(validate(d, D), [], text);
    if (want === 'unknown') { assert.equal(d.typeConfidence, 0); assert.deepEqual(d.typeCues, []); }
    else { assert.ok(d.typeConfidence >= 0.5 && d.typeCues.length, text); }
  }
});

test('out-of-scope records that mention landlord/tenant stay unknown', () => {
  assert.equal(C.classify(stub(), 'Ontario Courts Public Portal\nCivil case search\nLandlord v. Tenant\nCourt file number 123').type, 'unknown');
});

test('cues are kept for the evidence file; confidence grows with more and clearer cues', () => {
  const d = C.classify(stub(), 'Earnings Statement\nNet Pay 1.00\nGross Pay 2.00\nPay Date 2026-01-01');
  for (const c of ['payslip:earnings_statement', 'payslip:net_pay', 'payslip:gross_pay', 'payslip:pay_date']) assert.ok(d.typeCues.includes(c), c);
  assert.equal(d.typeOverriddenByUser, false);
  const weak = C.classify(stub(), 'Net pay\nGross pay\nDeductions');
  const strong = C.classify(stub(), 'Earnings statement\nNet pay\nGross pay\nDeductions\nPay period\nPay date\nYTD');
  const mixed = C.classify(stub(), 'Net pay\nGross pay\nDeductions\nOpening balance');
  assert.ok(strong.typeConfidence > weak.typeConfidence && weak.typeConfidence > mixed.typeConfidence);
});

test('user override always wins, also on re-run; unknown override types are rejected', () => {
  const d = C.classify(stub(), 'Earnings statement\nNet pay\nGross pay', { override: 'bank_statement' });
  assert.deepEqual([d.type, d.typeConfidence, d.typeOverriddenByUser, d.typeCues], ['bank_statement', 1, true, ['user_override']]);
  assert.deepEqual(validate(d, D), []);
  const again = C.classify(d, 'PASSPORT P<CANDOE<<JANE');
  assert.equal(again.type, 'bank_statement');
  assert.throws(() => C.classify(stub(), '', { override: 'not_a_type' }), /type/);
});

test('does not mutate its input', () => {
  const s = stub();
  C.classify(s, 'Earnings statement\nNet pay\nGross pay');
  assert.equal(s.type, 'unknown');
});

test('photos without OCR text are admitted as image and left unknown (OCR text arrives in B6)', async () => {
  const img = fs.readFileSync(path.join(FIX, 'personas', 'p01', 'docs', 'passport-photo-tilt.jpg'));
  const { document } = await A.admit(img, { docId: 'ph', consented: ALL });
  const d = C.classify(document, '');
  assert.deepEqual([d.source, d.type, d.typeConfidence], ['image', 'unknown', 0]);
});

test('golden: every fixture PDF classifies as its true type; agrees with the legacy classifyDoc family', async () => {
  const family = { passport: 'id', drivers_licence: 'id', payslip: 'paystub', bank_statement: 'bank', employment_letter: 'letter',
    t4: 't4', notice_of_assessment: 'noa', credit_report: 'credit' }; // B14
  for (const f of fixtureDocs()) {
    const bytes = fs.readFileSync(f.file);
    const { document } = await A.admit(bytes, { docId: f.manifest.id, consented: ALL, pdfInfo: f.isPdf ? pdfInfoOf(f.textlayer) : undefined });
    const text = f.isPdf ? f.textlayer.pages.map((p) => p.text).join('\n') : '';
    const d = C.classify(document, text);
    assert.deepEqual(validate(d, D), [], f.key);
    assert.equal(A.recheckConsent(d, ALL), null);
    if (!f.isPdf) { assert.equal(d.type, 'unknown', f.key); continue; }
    assert.equal(d.type, f.expected.type, `${f.key}: ${JSON.stringify(d.typeCues)}`);
    assert.ok(d.typeConfidence >= 0.5, f.key);
    const lines = text.split('\n').map((x) => x.trim()).filter(Boolean);
    assert.equal(classifyDoc(text, path.basename(f.file), lines), family[d.type], `legacy family for ${f.key}`);
  }
});

test('stage version', () => {
  assert.equal(C.STAGE_VERSION, '1.0.0');
});
