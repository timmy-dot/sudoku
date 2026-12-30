// Sudokumotorn: ren logik utan DOM. Delas av appen, generatorn och testerna.
// Bräde = array med 81 tal, 0 är tom ruta. Kandidater = bitmask, bit d-1 för siffran d.

export const LEVELS = ['latt', 'medel', 'svar', 'expert'];
export const ALL = 0x1ff;
export const bit = d => 1 << (d - 1);
export const rowOf = i => (i / 9) | 0;
export const colOf = i => i % 9;
export const boxOf = i => ((i / 27) | 0) * 3 + (((i % 9) / 3) | 0);
export const popcount = m => { let n = 0; while (m) { m &= m - 1; n++; } return n; };
export const digitsOf = m => { const out = []; for (let d = 1; d <= 9; d++) if (m & bit(d)) out.push(d); return out; };

const range = n => Array.from({ length: n }, (_, i) => i);
export const ROWS = range(9).map(r => range(9).map(c => r * 9 + c));
export const COLS = range(9).map(c => range(9).map(r => r * 9 + c));
export const BOXES = range(9).map(b => range(9).map(k => (((b / 3) | 0) * 3 + ((k / 3) | 0)) * 9 + (b % 3) * 3 + (k % 3)));
// Ordningen avgör vilket tips som väljs först: boxar är lättast att se för en människa.
export const UNITS = [
  ...BOXES.map((cells, n) => ({ type: 'box', n, cells })),
  ...ROWS.map((cells, n) => ({ type: 'rad', n, cells })),
  ...COLS.map((cells, n) => ({ type: 'kolumn', n, cells })),
];
export const PEERS = range(81).map(i =>
  [...new Set([...ROWS[rowOf(i)], ...COLS[colOf(i)], ...BOXES[boxOf(i)]])].filter(j => j !== i));

export const parse = s => Array.from(s, ch => (ch >= '1' && ch <= '9' ? +ch : 0));
export const stringify = g => g.join('');

export function candidates(grid) {
  const c = new Array(81).fill(0);
  for (let i = 0; i < 81; i++) {
    if (grid[i]) continue;
    let m = ALL;
    for (const p of PEERS[i]) if (grid[p]) m &= ~bit(grid[p]);
    c[i] = m;
  }
  return c;
}

// Rutor vars siffra redan finns i samma rad, kolumn eller box.
export function conflicts(grid) {
  const bad = new Set();
  for (let i = 0; i < 81; i++) {
    if (!grid[i]) continue;
    for (const p of PEERS[i]) if (grid[p] === grid[i]) { bad.add(i); break; }
  }
  return bad;
}

// Räknar lösningar upp till limit. rng ger slumpad ordning när ett fullt bräde ska skapas.
export function solve(grid, limit = 2, rng = null) {
  if (conflicts(grid).size) return { count: 0, solution: null };
  const g = grid.slice();
  const row = new Array(9).fill(0), col = new Array(9).fill(0), box = new Array(9).fill(0);
  const empty = [];
  for (let i = 0; i < 81; i++) {
    if (g[i]) { const b = bit(g[i]); row[rowOf(i)] |= b; col[colOf(i)] |= b; box[boxOf(i)] |= b; }
    else empty.push(i);
  }
  let count = 0, solution = null;
  const go = k => {
    if (k === empty.length) { count++; if (!solution) solution = g.slice(); return count >= limit; }
    let best = -1, bestMask = 0, bestN = 10;
    for (let e = k; e < empty.length; e++) {
      const i = empty[e];
      const m = ALL & ~(row[rowOf(i)] | col[colOf(i)] | box[boxOf(i)]);
      const n = popcount(m);
      if (n < bestN) { best = e; bestMask = m; bestN = n; if (n <= 1) break; }
    }
    if (bestN === 0) return false;
    const i = empty[best];
    empty[best] = empty[k]; empty[k] = i;
    const ds = digitsOf(bestMask);
    if (rng) shuffle(ds, rng);
    const r = rowOf(i), c = colOf(i), b = boxOf(i);
    for (const d of ds) {
      const m = bit(d);
      g[i] = d; row[r] |= m; col[c] |= m; box[b] |= m;
      if (go(k + 1)) return true;
      g[i] = 0; row[r] &= ~m; col[c] &= ~m; box[b] &= ~m;
    }
    empty[k] = empty[best]; empty[best] = i;
    return false;
  };
  go(0);
  return { count, solution };
}

