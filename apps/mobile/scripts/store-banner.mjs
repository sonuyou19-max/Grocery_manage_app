/**
 * Google's banner (1024 × 500, no transparency) and its icon (512 × 512).
 *
 *   node scripts/store-banner.mjs
 *
 * Drawn here from shapes, so nothing in it was made by an AI, and without words
 * beyond the name, so one banner does for every language. Written to
 * docs/store/pictures. Needs Playwright, like the tester.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { playwright } from '../tester/phone.mjs';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(APP, '..', '..', 'docs', 'store', 'pictures');
const file = (...p) => readFileSync(join(APP, 'assets', ...p)).toString('base64');

/** One line of a shopping list: a box, ticked or not, and what stands beside it. */
const row = (y, width, done) => `
  <rect x="34" y="${y}" width="30" height="30" rx="9" fill="${done ? '#2F8650' : '#fff'}" stroke="#2F8650" stroke-width="4"/>
  ${done ? `<path d="M41 ${y + 15}l6 7 11-13" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
  <rect x="80" y="${y + 9}" width="${width}" height="12" rx="6" fill="${done ? '#C9D3C4' : '#1B231A'}"/>`;
const paper = (x, y, turn, rows) => `<g transform="translate(${x} ${y}) rotate(${turn})">
  <rect x="-5" y="-5" width="260" height="310" rx="21" fill="#EEF2E4"/><rect width="250" height="300" rx="16" fill="#FFFEFA"/><path d="M0 16a16 16 0 0 1 16-16h218a16 16 0 0 1 16 16v16H0z" fill="#FFC936"/>
  ${[36, 80, 125, 170, 214].map((c) => `<circle cx="${c}" cy="16" r="5" fill="#B98A10"/>`).join('')}${rows}</g>`;

const banner = `<style>
  @font-face { font-family: Korb; src: url(data:font/ttf;base64,${file('fonts', 'SofiaSansCondensed_900Black.ttf')}) }
  * { margin: 0 } svg { display: block }
</style><svg width="1024" height="500" viewBox="0 0 1024 500">
  <rect width="1024" height="500" fill="#EEF2E4"/>
  ${paper(268, 104, -7, row(56, 120, true) + row(104, 92, true))}
  ${paper(512, 82, 6, row(56, 104, true) + row(104, 132, false))}
  <path d="M232 262 C250 96 268 58 330 58 H694 C756 58 774 96 792 262" fill="none" stroke="#2F8650" stroke-width="20"/>
  <path d="M120 238 H904 L872 500 H152 Z" fill="#1F6B3A"/>
  <rect x="96" y="226" width="832" height="36" rx="18" fill="#2F8650"/>
  ${Array.from({ length: 15 }, (_, i) => `<rect x="${170 + i * 47.6}" y="280" width="19" height="19" rx="6" fill="#174F2B"/>`).join('')}
  <text x="512" y="452" text-anchor="middle" font-family="Korb" font-size="168" fill="#fff" letter-spacing="-2">Korb</text>
</svg>`;

mkdirSync(OUT, { recursive: true });
const browser = await playwright().chromium.launch();
const pg = await browser.newPage({ viewport: { width: 1024, height: 500 } });
await pg.setContent(banner);
await pg.evaluate(() => document.fonts.load('168px Korb'));
await pg.screenshot({ path: join(OUT, 'google-banner.jpg'), type: 'jpeg', quality: 95 });
// Out of a canvas, because Google asks for 32 bits and a screenshot of a full square has 24.
const icon = await pg.evaluate(async (data) => {
  const img = new Image();
  img.src = data;
  await img.decode();
  const c = Object.assign(document.createElement('canvas'), { width: 512, height: 512 });
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, 512, 512);
  return c.toDataURL('image/png').split(',')[1];
}, `data:image/png;base64,${file('images', 'icon.png')}`);
writeFileSync(join(OUT, 'google-icon.png'), Buffer.from(icon, 'base64'));
await browser.close();
console.log(`written to ${OUT}`);
