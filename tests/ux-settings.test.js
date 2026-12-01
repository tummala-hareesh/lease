// Issue #13: backup first. Settings opens with a "Your data" section; realtor fields are collapsed; no Guides panel.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadApp } = require('./load-app');

const html = (prep) => { const a = loadApp(); a.__app.ui.view = 'settings'; if (prep) prep(a); return a.settingsPageHtml(); };

test('"Your data" with the backup controls comes before the owner profile', () => {
  const h = html();
  const data = h.indexOf('Your data'), owner = h.indexOf('Owner profile');
  assert.ok(data > -1, 'Your data section missing');
  assert.ok(data < owner, 'Your data must come first');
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
