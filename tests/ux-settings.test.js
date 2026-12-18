// Issue #13: backup first. Settings opens with a "Your data" section; realtor fields are collapsed; no Guides panel.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

const html = (prep) => { const a = loadApp(); a.__app.ui.view = 'settings'; if (prep) prep(a); return a.settingsPageHtml(); };

test('redesign: the landlord details come first, then Backup with its controls visible', () => {
  const h = html();
  const owner = h.indexOf('You, as the landlord'), backup = h.indexOf('>Backup</h2>');
  assert.ok(owner > -1 && backup > -1, 'both sections present');
  assert.ok(owner < backup, 'landlord details first');
  assert.match(h, /exportEncryptedBackup\(\)/, 'export button visible without picking a tab');
  assert.match(h, /id="your-data"/, 'section needs an anchor for #/settings/backup');
});

test('backup status shows as a stamp: never backed up', () => {
  assert.match(html(), /class="stamp"[^>]*>Never backed up</);
});

test('owner profile no longer hides backup behind a third tab', () => {
  assert.doesNotMatch(html(), />Backup<\/button>/);
});

test('backup route still renders the owner form, not an empty tab', () => {
  const h = html(a => { a.__app.ui.ownerTab = 'backup'; });
  assert.match(h, /id="own-name"/);
});

test('realtor fields are collapsed unless filled in', () => {
  assert.match(html(), /<details class="panel"[^>]*>\s*<summary/);
  assert.doesNotMatch(html(), /<details class="panel"[^>]*open/);
  const filled = html(a => { a.__app.data.settings = { agent: { name: 'Pat Realtor' } }; });
  assert.match(filled, /<details class="panel"[^>]*open/);
});

test('no Guides panel in Settings (the footer links them)', () => {
  assert.doesNotMatch(html(), /class="sec-no">Guides</);
});

test('Settings has one h1 and h2 section headings', () => {
  const h = html();
  assert.equal((h.match(/<h1/g) || []).length, 1);
  assert.ok((h.match(/<h2/g) || []).length >= 2);
});
