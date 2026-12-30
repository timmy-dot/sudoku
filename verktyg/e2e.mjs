// Provkör appen i en riktig webbläsare. Offlineprovet stänger av servern på riktigt.
// Skärmbilder: SKARM=/någon/mapp npm run e2e
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { launch, sleep } from './krom.mjs';

const root = new URL('../', import.meta.url);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const servers = [];
async function serve(edit = (f, b) => b) {
  const srv = createServer(async (q, r) => {
    const f = new URL(q.url, 'http://x').pathname.replace(/^\/sudoku\//, '') || 'index.html';
    try { const b = edit(f, await readFile(new URL(f, root))); r.writeHead(200, { 'content-type': TYPES[extname(f)] || 'text/plain', 'cache-control': 'max-age=600' }); r.end(b); }
    catch { r.writeHead(404); r.end(); }
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  servers.push(srv);
  return { url: `http://127.0.0.1:${srv.address().port}/sudoku/`, set: fn => { edit = fn; }, stop: () => new Promise(ok => { srv.close(ok); srv.closeAllConnections(); }) };
}
const until = async (p, expr, what, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.js(`return !!(${expr})`)) return; await sleep(50); } throw new Error('Väntade förgäves på: ' + what); };
const must = (ok, what) => { if (!ok) throw new Error(what); };
const saved = p => p.js(`return JSON.parse(localStorage.getItem('sudoku-v1'))`);
const shot = async (p, name) => { if (process.env.SKARM) await writeFile(`${process.env.SKARM}/${name}.png`, await p.shot()); };
const READY = `document.documentElement.dataset.offline === 'ready'`;
const facit = (p, l) => p.js(`const e = await import('./engine.js'); return e.solve(e.parse(JSON.parse(localStorage.getItem('sudoku-v1')).games['${l}'].puzzle)).solution`);
const board = p => p.js(`return Array.from({ length: 81 }, (_, i) => +(document.querySelector('#c' + i + ' b')?.textContent || 0))`);

const tests = {
  async 'offline: servern avstängd, omstart och hel bricka löst med fingret'(c) {
    const s = await serve(), p = await c.page();
    await p.go(s.url);
    await until(p, READY, 'sparat i mobilen');
    await s.stop();
    let dead = false; try { await fetch(s.url); } catch { dead = true; }
    must(dead, 'servern lever fortfarande, provet säger inget');
    await p.reload();
    await until(p, READY, 'klar även utan nät');
    for (const l of ['medel', 'svar', 'expert']) { await p.tap(`[data-level=${l}]`); must((await board(p)).some(Boolean), l + ' startar inte offline'); await p.tap('#back'); await until(p, `!document.querySelector('#home').hidden`, 'startsidan'); }
    await p.tap('[data-level=latt]');
    const sol = await facit(p, 'latt'), start = await board(p);
    const open = start.map((v, i) => (v ? -1 : i)).filter(i => i >= 0);
    for (const [n, i] of open.entries()) {
      if (n === 10) { await p.reload(); must((await board(p)).filter(Boolean).length === 81 - open.length + 10, 'dragen försvann vid omstart offline'); }
      await p.tap('#c' + i); await p.tap(`#pad .key:nth-child(${sol[i]})`);
    }
    await until(p, `document.querySelector('#win').open`, 'vinsten');
    await sleep(350); await shot(p, 'vinst');
    const st = await saved(p);
    must(st.stats.latt.solved === 1 && !st.games.latt, 'vinsten sparades inte');
    await p.tap('#w-again'); await sleep(100);
    must((await board(p)).filter(Boolean).length < 45, 'ingen ny bricka efter vinst');
    await p.tap('#back'); await until(p, `!document.querySelector('#home').hidden`, 'startsidan efter vinst');
    return p;
  },
  async 'uppdatering: ny version når mobilen, sparat spel ligger kvar'(c) {
    const s = await serve(), p = await c.page();
    await p.go(s.url); await until(p, READY, 'sparat');
    await p.tap('[data-level=latt]'); const before = (await saved(p)).games.latt.puzzle;
    await p.go(s.url);
    s.set((f, b) => (f === 'sw.js' ? String(b).replace(/VERSION = '[^']*'/, "VERSION = 'nyare'") : f === 'index.html' ? String(b).replace('<h1>Sudoku</h1>', '<h1>Ny</h1>') : b));
    await p.js(`const r = await navigator.serviceWorker.getRegistration(); await r.update()`);
    await until(p, `(await caches.keys()).join() === 'sudoku-nyare'`, 'gamla versionen städad');
    await p.reload();
    must((await p.js(`return document.querySelector('h1').textContent`)) === 'Ny', 'gamla sidan visas fortfarande');
    must((await saved(p)).games.latt.puzzle === before, 'spelet försvann vid uppdatering');
    return p;
  },
  async 'drag: anteckna, fel, ångra, sudda, paus, tips, börja om'(c) {
    const s = await serve(), p = await c.page();
    await p.go(s.url); await p.tap('[data-level=svar]');
    const sol = await facit(p, 'svar'), start = await board(p);
    const legal = await p.js(`const e = await import('./engine.js'); return e.candidates(${JSON.stringify(start)}).map(e.digitsOf)`);
    const i = legal.findIndex(l => l.length > 1), right = sol[i], wrong = legal[i].find(d => d !== right), taken = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(d => !legal[i].includes(d));
    const same = async what => must((await board(p)).join() === start.join() && (await saved(p)).games.svar.notes.every(n => !n), what);
    await p.tap('#c' + i); await p.tap('#note');
    await p.tap(`.key:nth-child(${right})`); await p.tap(`.key:nth-child(${wrong})`);
    must((await saved(p)).games.svar.notes[i] === ((1 << (right - 1)) | (1 << (wrong - 1))), 'anteckningarna blev fel');
    await p.tap(`.key:nth-child(${taken})`);
    must((await saved(p)).games.svar.notes[i] === ((1 << (right - 1)) | (1 << (wrong - 1))), 'en omöjlig anteckning sparades');
    await p.tap('#note'); await p.tap(`.key:nth-child(${wrong})`);
    must(await p.js(`return document.querySelector('#c${i}').classList.contains('bad')`), 'fel siffra blir inte röd');
    await p.tap('#tip');
    must((await p.js(`return document.querySelector('#h-title').textContent`)) === 'Något stämmer inte', 'tipset ser inte felet');
    await p.tap('#h-next'); must((await board(p))[i] === 0, 'felet togs inte bort');
    for (let k = 0; k < 4; k++) await p.tap('#undo');
    await same('ångra återställer inte till start');
    must(await p.js(`return document.querySelector('#undo').disabled`), 'ångra går att trycka på utan drag');
    const given = start.findIndex(Boolean);
    await p.tap('#c' + given); await p.tap(`.key:nth-child(${wrong})`); await p.tap('#erase'); await same('en given siffra gick att ändra');
    await p.tap('#pause'); must(await p.js(`return getComputedStyle(document.querySelector('#c${given} b')).visibility === 'hidden'`), 'siffrorna syns i paus');
    await p.js(`document.querySelector('.key').click(); document.querySelector('#tip').click(); document.querySelector('#undo').click()`); await same('det gick att spela i paus');
    const t0 = (await saved(p)).games.svar.time; await sleep(1300); await p.tap('#paused');
    must((await saved(p)).games.svar.time - t0 <= 1, 'klockan går i paus');
    // Hela brickan med bara tips.
    let strykning = false;
    for (let k = 0; k < 400 && !(await p.js(`return document.querySelector('#hint').hidden && !document.querySelector('.cell:not(:has(b))')`)); k++) {
      if (!strykning && await p.js(`return !!document.querySelector('.strike')`)) { strykning = true; await sleep(200); await shot(p, 'tips-strykning'); }
      await p.js(`document.querySelector('#hint').hidden ? document.querySelector('#tip').click() : document.querySelector('#h-next').click()`);
    }
    must(strykning, 'svår bricka visade aldrig en strykning');
    await until(p, `document.querySelector('#win').open`, 'vinst med tips');
    must(!(await saved(p)).stats.svar.best, 'tid med tips räknades som bästa tid');
    await sleep(300); await p.tap('#w-home'); await until(p, `!document.querySelector('#home').hidden`, 'startsidan');
    // Börja om kräver två tryck.
    await p.tap('[data-level=medel]'); const j = (await board(p)).indexOf(0);
    await p.tap('#c' + j); await p.tap('.key:nth-child(1)');
    await p.tap('[data-open=menu]'); await sleep(300); await p.tap('#m-restart'); must((await board(p))[j] === 1, 'ett tryck räckte för att rensa');
    await p.tap('#m-restart'); must((await board(p))[j] === 0, 'börja om gjorde inget');
    await p.tap('[data-open=menu]'); await sleep(300); await p.tap('#m-notes'); must((await saved(p)).games.medel.notes.filter(Boolean).length > 40, 'anteckningarna fylldes inte i');
    await p.tap('#c' + j); await shot(p, 'anteckningar'); await p.tap('#undo'); must((await saved(p)).games.medel.notes.every(n => !n), 'går inte att ångra alla anteckningar');
    return p;
  },
  async 'anteckningar: en felaktig siffra förstör dem inte'(c) {
    const s = await serve(), p = await c.page();
    await p.go(s.url); await p.tap('[data-level=svar]');
    const sol = await facit(p, 'svar'), start = await board(p);
    await p.tap('[data-open=menu]'); await sleep(300); await p.tap('#m-notes');
    const seen = () => p.js(`return Array.from({ length: 81 }, (_, i) => [...document.querySelectorAll('#c' + i + ' .notes i')].map(e => e.textContent).join(''))`);
    const legal = await p.js(`const e = await import('./engine.js'); return e.candidates(${JSON.stringify(start)}).map((m, i) => e.digitsOf(m).join(''))`);
    must((await seen()).join() === legal.join(), 'ifyllda anteckningar är inte de möjliga siffrorna');
    // En möjlig men felaktig siffra, i en ruta som delar rad, kolumn eller box med rätt plats för siffran.
    const i = start.findIndex((v, k) => !v && [...legal[k]].some(d => +d !== sol[k])), d = [...legal[i]].map(Number).find(x => x !== sol[i]);
    for (const [how, undoIt] of [['sudda', () => p.tap('#erase')], ['samma siffra igen', () => p.tap(`.key:nth-child(${d})`)], ['tips', async () => { await p.tap('#tip'); await p.tap('#h-next'); }]]) {
      await p.js(`if (!document.querySelector('#c${i}').classList.contains('sel')) document.querySelector('#c${i}').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
      await p.tap(`.key:nth-child(${d})`);
      const during = await seen();
      must(during.some((t, k) => k !== i && t !== legal[k]), 'siffran ströks inte ur grannarnas anteckningar');
      await undoIt();
      must((await seen()).join() === legal.join(), 'anteckningar försvann efter: ' + how);
    }
    return p;
  },
  async 'två fönster: en gammal flik skriver inte över den installerade appen'(c) {
    const s = await serve(), a = await c.page();
    // Fliken missar storage-händelsen, som en flik mobilen har frusit.
    await a.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `if (!sessionStorage.vaken) addEventListener('storage', e => e.stopImmediatePropagation())` });
    await a.go(s.url); await a.tap('[data-level=svar]');
    const b = await c.page({ like: a }); await b.go(s.url);
    const sol = await facit(b, 'svar'), open = (await board(b)).map((v, i) => (v ? -1 : i)).filter(i => i >= 0).slice(0, 5), extra = (await board(b)).lastIndexOf(0);
    const play = async i => { await b.tap('#c' + i); await b.tap(`.key:nth-child(${sol[i]})`); };
    for (const i of open) await play(i);
    const kept = async what => { const v = (await saved(b)).games.svar.vals; must(open.every(i => v[i] === sol[i]), what); };
    await kept('dragen sparades inte ens i appen');
    await a.js(`dispatchEvent(new PageTransitionEvent('pagehide'))`); await kept('fliken skrev över appens drag när den lades undan');
    // Appen spelar en siffra till som fliken inte vet om, sedan trycker någon i fliken.
    await play(extra); must((await board(a))[extra] === 0, 'provet är meningslöst, fliken var inte efter');
    await a.tap('#c' + extra); await a.tap(`.key:nth-child(${(sol[extra] % 9) + 1})`); open.push(extra); await kept('fliken skrev över appens drag vid nästa tryck');
    await a.js(`sessionStorage.vaken = 1`); await a.reload(); await kept('fliken skrev över appens drag vid omladdning');
    must((await board(a))[open[4]] === sol[open[4]], 'fliken visar gammalt läge');
    await b.tap('#undo'); await sleep(200); must((await board(a))[extra] === 0, 'öppen flik följer inte med');
    a.errors.push(...b.errors);
    return a;
  },
  async 'trasig lagring: appen startar ändå'(c) {
    const s = await serve(), p = await c.page();
    await p.go(s.url);
    await p.tap('[data-level=latt]'); const good = await saved(p);
    const g = good.games.latt, cases = ['trasig{', 'null', '[]', '"x"', '{"games":{"latt":{}},"open":"latt","last":"latt"}', '{"games":null,"stats":null,"used":{"latt":"x"},"set":null}',
      JSON.stringify({ ...good, games: { latt: { ...g, puzzle: '1'.repeat(81) } } }), JSON.stringify({ ...good, games: { latt: { ...g, vals: g.vals.map(() => 99) } } }),
      JSON.stringify({ ...good, games: { latt: { ...g, undo: [[], [[500, 1, 1]], 'x', [[0, 'a', 0]]], time: 'x', notes: g.notes } } }), JSON.stringify({ ...good, used: { latt: Array.from({ length: 300 }, (_, k) => k) }, games: {} })];
    for (const v of cases) {
      // Sidan sparar när den lämnas, så det trasiga värdet läggs in innan nästa sida hinner läsa.
      const { identifier } = await p.cmd('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('sudoku-v1', ${JSON.stringify(v)})` });
      await p.reload();
      await p.cmd('Page.removeScriptToEvaluateOnNewDocument', { identifier });
      if (await p.js(`return document.querySelector('#game').hidden`)) await p.tap('[data-level=latt]');
      must((await board(p)).filter(Boolean).length >= 36, 'startar inte med ' + v.slice(0, 60));
      const u = await p.js(`const b = document.querySelector('#undo'); if (!b.disabled) b.click(); return true`); must(u, 'ångra');
    }
    // Snabba dubbeltryck och bakåt.
    await p.tap('#back'); await until(p, `!document.querySelector('#home').hidden`, 'startsidan');
    await p.js(`const b = document.querySelector('[data-level=expert]'); b.click(); b.click()`);
    await p.js(`document.querySelector('#tip').click(); history.back()`); await sleep(200);
    must(await p.js(`return document.querySelector('#hint').hidden || !document.querySelector('#home').hidden`), 'tipset hänger kvar');
    return p;
  },
  async 'plats: allt syns och går att trycka på i alla storlekar'(c) {
    const s = await serve(), p = await c.page();
    await p.go(s.url); await until(p, READY, 'sparat');
    await shot(p, 'start');
    const wide = [], small = [];
    for (const [w, h] of [[320, 568], [360, 640], [375, 667], [390, 844], [430, 932], [667, 375], [844, 390], [768, 1024], [1280, 800]]) {
      await p.size(w, h); await sleep(60);
      if (await p.js(`return document.documentElement.scrollWidth > innerWidth`)) wide.push(`start ${w}x${h}`);
      // Startsidan får scrolla i låga fönster, spelet får det inte.
      await p.js(`document.querySelector('[data-level=expert]').scrollIntoView({ block: 'center' })`);
      await p.tap('[data-level=expert]'); await p.tap('#c40');
      const out = await p.js(`return [...document.querySelectorAll('.key, .tool, #c0, #c80, #back, #pause')].filter(e => { const b = e.getBoundingClientRect(); return b.left < 0 || b.top < 0 || b.right > innerWidth || b.bottom > innerHeight || b.width < 26 }).map(e => (e.id || e.className) + ' ' + JSON.stringify(e.getBoundingClientRect()))`);
      if (out.length) small.push(`${w}x${h}: ${out.length} st, ${out[0]}`);
      const square = await p.js(`const b = document.querySelector('#board').getBoundingClientRect(); return Math.abs(b.width - b.height) < 1`); if (!square) small.push(`${w}x${h}: brädet är inte kvadratiskt`);
      await shot(p, `spel-${w}x${h}`);
      // Längsta tipset som finns, i den här storleken.
      await p.js(`document.querySelector('#tip').click(); document.querySelector('#h-text').textContent = 'På kolumnerna 1 och 7 kan 5 bara stå i samma två rader. Därför kan 5 strykas i resten av raderna 3 och 8. De siffrorna är upptagna här.'`);
      const h2 = await p.js(`const b = document.querySelector('#h-next').getBoundingClientRect(), t = document.querySelector('#hint').getBoundingClientRect(), q = document.querySelector('#board').getBoundingClientRect(); return { fits: b.bottom <= innerHeight, covers: t.top < q.bottom - 1 && t.left < q.right - 1 }`);
      if (!h2.fits) small.push(`${w}x${h}: tipsets knapp hamnar utanför`); if (h2.covers) small.push(`${w}x${h}: tipset täcker brädet`);
      await sleep(200); await shot(p, `tips-${w}x${h}`);
      await p.tap('#h-close'); await p.tap('#back'); await until(p, `!document.querySelector('#home').hidden`, 'startsidan');
    }
    must(!wide.length && !small.length, [...wide, ...small].join('\n      '));
    await p.size(390, 844); await p.scheme('dark'); await sleep(80); await shot(p, 'start-mork');
    must(await p.js(`return document.documentElement.dataset.theme === 'dark'`), 'mörkt läge följer inte mobilen');
    await p.tap('[data-level=expert]'); await p.tap('#c40'); await shot(p, 'spel-mork');
    await p.tap('[data-open=menu]'); await sleep(350); await shot(p, 'meny'); await p.tap('#m-settings'); await sleep(350); await shot(p, 'installningar');
    return p;
  },
};

const chrome = await launch();
let bad = 0;
try {
  await Promise.all(Object.entries(tests).map(async ([name, run]) => {
    const t = Date.now();
    try { const p = await run(chrome); must(!p.errors.length, 'fel i konsolen: ' + p.errors.join(' | ')); console.log(`ok   ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`); }
    catch (e) { bad++; console.log(`FEL  ${name}\n      ${e.message}`); }
  }));
} finally { await chrome.close(); for (const s of servers) { s.close(); s.closeAllConnections(); } }
process.exit(bad ? 1 : 0);
