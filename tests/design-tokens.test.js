// One look across the app, the guides and the landing page (DESIGN.md): the same fonts, palette and accent.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const app = read('index.html');
const css = { app, guides: read('guides/_style.css'), landing: read('landing/_style.css') };
const js = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => [f, read('js/' + f)]);
const guidePages = fs.readdirSync(path.join(ROOT, 'guides')).filter(f => f.endsWith('.html')).map(f => [f, read('guides/' + f)]);

// The palette from DESIGN.md, shared by all three.
const TOKENS = { ink: '#2b211c', paper: '#f6f1e8', raised: '#fffaf2', accent: '#b4472c', line: '#d9ccb8', muted: '#5e5048' };
const tokenOf = (src, name) => (src.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`)) || [])[1];

for (const [where, src] of Object.entries({ app: css.app, guides: css.guides }))
  test(`${where}: uses the shared palette`, () => {
    for (const [name, hex] of Object.entries(TOKENS)) assert.equal((tokenOf(src, name) || '').toLowerCase(), hex, `--${name}`);
  });

test('landing: uses the shared palette (its own names for paper and accent)', () => {
  const L = css.landing.toLowerCase();
  for (const hex of Object.values(TOKENS)) assert.ok(L.includes(hex), hex);
});

test('app and guides load Inter Tight and IBM Plex Mono, and nothing from the old system', () => {
  for (const [where, src] of [['index.html', app], ...guidePages]) {
    assert.match(src, /family=Inter\+Tight/, where);
    assert.match(src, /family=IBM\+Plex\+Mono/, where);
    assert.doesNotMatch(src, /Source\+Serif|Instrument\+Sans/, where);
  }
});

test('no old fonts or the old gold accent anywhere in the app, guides or scripts', () => {
  for (const [where, src] of [['index.html', app], ['guides/_style.css', css.guides], ...js]) {
    assert.doesNotMatch(src, /Source Serif|Instrument Sans/, where);
    assert.doesNotMatch(src, /--gold|#D9B77A|#B8953A/i, where);
    assert.doesNotMatch(src, /#1C2B39|#EFEBE3|#F8F5EF/i, where); // old ink, paper and raised
  }
});

test('app header: light, with the LEASE. wordmark like the landing page', () => {
  assert.match(app, /<span class="wordmark">LEASE<span class="wm-dot">\.<\/span><\/span>/);
  assert.match(app, /\.top\{[^}]*border-bottom:2px solid var\(--ink\)/);
});

test('app footer: no inline styles, and only claims the landing page makes', () => {
  const foot = app.match(/<footer[\s\S]*?<\/footer>/)[0];
  assert.doesNotMatch(foot, /style="/);
  assert.doesNotMatch(foot, /never leaves your browser|No server|PIPEDA-compliant|always/i);
  assert.match(foot, /not legal advice/i);
});
