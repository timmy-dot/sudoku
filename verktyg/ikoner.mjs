// Ritar appikonerna. Körs bara när ikonen ska ändras.
import { writeFileSync } from 'node:fs';
import { launch } from './krom.mjs';

const svg = (inner) => {
  let r = '';
  const s = inner / 3, gap = inner * .045, off = (512 - inner) / 2;
  for (let i = 0; i < 9; i++) {
    const x = off + (i % 3) * s + gap / 2, y = off + ((i / 3) | 0) * s + gap / 2, w = s - gap;
    const on = i === 4;
    r += `<rect x="${x}" y="${y}" width="${w}" height="${w}" rx="${w * .2}" fill="#fff" fill-opacity="${on ? 1 : [0, 2, 6, 8].includes(i) ? .3 : .18}"/>`;
    if (on) r += `<text x="256" y="${y + w * .765}" font-family="-apple-system, SF Pro Display, Helvetica" font-weight="700" font-size="${w * .74}" text-anchor="middle" fill="#2459e6">9</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="100%" height="100%"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#4f83ff"/><stop offset="1" stop-color="#1c49cc"/></linearGradient></defs><rect width="512" height="512" fill="url(#g)"/>${r}</svg>`;
};
const chrome = await launch();
try {
  for (const [name, px, inner] of [['180', 180, 370], ['192', 192, 370], ['512', 512, 370], ['512-mask', 512, 300]]) {
    const p = await chrome.page({ width: px, height: px, mobile: false });
    await p.cmd('Emulation.setDeviceMetricsOverride', { width: px, height: px, deviceScaleFactor: 1, mobile: false });
    await p.js(`document.body.style.margin = 0; document.body.innerHTML = ${JSON.stringify(svg(inner))}; document.querySelector('svg').style.cssText = 'display:block;width:${px}px;height:${px}px'`);
    writeFileSync(new URL(`../ikoner/${name}.png`, import.meta.url), await p.shot());
  }
} finally { await chrome.close(); }
