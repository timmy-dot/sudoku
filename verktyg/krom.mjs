// Liten styrning av en egen, tillfällig Chrome via DevTools-protokollet. Inga beroenden.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';

function findBrowser() {
  const base = join(homedir(), 'Library/Caches/ms-playwright');
  const shells = existsSync(base) ? readdirSync(base).filter(d => d.startsWith('chromium_headless_shell-')).map(d => join(base, d, 'chrome-mac/headless_shell')) : [];
  return [...shells, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function launch(args = []) {
  const bin = findBrowser();
  if (!bin) throw new Error('Hittar ingen Chrome att köra i');
  const dir = mkdtempSync(join(tmpdir(), 'sudoku-krom-'));
  const proc = spawn(bin, ['--headless', '--remote-debugging-port=0', `--user-data-dir=${dir}`, ...args, '--no-first-run', '--hide-scrollbars', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((ok, no) => {
    let out = '';
    proc.stderr.on('data', b => { out += b; const m = out.match(/ws:\/\/\S+/); if (m) ok(m[0]); });
    proc.on('exit', () => no(new Error('Chrome avslutades: ' + out)));
    setTimeout(() => no(new Error('Chrome startade inte: ' + out)), 20000);
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0;
  const waiting = new Map(), pages = new Map();
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); }
    else pages.get(m.sessionId)?.(m);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });

  async function page({ width = 390, height = 844, mobile = true, dark = false, like = null } = {}) {
    // Egen kontext per sida: varje prov får tom lagring, som en ny mobil. like = dela lagring med en annan sida.
    const browserContextId = like ? like.context : (await send('Target.createBrowserContext')).browserContextId;
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const errors = [];
    pages.set(sessionId, m => {
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value || a.description).join(' '));
    });
    const cmd = (method, params) => send(method, params, sessionId);
    await cmd('Runtime.enable'); await cmd('Page.enable');
    const p = {
      errors, cmd, context: browserContextId,
      size: (w, h) => cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile }),
      scheme: v => cmd('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: v }] }),
      go: async url => { const r = await cmd('Page.navigate', { url }); await sleep(500); return r; },
      reload: async () => { await cmd('Page.reload'); await sleep(600); },
      js: async code => {
        const r = await cmd('Runtime.evaluate', { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      },
      tap: async sel => {
        const at = await p.js(`const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); const x = b.x + b.width / 2, y = b.y + b.height / 2; const hit = document.elementFromPoint(x, y); return { x, y, ok: !!hit && (e.contains(hit) || hit.contains(e)) }`);
        if (!at) throw new Error('Finns inte: ' + sel);
        if (!at.ok) throw new Error('Täckt eller utanför skärmen: ' + sel);
        await cmd('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] });
        await cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await sleep(30);
      },
      shot: async () => Buffer.from((await cmd("Page.captureScreenshot", { format: "png" })).data, "base64"),
    };
    await p.size(width, height);
    if (mobile) await cmd('Emulation.setTouchEmulationEnabled', { enabled: true });
    if (dark) await p.scheme('dark');
    return p;
  }
  // Stänger bara den Chrome som startades här.
  const close = async () => { proc.removeAllListeners('exit'); const gone = new Promise(r => proc.once('exit', r)); await send('Browser.close').catch(() => {}); await Promise.race([gone, sleep(3000)]); if (proc.exitCode === null) proc.kill(); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };
  return { page, close };
}
