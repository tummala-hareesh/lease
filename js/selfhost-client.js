/* ======================= SELF-HOST CLIENT (B12) ======================= */
/* ADR-001 item 6: when the landlord opts in (Settings > Self-host server), the browser sends one application's files
   to the landlord's own LEASE self-host server instead of reading them here, and gets back the same evidence file
   js/pipeline/run.js gives (selfhost/api/routers/evidence.py runs lease_pipeline.pipeline.run). Nothing goes anywhere
   unless the landlord turned it on and typed the address; LEASE operates no server that sees documents.

     LeaseSelfHost.checkUrl(raw, pageProtocol?)        -> {ok:true, url} | {ok:false, error}
     LeaseSelfHost.health(url, {fetch, token, timeoutMs}) -> {status, rulesetVersion, stageVersions}
     LeaseSelfHost.runOnSelfHost(url, files, opts)     -> the evidence file (Promise)
     LeaseSelfHost.readOnSelfHost(url, file, opts)     -> {document, fields} | {refused} (Promise): stages 0-3 on one
                                                          file (POST /v1/documents/read), what the screening flow
                                                          keeps (js/ui-pipeline.js); stages 4-8 then run here.

   files: [{id, bytes (Uint8Array | ArrayBuffer | Blob), name?, type?}] as for run.js (type: the type the landlord gave
   the file). opts: consent (required), policy, header, now, auditLog (as run.js), token (the server's
   LEASE_SELFHOST_TOKEN), timeoutMs, fetch (tests). Errors are SelfHostError {code, status?, message}: url, bad_input,
   unreachable, timeout, unauthorized, http, bad_response; the message says what to do.
   Browser: global LeaseSelfHost. Node: module.exports. */
