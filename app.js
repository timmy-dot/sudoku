import { LEVELS, ALL, PEERS, ROWS, COLS, BOXES, bit, rowOf, colOf, boxOf, parse, stringify, candidates, conflicts, solve, transform, hintChain, explain } from './engine.js';
import { PUZZLES } from './puzzles.js';

const $ = id => document.getElementById(id);
const NAMES = { latt: 'Lätt', medel: 'Medel', svar: 'Svår', expert: 'Expert' };
const DOTS = { latt: '111101111', medel: '101111010', svar: '100011010', expert: '001000100' };
const KEY = 'sudoku-v1';
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const darkQuery = matchMedia('(prefers-color-scheme: dark)');

// ---------- Sparat läge ----------
const fresh = () => ({ games: {}, stats: {}, used: {}, last: null, open: null, set: { theme: 'auto', errors: true, time: true } });
const isInts = (a, max) => Array.isArray(a) && a.length === 81 && a.every(v => Number.isInteger(v) && v >= 0 && v <= max);
const num = v => (Number.isFinite(v) && v >= 0 ? v : 0);

function cleanGame(g) {
  if (!g || !isInts(g.vals, 9) || !isInts(g.notes, ALL) || !/^\d{81}$/.test(g.puzzle)) return null;
  // Lösningen räknas alltid om ur brickan, den litar vi aldrig på från lagringen.
  const given = parse(g.puzzle), { count, solution } = solve(given, 2);
  if (count !== 1 || given.some((d, i) => d && g.vals[i] !== d)) return null;
  const undo = Array.isArray(g.undo) ? g.undo.filter(m => Array.isArray(m) && m.length && m.every(c => Array.isArray(c) && c.length === 3 && c.every(Number.isInteger) && c[0] >= 0 && c[0] < 81 && c[1] >= 0 && c[1] <= 9 && c[2] >= 0 && c[2] <= ALL)) : [];
  return { puzzle: g.puzzle, given, solution, vals: g.vals, notes: g.notes, undo, time: num(g.time), hints: num(g.hints) };
}
// Texten vi själva senast läste eller skrev. Skiljer den sig från lagringen har ett annat fönster spelat vidare.
let mine = null;
function load() {
  const s = fresh();
  let raw;
  try { mine = localStorage.getItem(KEY); raw = JSON.parse(mine); } catch { return s; }
  if (!raw || typeof raw !== 'object') return s;
  for (const l of LEVELS) {
    const g = cleanGame(raw.games?.[l]);
    if (g) s.games[l] = g;
    const st = raw.stats?.[l];
    if (st) s.stats[l] = { solved: num(st.solved), best: num(st.best) };
    if (Array.isArray(raw.used?.[l])) s.used[l] = raw.used[l].filter(n => Number.isInteger(n) && n < PUZZLES[l].length);
  }
  if (s.games[raw.last]) s.last = raw.last;
  if (s.games[raw.open]) s.open = raw.open;
  if (['auto', 'light', 'dark'].includes(raw.set?.theme)) s.set.theme = raw.set.theme;
  for (const k of ['errors', 'time']) if (typeof raw.set?.[k] === 'boolean') s.set[k] = raw.set[k];
  return s;
}
// En flik och den installerade appen delar lagring på Android. Den som ligger efter tar över det sparade läget
// i stället för att skriva över det.
function sync() {
  let now = null;
  try { now = localStorage.getItem(KEY); } catch {}
  if (now === null || now === mine) return false;
  Object.assign(S, load());
  applyTheme(); drawSettings();
  if (G && S.games[level]) { G = S.games[level]; sel = -1; digit = 0; closeHint(); draw(); }
  else if (G) showHome();
  else if (!$('home').hidden) drawHome();
  return true;
}
let warned = false;
function save() {
  if (sync()) return;
  const games = {};
  for (const [l, g] of Object.entries(S.games)) games[l] = { puzzle: g.puzzle, vals: g.vals, notes: g.notes, undo: g.undo.slice(-300), time: Math.round(g.time), hints: g.hints };
  const text = JSON.stringify({ ...S, games });
  try { localStorage.setItem(KEY, text); mine = text; }
  catch { if (!warned) { warned = true; toast('Det går inte att spara här. Är det en privat flik?'); } }
}

