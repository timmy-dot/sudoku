// Snabba kontroller utan webbläsare. Körs av `npm test` och av hooken innan något kallas klart.
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { LEVELS, parse, stringify, solve, grade, transform, hintChain, explain, candidates, apply, bit, conflicts } from '../engine.js';
import { PUZZLES } from '../puzzles.js';
import { readSw, swFiles, stamp, current } from './bygg.mjs';

const root = new URL('../', import.meta.url);
let bad = 0;
const check = (name, problems) => { const n = problems.length; if (n) bad++; console.log(`${n ? 'FEL ' : 'ok  '} ${name}${n ? ': ' + problems.slice(0, 5).join(' | ') + (n > 5 ? ` (+${n - 5})` : '') : ''}`); };
let seed = 7;
const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// Lösaren själv, mot kända facit.
{
  const known = '530070000600195000098000060800060003400803001700020006060000280000419005000080079';
  const facit = '534678912672195348198342567859761423426853791713924856961537284287419635345286179';
  const p = [];
  if (stringify(solve(parse(known)).solution) !== facit) p.push('fel lösning på känd bricka');
  if (solve(parse(known.replace('53', '55'))).count !== 0) p.push('godtar två lika på samma rad');
  if (solve(parse('0'.repeat(81))).count !== 2) p.push('ser inte att tomt bräde har flera lösningar');
  if (grade(parse(known)) > 1) p.push('känd lätt bricka graderas för högt');
  check('lösaren stämmer mot kända facit', p);
}
{
  const p = [], all = new Set();
  for (const [tier, l] of LEVELS.entries()) {
    if (PUZZLES[l].length < 200) p.push(`${l} har bara ${PUZZLES[l].length}`);
    PUZZLES[l].forEach((s, n) => {
      if (!/^\d{81}$/.test(s)) return p.push(`${l} ${n} har fel form`);
      if (all.has(s)) p.push(`${l} ${n} är en dubblett`);
      all.add(s);
      const g = parse(s);
      if (solve(g, 2).count !== 1) p.push(`${l} ${n} har inte exakt en lösning`);
      if (grade(g) !== tier) p.push(`${l} ${n} har fel nivå`);
    });
  }
  check(`${all.size} brickor: en lösning var, rätt nivå, inga dubbletter`, p);
}
{
  const p = [];
  for (const [tier, l] of LEVELS.entries()) for (let n = 0; n < PUZZLES[l].length; n += 3) {
    const g = transform(parse(PUZZLES[l][n]), rng);
    if (solve(g, 2).count !== 1 || grade(g) !== tier) p.push(`${l} ${n}`);
  }
  check('omkastade brickor behåller lösning och nivå', p);
}
{
  const p = [], seen = {};
  let longest = 0;
  for (const l of LEVELS) for (let n = 0; n < PUZZLES[l].length; n += 6) {
    const g = parse(PUZZLES[l][n]), sol = solve(g, 1).solution;
    while (g.includes(0)) {
      const steps = hintChain(g);
      if (!steps) { p.push(`${l} ${n}: inget tips`); break; }
      longest = Math.max(longest, steps.length);
      const s = { grid: g.slice(), cand: candidates(g) };
      for (const st of steps) {
        seen[st.tech] = (seen[st.tech] || 0) + 1;
        const t = explain(st).text;
        if (!t || /undefined|NaN/.test(t)) p.push(`${l} ${n}: trasig text för ${st.tech}: ${t}`);
        for (const [i, d] of st.elim || []) { if (sol[i] === d) p.push(`${l} ${n}: ${st.tech} stryker rätt siffra`); if (!(s.cand[i] & bit(d))) p.push(`${l} ${n}: ${st.tech} stryker inget`); }
        if (!st.place) apply(s, st);
      }
      const { i, d } = steps.at(-1).place;
      if (sol[i] !== d) { p.push(`${l} ${n}: tipset fyller i fel`); break; }
      g[i] = d;
    }
    if (conflicts(g).size) p.push(`${l} ${n}: krock`);
  }
  for (const t of ['endaPlatsen', 'endaSiffran', 'lastILinje', 'lastIBox', 'par', 'doltPar', 'trippel', 'xWing', 'xyWing']) if (!seen[t]) p.push(`tekniken ${t} provades aldrig`);
  check(`tipsen löser ${4 * 50} hela brickor utan ett enda fel (längst ${longest} steg)`, p);
}
{
  const p = [], sw = readSw(), files = swFiles(sw);
  if (current(sw) !== stamp(sw)) p.push('kör `npm run bygg`, annars får mobilerna inte ändringen');
  for (const f of files) if (!existsSync(new URL(f, root))) p.push(`${f} saknas på disk`);
  for (const f of [...readdirSync(root).filter(f => /\.(html|css|js|webmanifest)$/.test(f) && f !== 'sw.js'), ...readdirSync(new URL('ikoner', root)).map(f => 'ikoner/' + f)]) if (!files.includes(f)) p.push(`${f} sparas inte i mobilen`);
  // En enda extern adress räcker för att spelet ska gå sönder på planet.
  for (const f of files.filter(f => !f.endsWith('.png'))) {
    const t = readFileSync(new URL(f, root), 'utf8').replaceAll('http://www.w3.org/2000/svg', '');
    if (/https?:\/\/|@import|url\(\s*['"]?\/\//.test(t)) p.push(`${f} pekar ut på nätet`);
    for (const m of t.matchAll(/(?:src|href)="([^"#]+)"|from '([^']+)'/g)) { const x = (m[1] || m[2]).replace('./', ''); if (!files.includes(x)) p.push(`${f} laddar ${x} som inte sparas`); }
  }
  check('allt spelet laddar sparas i mobilen, inget hämtas utifrån', p);
}
process.exit(bad ? 1 : 0);