export function shuffle(a, rng = Math.random) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------- Logiska steg ----------
// Varje teknik är en generator som ger ALLA steg den ser i läget {grid, cand}.
// Ett steg har antingen place: {i, d} eller elim: [[i, d], ...].

function* hiddenSingles(s, types) {
  for (const u of UNITS) {
    if (!types.includes(u.type)) continue;
    for (let d = 1; d <= 9; d++) {
      let at = -1, n = 0;
      for (const i of u.cells) if (s.cand[i] & bit(d)) { at = i; if (++n > 1) break; }
      if (n === 1) yield { tech: 'endaPlatsen', unit: u, place: { i: at, d }, cells: [at], digits: [d] };
    }
  }
}

function* nakedSingles(s) {
  for (let i = 0; i < 81; i++) {
    if (popcount(s.cand[i]) === 1) {
      const d = digitsOf(s.cand[i])[0];
      yield { tech: 'endaSiffran', place: { i, d }, cells: [i], digits: [d] };
    }
  }
}

const elimFrom = (s, cells, mask, keep) => {
  const out = [];
  for (const i of cells) {
    if (keep.includes(i)) continue;
    for (const d of digitsOf(s.cand[i] & mask)) out.push([i, d]);
  }
  return out;
};

function* locked(s) {
  for (let b = 0; b < 9; b++) for (let d = 1; d <= 9; d++) {
    const at = BOXES[b].filter(i => s.cand[i] & bit(d));
    if (at.length < 2) continue;
    for (const [type, of, units] of [['rad', rowOf, ROWS], ['kolumn', colOf, COLS]]) {
      const n = of(at[0]);
      if (at.every(i => of(i) === n)) {
        const elim = elimFrom(s, units[n], bit(d), at);
        if (elim.length) yield { tech: 'lastILinje', box: b, line: { type, n }, cells: at, digits: [d], elim };
      }
    }
  }
  for (const [type, units] of [['rad', ROWS], ['kolumn', COLS]]) for (let n = 0; n < 9; n++) for (let d = 1; d <= 9; d++) {
    const at = units[n].filter(i => s.cand[i] & bit(d));
    if (at.length < 2) continue;
    const b = boxOf(at[0]);
    if (at.every(i => boxOf(i) === b)) {
      const elim = elimFrom(s, BOXES[b], bit(d), at);
      if (elim.length) yield { tech: 'lastIBox', box: b, line: { type, n }, cells: at, digits: [d], elim };
    }
  }
}

function* combos(a, k, from = 0) {
  if (k === 0) { yield []; return; }
  for (let i = from; i <= a.length - k; i++) for (const rest of combos(a, k - 1, i + 1)) yield [a[i], ...rest];
}

function* nakedSubsets(s, size) {
  for (const u of UNITS) {
    const open = u.cells.filter(i => s.cand[i] && popcount(s.cand[i]) <= size);
    for (const cells of combos(open, size)) {
      const mask = cells.reduce((m, i) => m | s.cand[i], 0);
      if (popcount(mask) !== size) continue;
      const elim = elimFrom(s, u.cells, mask, cells);
      if (elim.length) yield { tech: size === 2 ? 'par' : 'trippel', unit: u, cells, digits: digitsOf(mask), elim };
    }
  }
}

function* hiddenSubsets(s, size) {
  for (const u of UNITS) {
    const places = {};
    const open = [];
    for (let d = 1; d <= 9; d++) {
      const at = u.cells.filter(i => s.cand[i] & bit(d));
      if (at.length >= 1 && at.length <= size) { places[d] = at; open.push(d); }
    }
    for (const ds of combos(open, size)) {
      const cells = [...new Set(ds.flatMap(d => places[d]))];
      if (cells.length !== size) continue;
      const mask = ds.reduce((m, d) => m | bit(d), 0);
      const elim = elimFrom(s, cells, ALL & ~mask, []);
      if (elim.length) yield { tech: size === 2 ? 'doltPar' : 'doldTrippel', unit: u, cells, digits: ds, elim };
    }
  }
}