const S = load();
let level = null, G = null;      // nivån och brickan som är öppen
let sel = -1, digit = 0;         // vald ruta, eller en siffra att lysa upp när ingen ruta är vald
let noting = false, paused = false, hint = null, tickAt = 0;

// ---------- Små hjälpare ----------
const clock = s => { s = Math.floor(s); const h = (s / 3600) | 0, m = ((s / 60) | 0) % 60, p = n => String(n).padStart(2, '0'); return (h ? h + ':' : '') + p(m) + ':' + p(s % 60); };
const progress = g => { let all = 0, done = 0; for (let i = 0; i < 81; i++) if (!g.given[i]) { all++; if (g.vals[i]) done++; } return done / all; };
const touched = g => g.vals.some((v, i) => v && !g.given[i]) || g.notes.some(Boolean);
let toastTimer;
function toast(text) { const t = $('toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 2600); }

function applyTheme() {
  const dark = S.set.theme === 'dark' || (S.set.theme === 'auto' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').content = dark ? '#0c0f16' : '#f4f5f8';
}

const SWITCHES = [['s-errors', 'errors'], ['s-time', 'time']];
function drawSettings() {
  document.querySelectorAll('input[name=theme]').forEach(r => { r.checked = r.value === S.set.theme; });
  for (const [id, k] of SWITCHES) $(id).checked = S.set[k];
}

// ---------- Bygg brädet en gång ----------
const cells = [];
BOXES.forEach(box => {
  const b = document.createElement('div');
  b.className = 'box';
  b.setAttribute('role', 'presentation');
  for (const i of box) {
    const c = document.createElement('div');
    c.className = 'cell'; c.id = 'c' + i; c.dataset.i = i;
    c.setAttribute('role', 'gridcell');
    cells[i] = c; b.append(c);
  }
  $('board').append(b);
});
const keys = [];
for (let d = 1; d <= 9; d++) {
  const k = document.createElement('button');
  k.className = 'key'; k.innerHTML = `<b>${d}</b><small></small>`;
  k.addEventListener('click', () => press(d));
  keys[d] = k; $('pad').append(k);
}

// ---------- Rita ----------
function drawNotes(i, mask, active, strike = 0) {
  let h = '<span class="notes">';
  for (let d = 1; d <= 9; d++) {
    const on = mask & bit(d), cut = strike & bit(d);
    h += on ? `<i class="${cut ? 'strike' : hint ? 'keep' : d === active ? 'hl' : ''}">${d}</i>` : '<i></i>';
  }
  return h + '</span>';
}
function draw() {
  if (!G) return;
  const active = sel >= 0 ? G.vals[sel] : digit;
  const clash = conflicts(G.vals);
  // Anteckningar stryks aldrig ur minnet när en siffra skrivs, de döljs så länge siffran finns i raden, kolumnen
  // eller boxen. Då kommer de tillbaka av sig själva om siffran var fel och tas bort.
  const free = candidates(G.vals);
  const step = hint?.steps?.[hint.k];
  const marks = step ? hintMarks(step) : null;
  $('board').classList.toggle('hinting', !!marks);
  const left = new Array(10).fill(9);
  for (let i = 0; i < 81; i++) {
    const v = G.vals[i], c = cells[i];
    if (v) left[v]--;
    const wrong = v && !G.given[i] && (S.set.errors || hint?.wrong ? v !== G.solution[i] : clash.has(i));
    let cls = 'cell' + (v && !G.given[i] ? ' user' : '');
    if (marks) cls += marks.cells.has(i) ? ' h-cell' : marks.unit.has(i) ? ' h-unit' : '';
    else if (i === sel) cls += ' sel';
    else if (v && v === active) cls += ' same';
    else if (sel >= 0 && PEERS[sel].includes(i)) cls += ' peer';
    if (wrong) cls += ' bad';
    if (c.className !== cls) c.className = cls;
    const html = v ? `<b>${v}</b>`
      : marks?.place?.i === i ? `<b class="ghost">${marks.place.d}</b>`
      : marks ? (marks.show[i] ? drawNotes(i, marks.show[i], 0, marks.strike[i]) : '')
      : G.notes[i] & free[i] ? drawNotes(i, G.notes[i] & free[i], active) : '';
    if (c._h !== html) { c._h = html; c.innerHTML = html; }
    const label = `Rad ${rowOf(i) + 1}, kolumn ${colOf(i) + 1}, ${v ? v + (G.given[i] ? ', given' : wrong ? ', fel' : '') : 'tom'}`;
    if (c._l !== label) { c._l = label; c.setAttribute('aria-label', label); }
    c.setAttribute('aria-selected', i === sel);
  }
  if (sel >= 0) $('board').setAttribute('aria-activedescendant', 'c' + sel); else $('board').removeAttribute('aria-activedescendant');
  for (let d = 1; d <= 9; d++) {
    const n = Math.max(0, left[d]);
    keys[d].classList.toggle('done', n === 0);
    keys[d].lastChild.textContent = n || '';
    keys[d].setAttribute('aria-label', `${d}, ${n} kvar`);
  }
  $('undo').disabled = !G.undo.length;
  $('note').setAttribute('aria-pressed', noting);
  $('pad').classList.toggle('noting', noting);
  $('board').classList.toggle('is-paused', paused);
  $('paused').hidden = !paused;
  $('pause').firstElementChild.firstElementChild.setAttribute('href', paused ? '#i-play' : '#i-pause');
  $('pause').setAttribute('aria-label', paused ? 'Fortsätt' : 'Pausa');
  drawTime();
}
function drawTime() { $('g-time').textContent = S.set.time ? clock(G.time) : ''; }

function drawHome() {
  const g = S.last && S.games[S.last];
  $('resume').hidden = !g;
  if (g) {
    const p = Math.round(progress(g) * 100);
    $('resume-sub').textContent = `${NAMES[S.last]}, ${p} % klart` + (S.set.time ? `, ${clock(g.time)}` : '');
    $('resume-bar').style.width = p + '%';
    $('mini').innerHTML = g.vals.map((v, i) => `<i class="${g.given[i] ? 'g' : v ? 'u' : ''}"></i>`).join('');
  }
  $('levels').innerHTML = LEVELS.map(l => {
    const st = S.stats[l], open = S.games[l];
    const parts = [];
    if (open) parts.push(`Påbörjad, ${Math.round(progress(open) * 100)} %`);
    if (st?.solved) parts.push(`${st.solved} ${st.solved === 1 ? 'löst' : 'lösta'}`);
    if (st?.best && S.set.time) parts.push(`bäst ${clock(st.best)}`);
    return `<button class="level" data-level="${l}"><span class="dots" aria-hidden="true">${[...DOTS[l]].map(x => `<i class="${x === '1' ? 'on' : ''}"></i>`).join('')}</span>
      <span class="name">${NAMES[l]}${parts.length ? `<span class="sub">${parts.join(', ')}</span>` : ''}</span><svg class="chev" aria-hidden="true"><use href="#i-next"/></svg></button>`;
  }).join('');
}

// ---------- Brickor ----------
function newGame(l) {
  const bank = PUZZLES[l];
  let used = S.used[l] || [];
  if (used.length >= bank.length) used = [];
  const seen = new Set(used), free = bank.map((_, n) => n).filter(n => !seen.has(n));
  const n = free[Math.floor(Math.random() * free.length)];
  S.used[l] = [...used, n];
  const given = transform(parse(bank[n]));
  S.games[l] = { puzzle: stringify(given), given, solution: solve(given, 1).solution, vals: given.slice(), notes: new Array(81).fill(0), undo: [], time: 0, hints: 0 };
}
function openGame(l, push = true) {
  if (!S.games[l]) newGame(l);
  level = l; G = S.games[l]; S.last = S.open = l;
  sel = -1; digit = 0; noting = false; paused = false; hint = null; tickAt = performance.now();
  $('hint').hidden = true;
  $('g-level').textContent = NAMES[l];
  $('home').hidden = true; $('game').hidden = false;
  scrollTo(0, 0);
  if (push) history.pushState({ game: true }, '');
  draw(); save();
}
function showHome() {
  tick();
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  G = null; level = null; S.open = null; hint = null;
  $('game').hidden = true; $('home').hidden = false;
  scrollTo(0, 0);
  drawHome(); save();
}
const goHome = () => (history.state?.game ? history.back() : showHome());
addEventListener('popstate', e => {
  if (e.state?.game && S.last && S.games[S.last]) openGame(S.last, false);
  else if (!$('game').hidden) showHome();
});

// ---------- Drag ----------
// Varje drag är en lista [ruta, värde före, anteckningar före], så att ångra alltid återställer exakt.
function change(edits) {
  const move = [];
  for (const [i, v, n] of edits) {
    if (G.given[i] || (G.vals[i] === v && G.notes[i] === n)) continue;
    move.push([i, G.vals[i], G.notes[i]]);
    G.vals[i] = v; G.notes[i] = n;
  }
  if (move.length) G.undo.push(move);
  return move.length > 0;
}
function put(i, d) {
  change([[i, d, G.notes[i]]]);
  pop(i);
  finish(i);
}
function press(d) {
  if (!G || paused) return;
  closeHint();
  if (sel < 0 || G.given[sel]) { sel = -1; digit = digit === d ? 0 : d; draw(); return; }
  if (noting) {
    if (G.vals[sel]) { shake(sel); return; }
    if (!(candidates(G.vals)[sel] & bit(d))) { toast(`${d} finns redan i samma rad, kolumn eller box.`); return; }
    change([[sel, 0, G.notes[sel] ^ bit(d)]]);
  } else if (G.vals[sel] === d) change([[sel, 0, G.notes[sel]]]);
  else { put(sel, d); if (!G) return; }
  draw(); save();
}
function erase() {
  if (!G || paused) return;
  closeHint();
  // Första trycket tar siffran, nästa tar anteckningarna.
  if (sel >= 0 && !G.given[sel]) change([[sel, 0, G.vals[sel] ? G.notes[sel] : 0]]);
  draw(); save();
}
function undo() {
  if (!G || paused) return;
  closeHint();
  const move = G.undo.pop();
  if (!move) return;
  for (const [i, v, n] of move) if (!G.given[i]) { G.vals[i] = v; G.notes[i] = n; }
  sel = move[0][0]; digit = 0;
  draw(); save();
}
function finish(i) {
  draw();
  if (G.vals[i] !== G.solution[i]) {
    if (!G.vals.includes(0)) toast('Alla rutor är ifyllda, men något stämmer inte. Tryck på Tips.');
    return;
  }
  if (G.vals.every((v, k) => v === G.solution[k])) return win(i);
  if (!G.vals.includes(0)) return toast('Alla rutor är ifyllda, men något stämmer inte. Tryck på Tips.');
  const done = [ROWS[rowOf(i)], COLS[colOf(i)], BOXES[boxOf(i)]].filter(u => u.every(k => G.vals[k] === G.solution[k])).flat();
  if (done.length) wave([...new Set(done)], i, 26);
}

// ---------- Rörelse ----------
function pop(i) { requestAnimationFrame(() => { if (!calm.matches) cells[i].firstElementChild?.animate([{ transform: 'scale(.7)', opacity: .4 }, { transform: 'scale(1)', opacity: 1 }], { duration: 140, easing: 'cubic-bezier(.23,1,.32,1)' }); }); }
function shake(i) { if (!calm.matches) cells[i].firstElementChild?.animate([0, -4, 4, -2, 0].map(x => ({ transform: `translateX(${x}px)` })), { duration: 220 }); }
function wave(list, from, gap) {
  const css = getComputedStyle(document.documentElement), tint = css.getPropertyValue('--sel').trim();
  let longest = 0;
  for (const i of list) {
    const delay = Math.hypot(rowOf(i) - rowOf(from), colOf(i) - colOf(from)) * gap;
    longest = Math.max(longest, delay);
    const base = getComputedStyle(cells[i]).backgroundColor;
    cells[i].animate([{ backgroundColor: base }, { backgroundColor: tint, offset: .35 }, { backgroundColor: base }], { duration: 480, delay, easing: 'ease-out' });
    if (!calm.matches) cells[i].firstElementChild?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.22)', offset: .35 }, { transform: 'scale(1)' }], { duration: 480, delay, easing: 'ease-out' });
  }
  return longest + 480;
}
function win(i) {
  tick();
  const l = level, g = G, st = S.stats[l] || (S.stats[l] = { solved: 0, best: 0 });
  // Bästa tid räknas bara utan tips, annars går den att klicka fram.
  const record = !g.hints && (!st.best || g.time < st.best);
  st.solved++;
  if (record) st.best = Math.max(1, Math.floor(g.time));
  delete S.games[l];
  if (S.last === l) S.last = LEVELS.find(x => S.games[x]) || null;
  S.open = null;
  save();
  sel = -1; digit = 0; draw();
  G = null; // inga fler drag på en löst bricka
  const parts = [NAMES[l]];
  if (S.set.time) parts.push(clock(g.time));
  if (g.hints) parts.push(`${g.hints} tips`);
  $('w-text').textContent = parts.join(', ') + (record && S.set.time && st.solved > 1 ? '. Nytt rekord!' : '');
  $('w-again').textContent = `Spela ett till, ${NAMES[l].toLowerCase()}`;
  const wait = wave(ROWS.flat(), i, 55);
  setTimeout(() => { if (level === l && !G && !$('game').hidden) $('win').showModal(); }, wait);
}

// ---------- Tips ----------
function hintMarks(step) {
  const show = new Array(81).fill(0), strike = new Array(81).fill(0), unit = new Set();
  const add = list => list.forEach(i => unit.add(i));
  if (step.unit) add(step.unit.cells);
  if (step.box !== undefined) add(BOXES[step.box]);
  if (step.line && step.line.n !== undefined) add((step.line.type === 'rad' ? ROWS : COLS)[step.line.n]);
  if (step.lines) step.lines.forEach(n => add((step.line.type === 'rad' ? ROWS : COLS)[n]));
  if (step.tech === 'endaSiffran') add(PEERS[step.place.i]);
  if (!step.place) {
    const cand = hint.cands[hint.k];
    for (const i of step.cells) show[i] = cand[i] & (step.tech === 'xyWing' || step.tech.startsWith('dol') ? ALL : step.digits.reduce((m, d) => m | bit(d), 0));
    for (const [i, d] of step.elim) { show[i] |= bit(d); strike[i] |= bit(d); }
  }
  return { show, strike, unit, cells: new Set(step.cells), place: step.place };
}
function openHint() {
  if (!G || paused) return;
  const wrong = G.vals.map((v, i) => i).filter(i => G.vals[i] && G.vals[i] !== G.solution[i]);
  G.hints++;
  if (wrong.length) hint = { wrong };
  else {
    let steps = hintChain(G.vals);
    if (!steps) { const i = G.vals.indexOf(0); steps = [{ tech: 'endaSiffran', place: { i, d: G.solution[i] }, cells: [i], digits: [G.solution[i]] }]; }
    const cand = candidates(G.vals), cands = [];
    for (const st of steps) { cands.push(cand.slice()); if (st.elim) for (const [i, d] of st.elim) cand[i] &= ~bit(d); }
    hint = { steps, cands, k: 0 };
  }
  sel = -1; digit = 0;
  drawHint(); draw(); save();
}
function drawHint() {
  $('hint').hidden = !hint;
  if (!hint) return;
  if (hint.wrong) {
    const n = hint.wrong.length;
    $('h-title').textContent = 'Något stämmer inte';
    $('h-count').textContent = '';
    $('h-text').textContent = n === 1 ? 'En siffra är fel. Den är markerad i rött.' : `${n} siffror är fel. De är markerade i rött.`;
    $('h-next').textContent = n === 1 ? 'Ta bort den' : 'Ta bort dem';
    return;
  }
  const step = hint.steps[hint.k], e = explain(step), n = hint.steps.length;
  $('h-title').textContent = e.title;
  $('h-count').textContent = n > 1 ? `Steg ${hint.k + 1} av ${n}` : '';
  $('h-text').textContent = e.text;
  $('h-next').textContent = step.place ? `Fyll i ${step.place.d}` : 'Nästa';
}
function closeHint() { if (hint) { hint = null; drawHint(); } }
function nextHint() {
  if (!G || !hint) return;
  if (hint.wrong) { change(hint.wrong.map(i => [i, 0, G.notes[i]])); closeHint(); draw(); save(); return; }
  const step = hint.steps[hint.k];
  if (!step.place) { hint.k++; drawHint(); draw(); return; }
  closeHint();
  sel = step.place.i;
  put(sel, step.place.d);
  if (G) { draw(); save(); }
}

// ---------- Klocka och paus ----------
function tick() {
  const now = performance.now();
  // Mer än två sekunder mellan slagen betyder att mobilen sovit, den tiden räknas inte.
  if (G && !paused && !document.hidden) G.time += Math.min(2, (now - tickAt) / 1000);
  tickAt = now;
}
let beats = 0;
setInterval(() => { if (!G) return; tick(); drawTime(); if (!document.hidden && ++beats % 10 === 0) save(); }, 1000);
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (G) save(); } else { tickAt = performance.now(); sync(); checkOffline(); } });
addEventListener('storage', e => { if (e.key === KEY) sync(); });
addEventListener('pageshow', e => { if (e.persisted) sync(); });
addEventListener('pagehide', () => { if (G) { tick(); save(); } });
function togglePause() { if (!G) return; tick(); paused = !paused; closeHint(); draw(); save(); }

