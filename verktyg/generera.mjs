// Skapar brickbanken puzzles.js. Körs på datorn, aldrig i mobilen.
// Samma frö ger samma bank: node verktyg/generera.mjs [antal per nivå] [frö]
import { writeFileSync } from 'node:fs';
import { LEVELS, createPuzzle, grade, stringify } from '../engine.js';

const per = +(process.argv[2] || 300);
let seed = +(process.argv[3] || 20261230);
const rng = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// Antal givna siffror: [minst, mål, högst]
const CLUES = [[36, 38, 40], [28, 30, 33], [22, 24, 29], [22, 23, 29]];
const bank = {};
for (const [tier, level] of LEVELS.entries()) {
  const t0 = Date.now(), found = new Set();
  let tries = 0;
  while (found.size < per) {
    tries++;
    const target = CLUES[tier][1] + Math.floor(rng() * 3) - 1;
    const { grid, left } = createPuzzle(tier, target, rng);
    if (left < CLUES[tier][0] || left > CLUES[tier][2]) continue;
    if (grade(grid) === tier) found.add(stringify(grid));
  }
  bank[level] = [...found];
  console.log(`${level}: ${per} brickor, ${tries} försök, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
const body = LEVELS.map(l => `  ${l}: [\n${bank[l].map(p => `    '${p}',`).join('\n')}\n  ],`).join('\n');
writeFileSync(new URL('../puzzles.js', import.meta.url), `// Genererad av verktyg/generera.mjs, ändra inte för hand.\nexport const PUZZLES = {\n${body}\n};\n`);