function* xWing(s) {
  for (const [type, units, crossOf, cross] of [['rad', ROWS, colOf, COLS], ['kolumn', COLS, rowOf, ROWS]]) {
    for (let d = 1; d <= 9; d++) {
      const lines = [];
      for (let n = 0; n < 9; n++) {
        const at = units[n].filter(i => s.cand[i] & bit(d));
        if (at.length === 2) lines.push({ n, at });
      }
      for (const [a, b] of combos(lines, 2)) {
        const x = a.at.map(crossOf), y = b.at.map(crossOf);
        if (x[0] !== y[0] || x[1] !== y[1]) continue;
        const cells = [...a.at, ...b.at];
        const elim = x.flatMap(k => elimFrom(s, cross[k], bit(d), cells));
        if (elim.length) yield { tech: 'xWing', line: { type }, lines: [a.n, b.n], cross: x, cells, digits: [d], elim };
      }
    }
  }
}

function* xyWing(s) {
  for (let p = 0; p < 81; p++) {
    if (popcount(s.cand[p]) !== 2) continue;
    const near = PEERS[p].filter(i => popcount(s.cand[i]) === 2 && popcount(s.cand[i] & s.cand[p]) === 1);
    for (const [a, b] of combos(near, 2)) {
      if ((s.cand[a] & s.cand[p]) === (s.cand[b] & s.cand[p])) continue;
      const z = s.cand[a] & s.cand[b] & ~s.cand[p];
      if (popcount(z) !== 1) continue;
      const seen = PEERS[a].filter(i => i !== p && PEERS[b].includes(i));
      const elim = elimFrom(s, seen, z, [a, b, p]);
      if (elim.length) yield { tech: 'xyWing', pivot: p, cells: [p, a, b], digits: digitsOf(z), elim };
    }
  }
}

// Ordnade från lättast till svårast. tier 0 = lätt ... 3 = expert.
const TECHNIQUES = [
  { tier: 0, run: s => hiddenSingles(s, ['box']) },
  { tier: 1, run: s => hiddenSingles(s, ['rad', 'kolumn']) },
  { tier: 1, run: nakedSingles },
  { tier: 2, run: locked },
  { tier: 2, run: s => nakedSubsets(s, 2) },
  { tier: 2, run: s => hiddenSubsets(s, 2) },
  { tier: 3, run: s => nakedSubsets(s, 3) },
  { tier: 3, run: s => hiddenSubsets(s, 3) },
  { tier: 3, run: xWing },
  { tier: 3, run: xyWing },
];

export function nextStep(s, maxTier = 3) {
  for (const t of TECHNIQUES) {
    if (t.tier > maxTier) break;
    const first = t.run(s).next();
    if (!first.done) return { ...first.value, tier: t.tier };
  }
  return null;
}

export function apply(s, step) {
  if (step.place) {
    const { i, d } = step.place;
    s.grid[i] = d;
    s.cand[i] = 0;
    for (const p of PEERS[i]) s.cand[p] &= ~bit(d);
  } else for (const [i, d] of step.elim) s.cand[i] &= ~bit(d);
}

// Svårighet = den svåraste teknik som krävs. null = går inte att lösa med våra tekniker (kräver gissning).
export function grade(grid, maxTier = 3) {
  const s = { grid: grid.slice(), cand: candidates(grid) };
  let tier = 0;
  while (s.grid.includes(0)) {
    const step = nextStep(s, maxTier);
    if (!step) return null;
    tier = Math.max(tier, step.tier);
    apply(s, step);
  }
  return tier;
}

// ---------- Tips ----------
const keyOf = st => [st.tech, st.cells.join(), st.digits.join(), st.unit ? st.unit.type + st.unit.n : '', st.line ? st.line.type + st.line.n : ''].join('|');
const findSame = (s, step) => {
  const key = keyOf(step);
  for (const t of TECHNIQUES) if (t.tier === step.tier) for (const st of t.run(s)) if (keyOf(st) === key) return { ...st, tier: t.tier };
  return null;
};

// Stegen fram till nästa siffra som går att fylla i: noll eller flera strykningar, sist en placering.
// Strykningar som inte behövs för just den siffran tas bort, så att förklaringen blir så kort som möjligt.
export function hintChain(grid) {
  const start = () => ({ grid: grid.slice(), cand: candidates(grid) });
  const s = start();
  const chain = [];
  for (;;) {
    const step = nextStep(s);
    if (!step) return null;
    chain.push(step);
    if (step.place) break;
    apply(s, step);
  }
  const replay = steps => {
    const r = start(), out = [];
    for (const st of steps) {
      const same = findSame(r, st);
      if (!same) return null;
      out.push(same);
      if (!same.place) apply(r, same);
    }
    return out;
  };
  let best = chain;
  for (let k = best.length - 2; k >= 0; k--) {
    const shorter = replay(best.filter((_, j) => j !== k));
    if (shorter) best = shorter;
  }
  return best;
}

