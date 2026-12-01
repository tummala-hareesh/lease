/* ======================= ENCRYPTED BACKUP ======================= */
// Pure WebCrypto: works in the browser and in Node tests. Tested in tests/backup.test.js.
//
//   data ──JSON──▶ UTF-8 ──AES-GCM(key, iv)──▶ ciphertext ──base64──▶ file.data
//   passphrase + salt ──PBKDF2-SHA256 × iterations──▶ key (256-bit, never stored)
//
// File: {"format":"lease-backup","version":1,"createdAt":…,"kdf":{name,hash,iterations,salt},"cipher":{name,iv},"data":…}
// AES-GCM authenticates the data, so a wrong passphrase and an edited file fail the same way, with nothing decrypted.
const BACKUP_FORMAT='lease-backup', BACKUP_VERSION=1, BACKUP_ITERATIONS=600000, BACKUP_MIN_PASSPHRASE=8;

function backupError(code, message){ const e=new Error(message); e.code=code; return e; }
function b64enc(bytes){ let s=''; for(let i=0;i<bytes.length;i++) s+=String.fromCharCode(bytes[i]); return btoa(s); }
function b64dec(str){ const s=atob(str); const out=new Uint8Array(s.length); for(let i=0;i<s.length;i++) out[i]=s.charCodeAt(i); return out; }
function backupEnv(env){
  const e=env||{crypto:(typeof crypto!=='undefined'?crypto:null), isSecureContext:(typeof isSecureContext!=='undefined'?isSecureContext:false)};
  if(!e.isSecureContext||!e.crypto||!e.crypto.subtle) throw backupError('insecure_context','Encrypted backups need the app opened from its web address (https), not as a saved file.');
  return e.crypto;
}
async function deriveBackupKey(c, passphrase, salt, iterations){
  const base=await c.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return c.subtle.deriveKey({name:'PBKDF2', hash:'SHA-256', salt, iterations}, base, {name:'AES-GCM', length:256}, false, ['encrypt','decrypt']);
}
async function encryptBackup(data, passphrase, env, opts){
  if(!passphrase||String(passphrase).length<BACKUP_MIN_PASSPHRASE) throw backupError('weak_passphrase','Use a passphrase of at least '+BACKUP_MIN_PASSPHRASE+' characters.');
  const c=backupEnv(env); const iterations=(opts&&opts.iterations)||BACKUP_ITERATIONS;
  const salt=c.getRandomValues(new Uint8Array(16)), iv=c.getRandomValues(new Uint8Array(12));
  const key=await deriveBackupKey(c, passphrase, salt, iterations);
  const ct=new Uint8Array(await c.subtle.encrypt({name:'AES-GCM', iv}, key, new TextEncoder().encode(JSON.stringify(data))));
  return JSON.stringify({format:BACKUP_FORMAT, version:BACKUP_VERSION, createdAt:new Date().toISOString(),
    kdf:{name:'PBKDF2', hash:'SHA-256', iterations, salt:b64enc(salt)}, cipher:{name:'AES-GCM', iv:b64enc(iv)}, data:b64enc(ct)});
}
async function decryptBackup(text, passphrase, env){
  if(backupKind(text)!=='encrypted') throw backupError('not_encrypted','This is not an encrypted LEASE backup.');
  const c=backupEnv(env); const j=JSON.parse(text);
  let key, plain;
  try{ key=await deriveBackupKey(c, passphrase||'', b64dec(j.kdf.salt), j.kdf.iterations); }
  catch(e){ throw backupError('corrupt','The backup file is damaged.'); }
  try{ plain=await c.subtle.decrypt({name:'AES-GCM', iv:b64dec(j.cipher.iv)}, key, b64dec(j.data)); }
  catch(e){ throw backupError('wrong_passphrase','Wrong passphrase, or the file was changed.'); }
  return JSON.parse(new TextDecoder().decode(plain));
}
// 'encrypted' | 'plain' (old JSON export or raw data) | 'unsupported_version' | 'unknown'
function backupKind(text){
  let j; try{ j=JSON.parse(text); }catch(e){ return 'unknown'; }
  if(!j||typeof j!=='object') return 'unknown';
  if(j.format===BACKUP_FORMAT) return j.version===BACKUP_VERSION?'encrypted':'unsupported_version';
  const d=j.data||j; return Array.isArray(d.screenings)?'plain':'unknown';
}
function backupAgeDays(lastISO, nowISO){
  if(!lastISO) return null;
  return Math.floor((Date.parse(nowISO||new Date().toISOString())-Date.parse(lastISO))/86400000);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { BACKUP_ITERATIONS, encryptBackup, decryptBackup, backupKind, backupAgeDays };
