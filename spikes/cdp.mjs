// Minimal headless-Chrome driver over the DevTools protocol (no puppeteer). Spike code.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function launch({ port = 9555, chrome = process.env.CHROME || 'google-chrome' } = {}) {
  const prof = mkdtempSync(join(process.env.SPIKE_TMP || tmpdir(), 'b6-chrome-'));
  const proc = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--no-first-run',
    '--no-default-browser-check', '--disable-extensions',
    // SPIKE_GPU=1: software WebGL (SwiftShader) for paddle.js, which needs WebGL; otherwise no GPU at all
    ...(process.env.SPIKE_GPU === '1' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--disable-gpu']), 'about:blank'], { stdio: 'ignore' });
  let list;
  for (let i = 0; i < 100; i++) { try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); break; } catch { await sleep(100); } }
  const page = list.find(t => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let id = 0; const pending = new Map(); const listeners = []; const logs = [];
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push(m.params.args.map(a => a.value ?? a.description).join(' '));
    if (m.method === 'Runtime.exceptionThrown') logs.push('exception: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    for (const l of listeners) l(m);
  });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 3_600_000 });
    if (r.error) throw new Error(JSON.stringify(r.error));
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || JSON.stringify(r.result.exceptionDetails));
    return r.result.result.value;
  };
  // Peak RSS (VmHWM) over this Chrome's renderer processes, from /proc (Linux only)
  const peakRendererMB = () => {
    let best = 0;
    for (const pid of readdirSync('/proc').filter(x => /^\d+$/.test(x))) {
      try {
        const cmd = readFileSync(`/proc/${pid}/cmdline`, 'utf8');
        if (!cmd.includes(prof) && !cmd.includes('--type=renderer')) continue;
        if (!cmd.includes('--type=renderer')) continue;
        // renderer cmdlines do not carry the profile dir; match by parent chain instead
        let pp = pid, ok = false;
        for (let k = 0; k < 4 && pp && pp !== '1'; k++) {
          pp = readFileSync(`/proc/${pp}/status`, 'utf8').match(/PPid:\s+(\d+)/)[1];
          if (pp === String(proc.pid)) { ok = true; break; }
        }
        if (!ok) continue;
        const kb = Number(readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmHWM:\s+(\d+)/)?.[1] || 0);
        best = Math.max(best, kb / 1024);
      } catch { /* process gone */ }
    }
    return Math.round(best);
  };
  const close = async () => { try { await send('Browser.close'); } catch { } proc.kill(); await sleep(300); rmSync(prof, { recursive: true, force: true }); };
  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  return { send, evaluate, on: f => listeners.push(f), logs, peakRendererMB, close };
}

// Count bytes transferred over the network (CDP encodedDataLength) while fn runs
export async function measureBytes(b, fn) {
  const reqs = new Map(); let total = 0; const byUrl = {};
  b.on(m => {
    if (m.method === 'Network.requestWillBeSent') reqs.set(m.params.requestId, m.params.request.url);
    if (m.method === 'Network.loadingFinished') {
      const u = reqs.get(m.params.requestId) || '?'; total += m.params.encodedDataLength;
      if (!u.startsWith('data:')) byUrl[u] = (byUrl[u] || 0) + m.params.encodedDataLength;
    }
  });
  const out = await fn();
  return { out, bytes: total, byUrl };
}
export { sleep };
