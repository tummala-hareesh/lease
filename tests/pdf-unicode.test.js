// Issue #20: names in non-Latin scripts print in PDFs. jsPDF's fonts are Latin-1 only and it can't shape Indic
// scripts, so any run outside Latin-1 is drawn by the browser and placed as an image.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

function fakeDoc() {
  const calls = { text: [], image: [] };
  const doc = {
    _size: 12, _style: 'normal',
    text(t, x, y, o) { calls.text.push([t, x, y, o]); return doc; },
    addImage(data, fmt, x, y, w, h, alias) { calls.image.push({ data, fmt, x, y, w, h, alias }); return doc; },
    getFontSize() { return doc._size; }, getFont() { return { fontStyle: doc._style }; },
    getTextColor() { return '#1c2b39'; }, getLineHeightFactor() { return 1.15; },
  };
  return { doc, calls };
}
const render = (t, size) => ({ data: 'data:image/png;base64,AA', w: t.length * size * 0.5, h: size * 1.3, ascent: size });
render.measure = (t, size) => t.length * size * 0.5;

test('pdfClean keeps letters from any script, still maps punctuation', () => {
  const a = loadApp();
  assert.equal(a.pdfClean('ਹਰਪ੍ਰੀਤ ਸਿੰਘ — 李明'), 'ਹਰਪ੍ਰੀਤ ਸਿੰਘ - 李明');
  assert.equal(a.pdfClean('a\u0007b'), 'ab');
});

test('Latin-1 text goes straight to jsPDF (punctuation mapped)', () => {
  const a = loadApp(); const { doc, calls } = fakeDoc();
  a.pdfUnicode(doc, render).text('Form 2229E — December', 10, 20, { align: 'center' });
  assert.deepEqual(calls.text, [['Form 2229E - December', 10, 20, { align: 'center' }]]);
  assert.equal(calls.image.length, 0);
});

test('a non-Latin name is drawn as an image at the text baseline', () => {
  const a = loadApp(); const { doc, calls } = fakeDoc();
  a.pdfUnicode(doc, render).text('Tenant: 李明', 50, 100);
  assert.equal(calls.text.length, 0);
  assert.equal(calls.image.length, 1);
  const im = calls.image[0];
  assert.equal(im.x, 50); assert.equal(im.y, 100 - 12); assert.equal(im.fmt, 'PNG');
});

test('alignment and wrapping work for image text', () => {
  const a = loadApp(); const { doc, calls } = fakeDoc();
  a.pdfUnicode(doc, render).text('ਹਰਪ੍ਰੀਤ', 300, 50, { align: 'right' });
  assert.equal(calls.image[0].x, 300 - calls.image[0].w);
  calls.image.length = 0;
  doc.text('李明 李明 李明 李明', 0, 0, { maxWidth: 40 });          // 6pt per char → wraps
  assert.ok(calls.image.length > 1);
  assert.ok(calls.image[1].y > calls.image[0].y);
});

test('arrays of lines are handled line by line', () => {
  const a = loadApp(); const { doc, calls } = fakeDoc();
  a.pdfUnicode(doc, render).text(['Plain line', '李明'], 0, 10);
  assert.equal(calls.image.length, 2);
});

test('every PDF gets it: the jsPDF constructor is wrapped once', () => {
  const a = loadApp();
  function Fake() { this.text = () => 'orig'; this.addImage = () => {}; }
  const lib = { jsPDF: Fake };
  a.installPdfUnicode(lib); a.installPdfUnicode(lib);
  const d = new lib.jsPDF();
  assert.equal(d.text.length, 4);            // patched function (text, x, y, opts)
  assert.ok(lib.jsPDF.__unicode);
});

test('the same text is rendered once and reused (keeps PDFs small)', () => {
  const a = loadApp(); const { doc, calls } = fakeDoc();
  let n = 0; const r = (t, s) => { n++; return render(t, s); }; r.measure = render.measure;
  const d = a.pdfUnicode(doc, r);
  d.text('李明', 0, 10); d.text('李明', 0, 300);
  assert.equal(n, 1);
  assert.equal(calls.image.length, 2);
  assert.ok(calls.image[0].alias && calls.image[0].alias === calls.image[1].alias);
});

test('download file names never come out empty for non-Latin names', () => {
  const a = loadApp();
  assert.equal(a.fileSlug('John Smith Jr.', 'applicant'), 'john-smith-jr');
  assert.equal(a.fileSlug('李明', 'applicant'), 'applicant');
  assert.equal(a.fileSlug('', 'tenant'), 'tenant');
  const src = ['agreement', 'rentroll-link', 'notices', 'ui-risk', 'report']
    .map(f => require('fs').readFileSync(require('path').join(__dirname, '..', 'js', f + '.js'), 'utf8')).join('\n');
  assert.doesNotMatch(src, /replace\(\/\^-\|-\$\/g,''\)/);
});