const lista = a => (a.length < 2 ? String(a[0]) : a.slice(0, -1).join(', ') + ' och ' + a[a.length - 1]);
const enhet = u => (u.type === 'box' ? 'den markerade boxen' : `${u.type} ${u.n + 1}`);

export function explain(step) {
  const d = step.digits;
  switch (step.tech) {
    case 'endaPlatsen': return { title: 'Enda platsen', text: `I ${enhet(step.unit)} finns bara en ruta där ${d[0]} får plats.` };
    case 'endaSiffran': return { title: 'Enda siffran', text: `Alla andra siffror är uteslutna i den här rutan. Bara ${d[0]} återstår.` };
    case 'lastILinje': return { title: 'Låst siffra', text: `I boxen kan ${d[0]} bara stå på ${step.line.type} ${step.line.n + 1}. Därför kan ${d[0]} strykas på resten av ${step.line.type === 'rad' ? 'raden' : 'kolumnen'}.` };
    case 'lastIBox': return { title: 'Låst siffra', text: `På ${step.line.type} ${step.line.n + 1} kan ${d[0]} bara stå i den här boxen. Därför kan ${d[0]} strykas i resten av boxen.` };
    case 'par': return { title: 'Par', text: `Två rutor i ${enhet(step.unit)} kan bara vara ${lista(d)}. De siffrorna är upptagna och kan strykas i de andra rutorna.` };
    case 'trippel': return { title: 'Trippel', text: `Tre rutor i ${enhet(step.unit)} delar på ${lista(d)}. De siffrorna är upptagna och kan strykas i de andra rutorna.` };
    case 'doltPar': return { title: 'Dolt par', text: `I ${enhet(step.unit)} får ${lista(d)} bara plats i två rutor. Allt annat i de rutorna kan strykas.` };
    case 'doldTrippel': return { title: 'Dold trippel', text: `I ${enhet(step.unit)} får ${lista(d)} bara plats i tre rutor. Allt annat i de rutorna kan strykas.` };
    case 'xWing': {
      const rad = step.line.type === 'rad';
      return { title: 'X-wing', text: `På ${rad ? 'raderna' : 'kolumnerna'} ${step.lines[0] + 1} och ${step.lines[1] + 1} kan ${d[0]} bara stå i samma två ${rad ? 'kolumner' : 'rader'}. Därför kan ${d[0]} strykas i resten av ${rad ? 'kolumnerna' : 'raderna'} ${step.cross[0] + 1} och ${step.cross[1] + 1}.` };
    }
    case 'xyWing': return { title: 'XY-wing', text: `De tre markerade rutorna hänger ihop: vilken siffra mittenrutan än får blir en av de andra två ${d[0]}. Rutor som ser båda kan därför inte vara ${d[0]}.` };
  }
  return { title: 'Tips', text: '' };
}

// ---------- Nya brickor ----------
// Byter siffror, rader, kolumner och riktning. Lösningen förblir entydig och svårigheten densamma,
// så varje sparad bricka räcker till i praktiken oändligt många olika.
export function transform(grid, rng = Math.random) {
  const map = [0, ...shuffle(range(9).map(i => i + 1), rng)];
  const lines = () => shuffle([0, 1, 2], rng).flatMap(b => shuffle([0, 1, 2], rng).map(k => b * 3 + k));
  const r = lines(), c = lines(), flip = rng() < 0.5;
  return range(81).map(i => {
    const y = r[rowOf(i)], x = c[colOf(i)];
    return map[grid[flip ? x * 9 + y : y * 9 + x]];
  });
}

export function createPuzzle(tier, clues, rng) {
  const full = solve(new Array(81).fill(0), 1, rng).solution;
  const g = full.slice();
  let left = 81;
  for (const i of shuffle(range(41), rng)) {
    const j = 80 - i;
    const a = g[i], b = g[j];
    g[i] = 0; g[j] = 0;
    // Lätt och medel får aldrig kräva mer än sin nivå, svårare nivåer gräver så djupt det går.
    const ok = tier <= 1 ? grade(g, tier) !== null : solve(g, 2).count === 1;
    if (!ok) { g[i] = a; g[j] = b; continue; }
    left -= i === j ? 1 : 2;
    if (left <= clues) break;
  }
  return { grid: g, left };
}
