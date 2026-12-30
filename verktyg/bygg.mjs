// Stämplar sw.js med ett fingeravtryck av alla filer. Utan ny stämpel hämtar mobilerna aldrig en ändring.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const VERSION_ROW = /const VERSION = '([^']*)';/;
export const readSw = () => readFileSync(new URL('sw.js', root), 'utf8');
export const swFiles = sw => [...sw.match(/const FILES = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => (m[1] === './' ? 'index.html' : m[1]));
export function stamp(sw = readSw()) {
  const h = createHash('sha256').update(sw.replace(VERSION_ROW, ''));
  for (const f of swFiles(sw)) h.update(f).update(readFileSync(new URL(f, root)));
  return h.digest('hex').slice(0, 10);
}
export const current = sw => sw.match(VERSION_ROW)[1];
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const sw = readSw(), v = stamp(sw);
  if (current(sw) === v) console.log('Oförändrad version', v);
  else { writeFileSync(new URL('sw.js', root), sw.replace(VERSION_ROW, `const VERSION = '${v}';`)); console.log('Ny version', v); }
}