// ---------- Kopplingar ----------
$('levels').addEventListener('click', e => { const b = e.target.closest('[data-level]'); if (b) openGame(b.dataset.level); });
$('resume').addEventListener('click', () => S.last && openGame(S.last));
$('board').addEventListener('pointerdown', e => {
  const c = e.target.closest('.cell');
  if (!c || !G || paused || (e.pointerType === 'mouse' && e.button)) return;
  closeHint();
  const i = +c.dataset.i;
  sel = sel === i ? -1 : i; digit = 0;
  draw();
});
$('back').addEventListener('click', goHome);
$('pause').addEventListener('click', togglePause);
$('paused').addEventListener('click', togglePause);
$('undo').addEventListener('click', undo);
$('erase').addEventListener('click', erase);
$('note').addEventListener('click', () => { if (paused) return; closeHint(); noting = !noting; draw(); });
$('tip').addEventListener('click', openHint);
$('h-close').addEventListener('click', () => { closeHint(); draw(); });
$('h-next').addEventListener('click', nextHint);

addEventListener('keydown', e => {
  if (!G || document.querySelector('dialog[open]') || e.metaKey || e.ctrlKey || e.altKey) return;
  const step = { ArrowUp: -9, ArrowDown: 9, ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (/^[1-9]$/.test(e.key)) press(+e.key);
  else if (step && !paused) { closeHint(); sel = sel < 0 ? 40 : (sel + step + 81) % 81; digit = 0; draw(); }
  else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') erase();
  else if (e.key === 'n' || e.key === 'a') $('note').click();
  else if (e.key === 'u' || e.key === 'z') undo();
  else return;
  e.preventDefault();
});

document.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => { if ($(b.dataset.open).open) return; resetSure(); $(b.dataset.open).showModal(); }));
document.querySelectorAll('dialog').forEach(d => {
  d.addEventListener('click', e => { if (d.id !== 'win' && (e.target === d || e.target.closest('[data-close]'))) d.close(); });
});
// Det som inte går att ångra kräver två tryck.
const resetSure = () => document.querySelectorAll('[data-sure]').forEach(b => { b.classList.remove('sure'); b.textContent = b.dataset.label; });
const sure = (b, run) => b.addEventListener('click', () => {
  if (!G) return;
  if (touched(G) && !b.classList.contains('sure')) { resetSure(); b.classList.add('sure'); b.textContent = b.dataset.sure; return; }
  $('menu').close(); run();
});
sure($('m-restart'), () => { closeHint(); G.vals = G.given.slice(); G.notes = new Array(81).fill(0); G.undo = []; G.time = 0; G.hints = 0; sel = -1; digit = 0; paused = false; draw(); save(); });
sure($('m-new'), () => { delete S.games[level]; openGame(level, false); });
$('m-notes').addEventListener('click', () => {
  $('menu').close();
  if (!G || paused) return;
  closeHint();
  // Alla nio överallt räcker: det som inte är möjligt döljs när brädet ritas.
  change(G.vals.map((v, i) => [i, v, ALL]));
  draw(); save();
});
$('m-settings').addEventListener('click', () => { $('menu').close(); $('settings').showModal(); });
document.querySelectorAll('input[name=theme]').forEach(r => { r.addEventListener('change', () => { S.set.theme = r.value; applyTheme(); save(); }); });
for (const [id, k] of SWITCHES) {
  $(id).addEventListener('change', () => { S.set[k] = $(id).checked; save(); if (G) draw(); else drawHome(); });
}
darkQuery.addEventListener('change', applyTheme);
$('w-again').addEventListener('click', () => { const l = level; $('win').close(); openGame(l, false); });
$('w-home').addEventListener('click', () => { $('win').close(); goHome(); });
$('win').addEventListener('cancel', e => { e.preventDefault(); $('win').close(); goHome(); });

