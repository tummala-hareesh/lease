// Vercel serverless function: anonymous, aggregate usage counts (issue #3).
// Stores ONLY monthly counters: no IP, no user agent, no id, no timestamp per event, no applicant data.
//
// POST /api/pulse  {"event":"report_downloaded"|"lease_downloaded"|"notice_downloaded"}
//                  {"event":"report_downloaded","answer":"replaced_paid"|"alongside_paid"|"no_paid_planned"}
//   A download increments pulse:<YYYY-MM>:<event>. An answer increments only pulse:<YYYY-MM>:answer:<answer>
//   (the app already counted that download). 204 on success; 400 bad body; 403 other origin; 429 rate limit.
// GET  /api/pulse?key=<PULSE_READ_KEY>  → counts for the last 6 months. Wrong/missing key or no key set → 404.
//
// Environment (Vercel > Settings > Environment Variables). Without the first two, POST is a silent no-op:
//   KV_REST_API_URL, KV_REST_API_TOKEN   Upstash Redis REST (set by the Vercel Marketplace Upstash integration)
//   PULSE_READ_KEY                       long random string for the GET summary
'use strict';
const crypto = require('node:crypto');

const EVENTS = ['report_downloaded', 'lease_downloaded', 'notice_downloaded'];
const ANSWERS = ['replaced_paid', 'alongside_paid', 'no_paid_planned'];
const MAX_BODY = 200, LIMIT = 30, WINDOW = 3600e3, MONTHS = 6;

function parse(body) {
  let raw = body;
  if (typeof raw === 'string') {
    if (raw.length > MAX_BODY) return null;
    try { raw = JSON.parse(raw); } catch (e) { return null; }
  } else if (raw && JSON.stringify(raw).length > MAX_BODY) return null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const keys = Object.keys(raw);
  if (keys.some(k => k !== 'event' && k !== 'answer')) return null;
  if (!EVENTS.includes(raw.event)) return null;
  if (raw.answer === undefined) return { event: raw.event };
  if (raw.event !== 'report_downloaded' || !ANSWERS.includes(raw.answer)) return null;
  return { event: raw.event, answer: raw.answer };
}

function month(d) { return d.toISOString().slice(0, 7); }
function lastMonths(d, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(month(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1))));
  return out;
}
function keyFor(p, m) { return 'pulse:' + m + ':' + (p.answer ? 'answer:' + p.answer : p.event); }

function storeFromEnv(env) {
  const url = env.KV_REST_API_URL, token = env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
  const post = async (path, body) => {
    const r = await fetch(url.replace(/\/$/, '') + path, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error('upstash ' + r.status);
    return r.json();
  };
  return {
    async incr(keys) { await post('/pipeline', keys.map(k => ['INCR', k])); },
    async mget(keys) { return (await post('', ['MGET', ...keys])).result || []; },
  };
}

function sameKey(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function makeHandler({ store, now = () => new Date(), readKey = '' } = {}) {
  const hits = new Map(); // per-instance, best-effort; the IP is never stored anywhere else
  const limited = (ip) => {
    const t = Date.now(), h = (hits.get(ip) || []).filter(x => t - x < WINDOW);
    if (h.length >= LIMIT) { hits.set(ip, h); return true; }
    h.push(t); hits.set(ip, h); return false;
  };
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'GET') {
      const key = (req.query && req.query.key) || '';
      if (!readKey || !key || !sameKey(key, readKey)) return res.status(404).json({ error: 'not_found' });
      if (!store) return res.status(501).json({ error: 'not_configured' });
      const months = lastMonths(now(), MONTHS), keys = [];
      months.forEach(m => { EVENTS.forEach(e => keys.push(keyFor({ event: e }, m))); ANSWERS.forEach(a => keys.push(keyFor({ answer: a }, m))); });
      let vals;
      try { vals = await store.mget(keys); } catch (e) { return res.status(502).json({ error: 'upstream' }); }
      const out = {}; let i = 0;
      months.forEach(m => {
        const row = { answers: {} };
        EVENTS.forEach(e => { row[e] = Number(vals[i++]) || 0; });
        ANSWERS.forEach(a => { row.answers[a] = Number(vals[i++]) || 0; });
        out[m] = row;
      });
      return res.status(200).json({ months: out });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
    const origin = req.headers.origin || '', host = req.headers.host || '';
    if (origin && !origin.endsWith('//' + host)) return res.status(403).json({ error: 'origin' });
    const p = parse(req.body);
    if (!p) return res.status(400).json({ error: 'bad_request' });
    const ip = String((req.headers['x-forwarded-for'] || '').split(',')[0] || 'x');
    if (limited(ip)) return res.status(429).json({ error: 'rate_limited' });
    if (!store) return res.status(204).end();
    try { await store.incr([keyFor(p, month(now()))]); } catch (e) { return res.status(502).json({ error: 'upstream' }); }
    return res.status(204).end();
  };
}

let live = null;
module.exports = (req, res) => {
  if (!live) live = makeHandler({ store: storeFromEnv(process.env), readKey: process.env.PULSE_READ_KEY || '' });
  return live(req, res);
};
Object.assign(module.exports, { makeHandler, storeFromEnv, parse, EVENTS, ANSWERS });
