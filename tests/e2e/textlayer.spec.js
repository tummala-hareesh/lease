// B11: the browser reads a PDF through pdf.js (getTextContent) and js/pipeline/pdfjs-textlayer.js; the goldens and
// the node tests read the committed fixture text layer (selfhost/lease_pipeline/textlayer.py, standard-14 metrics).
// For every fixture PDF the two must give the same document type and the same fields, or the browser would see
// signals the goldens do not (as the bank name and ID dates did before the adapter shared run widths out by font
// widths). Runs pdf.js 3.11.174 in Node (the version index.html loads); needs no browser.
'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const FIX = path.join(ROOT, 'fixtures');
const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
const { fromPdfjs } = require(path.join(ROOT, 'js', 'pipeline', 'pdfjs-textlayer.js'));
const RUN = require(path.join(ROOT, 'js', 'pipeline', 'run.js'));
const CONSENT = ['identity', 'credit', 'references', 'income', 'employment', 'public'];

const folders = ['personas', 'variants'].flatMap((g) => fs.readdirSync(path.join(FIX, g)).sort().map((f) => g + '/' + f));
const read = async (f, textlayer) => {
  const r = await RUN.readDocument({ ...f, textlayer }, { consent: CONSENT });
  return { type: r.document && r.document.type, fields: (r.fields || []).map((x) => x.name + ' = ' + JSON.stringify(x.value)).sort() };
};

for (const folder of folders) {
  test('pdf.js text layer reads like the fixture text layer: ' + folder, async () => {
    const dir = path.join(FIX, folder);
    const pdfs = fs.readdirSync(path.join(dir, 'docs')).filter((x) => x.endsWith('.pdf') && fs.existsSync(path.join(dir, 'textlayer', x.replace(/\.pdf$/, '.json'))));
    for (const name of pdfs.sort()) {
      const bytes = new Uint8Array(fs.readFileSync(path.join(dir, 'docs', name)));
      const fixture = JSON.parse(fs.readFileSync(path.join(dir, 'textlayer', name.replace(/\.pdf$/, '.json')), 'utf8'));
      const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
      const live = { ...fixture, pages: (await fromPdfjs(doc)).pages };
      const f = { id: name.replace(/\.pdf$/, ''), name, bytes };
      expect(await read(f, live), name).toEqual(await read(f, fixture));
      await doc.destroy();
    }
  });
}