const LeaseSelfHost = (() => {
  const EVIDENCE_PATH = '/v1/evidence-file';
  const READ_PATH = '/v1/documents/read';
  const RUN_TIMEOUT_MS = 180000;   // OCR on a slow machine can take a while; the server caps the request size
  const HEALTH_TIMEOUT_MS = 8000;
  const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

  class SelfHostError extends Error {
    constructor(code, message, status) { super(message); this.name = 'SelfHostError'; this.code = code; if (status != null) this.status = status; }
  }

  function checkUrl(raw, pageProtocol) {
    const s = String(raw == null ? '' : raw).trim();
    if (!s) return { ok: false, error: 'Enter your server\'s address, for example http://localhost:8000.' };
    let u;
    try { u = new URL(s); } catch (e) { return { ok: false, error: 'This is not a web address. Use one like http://localhost:8000 or https://lease.example.ca.' }; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: 'Use an address that starts with http:// or https://.' };
    if (u.username || u.password) return { ok: false, error: 'Leave the user name and password out of the address; put the server\'s access token in its own field.' };
    if (u.search || u.hash || /[?#]/.test(s)) return { ok: false, error: 'Use only the server\'s address, without ? or #.' };
    if (pageProtocol === 'https:' && u.protocol === 'http:' && !LOCAL_HOSTS.has(u.hostname)) {
      return { ok: false, error: 'This page uses https://, so your browser blocks plain http:// servers other than this computer (localhost). Give the server an https:// address.' };
    }
    return { ok: true, url: (u.origin + u.pathname).replace(/\/+$/, '') };
  }

  function urlOrThrow(url) {
    const pageProtocol = (typeof location !== 'undefined' && location && location.protocol) || undefined;
    const c = checkUrl(url, pageProtocol);
    if (!c.ok) throw new SelfHostError('url', c.error);
    return c.url;
  }

  async function call(base, path, init, o, timeoutMs) {
    const f = o.fetch || (typeof fetch === 'function' ? fetch : null);
    if (!f) throw new SelfHostError('unreachable', 'This browser cannot send requests (no fetch).');
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    let timedOut = false;
    const timer = ac ? setTimeout(() => { timedOut = true; ac.abort(); }, timeoutMs) : null;
    const headers = Object.assign({}, init.headers || {});
    if (o.token) headers.Authorization = 'Bearer ' + o.token;
    try {
      return await f(base + path, Object.assign({}, init, { headers, credentials: 'omit', signal: ac ? ac.signal : undefined }));
    } catch (e) {
      if (timedOut || (e && e.name === 'AbortError')) {
        throw new SelfHostError('timeout', `The server at ${base} did not answer within ${Math.round(timeoutMs / 1000)} s. Check that it is running, or try fewer files.`);
      }
      throw new SelfHostError('unreachable', `Could not reach ${base}. Check that the server is running at that address, and that it allows this site (LEASE_ALLOWED_ORIGINS on the server).`);
    } finally { if (timer) clearTimeout(timer); }
  }

  async function bodyOf(res) { try { return await res.json(); } catch (e) { return null; } }

  async function failure(res, base) {
    const p = await bodyOf(res) || {};
    const said = [p.title, p.detail].filter(Boolean).join(': ');
    if (res.status === 401) {
      return new SelfHostError('unauthorized', 'The server needs its access token (LEASE_SELFHOST_TOKEN): add it in Settings > Self-host server.' + (said ? ` (${said})` : ''), 401);
    }
    return new SelfHostError('http', `The server at ${base} refused the request (${res.status})` + (said ? `: ${said}` : '.'), res.status);
  }

  async function health(url, opts) {
    const o = opts || {};
    const base = urlOrThrow(url);
    const res = await call(base, '/health', { method: 'GET' }, o, o.timeoutMs || HEALTH_TIMEOUT_MS);
    if (!res.ok) throw await failure(res, base);
    const h = await bodyOf(res);
    if (!h || h.status !== 'ok' || typeof h.rulesetVersion !== 'string') {
      throw new SelfHostError('bad_response', `${base} answered, but not as a LEASE self-host server. Check the address.`);
    }
    return h;
  }

  function blobOf(bytes) {
    if (typeof Blob === 'function' && bytes instanceof Blob) return bytes;
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    return new Blob([u8], { type: 'application/octet-stream' });
  }

  async function runOnSelfHost(url, files, opts) {
    const o = opts || {};
    const base = urlOrThrow(url);
    if (!Array.isArray(o.consent)) throw new SelfHostError('bad_input', 'runOnSelfHost: opts.consent (the purposes the applicant consented to) is required.');
    const list = Array.from(files || []);
    for (const f of list) if (!f || !f.id || f.bytes == null) throw new SelfHostError('bad_input', 'runOnSelfHost: every file needs an id and bytes.');
    const req = { consent: o.consent, documents: list.map((f) => Object.assign({ id: f.id, name: f.name || f.id }, f.type != null ? { type: f.type } : {})) };
    for (const k of ['policy', 'header', 'now']) if (o[k] != null) req[k] = o[k];
    if (Array.isArray(o.auditLog) && o.auditLog.length) req.auditLog = o.auditLog;
    const form = new FormData();
    form.append('request', JSON.stringify(req));
    for (const f of list) form.append('files', blobOf(f.bytes), f.name || f.id);
    const res = await call(base, EVIDENCE_PATH, { method: 'POST', body: form }, o, o.timeoutMs || RUN_TIMEOUT_MS);
    if (!res.ok) throw await failure(res, base);
    const ev = await bodyOf(res);
    if (!ev || ev.format !== 'lease-evidence-file') {
      throw new SelfHostError('bad_response', `${base} did not return an evidence file. Check the address and that the server runs this version of LEASE.`);
    }
    return ev;
  }

  // file: {id, bytes, name?, type?}; opts: consent (required), token, timeoutMs, fetch (tests).
  async function readOnSelfHost(url, file, opts) {
    const o = opts || {};
    const base = urlOrThrow(url);
    if (!Array.isArray(o.consent)) throw new SelfHostError('bad_input', 'readOnSelfHost: opts.consent (the purposes the applicant consented to) is required.');
    if (!file || !file.id || file.bytes == null) throw new SelfHostError('bad_input', 'readOnSelfHost: the file needs an id and bytes.');
    const req = { consent: o.consent, document: Object.assign({ id: file.id, name: file.name || file.id }, file.type != null ? { type: file.type } : {}) };
    const form = new FormData();
    form.append('request', JSON.stringify(req));
    form.append('file', blobOf(file.bytes), file.name || file.id);
    const res = await call(base, READ_PATH, { method: 'POST', body: form }, o, o.timeoutMs || RUN_TIMEOUT_MS);
    if (!res.ok) throw await failure(res, base);
    const out = await bodyOf(res);
    const read = out && out.document && typeof out.document === 'object' && Array.isArray(out.fields);
    const refused = out && out.refused && typeof out.refused === 'object' && !out.document;
    if (!read && !refused) {
      throw new SelfHostError('bad_response', `${base} did not return a read document. Check that the server runs this version of LEASE.`);
    }
    return out;
  }

  return { EVIDENCE_PATH, READ_PATH, SelfHostError, checkUrl, health, runOnSelfHost, readOnSelfHost };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = LeaseSelfHost;