// ---------- Offline ----------
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isApple = 'standalone' in navigator && navigator.maxTouchPoints > 1;
let installEvent = null, offline = 'wait';
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; drawOffline(); });
addEventListener('appinstalled', () => { installEvent = null; drawOffline(); });

function drawOffline() {
  const box = $('offline');
  document.documentElement.dataset.offline = offline;
  if (offline === 'none') { box.innerHTML = '<div class="warn">Den här webbläsaren kan inte spara spelet för flygplansläge. Öppna länken i Safari eller Chrome.</div>'; return; }
  if (offline === 'fail') {
    box.innerHTML = '<div class="warn">Spelet kunde inte sparas i mobilen. Kontrollera nätet. <button id="o-retry">Försök igen</button></div>';
    $('o-retry').addEventListener('click', () => { offline = 'wait'; drawOffline(); startOffline(); });
    return;
  }
  if (offline === 'wait') { box.innerHTML = '<p class="wait">Sparar spelet i mobilen…</p>'; return; }
  if (standalone()) { box.innerHTML = '<div class="ready"><svg aria-hidden="true"><use href="#i-plane"/></svg><span>Klar för flygplansläge</span></div>'; return; }
  const add = isApple
    ? '<li>Tryck på Dela i Safari (kan ligga under ···) och välj Lägg till på hemskärmen.</li>'
    : installEvent ? '<li>Tryck på Installera här nedanför.</li>'
    : '<li>Öppna webbläsarens meny och välj Installera eller Lägg till på startskärmen.</li>';
  box.innerHTML = `<div class="card install"><h2>Gör klart före flyget</h2><ol>${add}<li>Öppna Sudoku från ${isApple ? 'hemskärmen' : 'startskärmen'} en gång medan du har nät.</li><li>När det står Klar för flygplansläge är du redo.</li></ol>${installEvent ? '<button class="btn wide" id="o-install">Installera</button>' : ''}</div>`;
  $('o-install')?.addEventListener('click', () => { installEvent?.prompt(); });
}
const askWorker = worker => new Promise(done => {
  const ch = new MessageChannel();
  ch.port1.onmessage = e => done(!!e.data.ready);
  setTimeout(() => done(false), 20000);
  worker.postMessage('status', [ch.port2]);
});
// Säger bara "klar" när service workern har svarat att varje fil ligger sparad.
async function checkOffline() {
  const reg = await navigator.serviceWorker?.getRegistration();
  if (!reg?.active) return;
  offline = (await askWorker(reg.active)) ? 'ready' : 'fail';
  drawOffline();
}
async function startOffline() {
  if (!('serviceWorker' in navigator)) { offline = 'none'; drawOffline(); return; }
  try {
    const reg = await navigator.serviceWorker.register('sw.js');
    const first = reg.installing;
    if (!reg.active && first) await new Promise((ok, no) => first.addEventListener('statechange', () => { if (first.state === 'activated') ok(); if (first.state === 'redundant') no(new Error('avbruten')); }));
    await checkOffline();
    navigator.storage?.persist?.().catch(() => {});
  } catch {
    // Utan nät går registreringen inte att förnya, men spelet kan ändå redan vara sparat.
    offline = 'fail';
    await checkOffline().catch(() => {});
    drawOffline();
  }
}

// ---------- Start ----------
applyTheme();
drawSettings();
drawOffline();
drawHome();
history.replaceState({}, '');
if (S.open) openGame(S.open);
startOffline();
