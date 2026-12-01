// Encrypted backup file: AES-GCM with a key from PBKDF2-SHA256 (passphrase + random salt). Pure module, WebCrypto only.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const { loadModule } = require('./load-extractors');

const B = loadModule('backup');
const env = { crypto: webcrypto, isSecureContext: true };
const FAST = { iterations: 1000 }; // tests only; the app uses the default (600k)
const sample = { screenings: [{ id: 's1', applicant: { name: 'Zoë Tremblay' } }], owner: { name: 'A' }, ownerProfiles: [] };

test('default iteration count is at least 600k', () => assert.ok(B.BACKUP_ITERATIONS >= 600000));

test('round trip returns the same data, including accented names', async () => {
  const file = await B.encryptBackup(sample, 'correct horse battery', env, FAST);
  const back = await B.decryptBackup(file, 'correct horse battery', env);
  assert.deepEqual(back, sample);
});

test('the file is JSON with a header and no readable applicant data', async () => {
  const file = await B.encryptBackup(sample, 'correct horse battery', env, FAST);
  const j = JSON.parse(file);
  assert.equal(j.format, 'lease-backup');
  assert.equal(j.version, 1);
  assert.equal(j.kdf.iterations, 1000);
  assert.ok(!file.includes('Tremblay'));
});

test('two backups of the same data differ (random salt and IV)', async () => {
  const a = await B.encryptBackup(sample, 'correct horse battery', env, FAST);
  const b = await B.encryptBackup(sample, 'correct horse battery', env, FAST);
  assert.notEqual(JSON.parse(a).data, JSON.parse(b).data);
  assert.notEqual(JSON.parse(a).kdf.salt, JSON.parse(b).kdf.salt);
});

test('wrong passphrase gives a wrong_passphrase error', async () => {
  const file = await B.encryptBackup(sample, 'correct horse battery', env, FAST);
  await assert.rejects(B.decryptBackup(file, 'wrong horse battery', env), e => e.code === 'wrong_passphrase');
});

test('an edited file fails the integrity check the same way (no partial data)', async () => {
  const j = JSON.parse(await B.encryptBackup(sample, 'correct horse battery', env, FAST));
  const bytes = Buffer.from(j.data, 'base64'); bytes[0] ^= 1; j.data = bytes.toString('base64');
  await assert.rejects(B.decryptBackup(JSON.stringify(j), 'correct horse battery', env), e => e.code === 'wrong_passphrase');
});

test('short passphrases are refused before encrypting', async () => {
  await assert.rejects(B.encryptBackup(sample, 'short', env, FAST), e => e.code === 'weak_passphrase');
  await assert.rejects(B.encryptBackup(sample, '', env, FAST), e => e.code === 'weak_passphrase');
});

test('no secure context (opened as a local file) gives a clear error', async () => {
  await assert.rejects(B.encryptBackup(sample, 'correct horse battery', { crypto: webcrypto, isSecureContext: false }, FAST),
    e => e.code === 'insecure_context');
});

test('identifies what kind of file was picked', () => {
  assert.equal(B.backupKind('{"format":"lease-backup","version":1}'), 'encrypted');
  assert.equal(B.backupKind(JSON.stringify({ screenings: [], owner: {} })), 'plain');
  assert.equal(B.backupKind(JSON.stringify({ exportedAt: 'x', data: { screenings: [] } })), 'plain');
  assert.equal(B.backupKind('{"format":"lease-backup","version":9}'), 'unsupported_version');
  assert.equal(B.backupKind('not json'), 'unknown');
  assert.equal(B.backupKind('{"hello":1}'), 'unknown');
  assert.equal(B.backupKind(''), 'unknown');
});

test('decrypting something that is not an encrypted backup says so', async () => {
  await assert.rejects(B.decryptBackup('{"screenings":[]}', 'correct horse battery', env), e => e.code === 'not_encrypted');
  await assert.rejects(B.decryptBackup('garbage', 'correct horse battery', env), e => e.code === 'not_encrypted');
});

test('backup age in whole days, null when never backed up', () => {
  assert.equal(B.backupAgeDays(null, '2026-12-01T10:00:00Z'), null);
  assert.equal(B.backupAgeDays('2026-11-01T10:00:00Z', '2026-12-01T09:00:00Z'), 29);
  assert.equal(B.backupAgeDays('2026-12-01T08:00:00Z', '2026-12-01T09:00:00Z'), 0);
});
