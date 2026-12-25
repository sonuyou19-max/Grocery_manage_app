/**
 * What people read before they install Korb.
 *
 * The translated texts went on describing a swipe that had been taken out of the
 * app, and offered a subscription nobody could buy. Apple refuses both
 * (guidelines 2.3.1 and 2.3.10), and the stores cut a field that is too long.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const STORE = join(ROOT, 'docs', 'store');
let failures = 0;
const check = (name, ok, detail = '') => {
  if (ok) return console.log(`ok   ${name}`);
  failures += 1;
  console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`);
};

const LANGUAGES = ['de', 'en', 'es', 'fr', 'it', 'nl', 'pl'];
const LIMITS = {
  Title: 30, 'Subtitle (Apple)': 30, 'Short description (Google)': 80, 'Promotional text (Apple)': 170,
  'Keywords (Apple)': 100, 'What’s new': 500, Description: 4000,
};
const read = (l) => {
  const parts = readFileSync(join(STORE, 'texts', `${l}.md`), 'utf8').replace(/\r\n/g, '\n').split(/^## /m).slice(1);
  return Object.fromEntries(parts.map((p) => [p.slice(0, p.indexOf('\n')), p.slice(p.indexOf('\n') + 1).trim()]));
};
check('one file per language of the app',
  readdirSync(join(STORE, 'texts')).sort().join() === LANGUAGES.map((l) => `${l}.md`).join());

const texts = Object.fromEntries(LANGUAGES.map((l) => [l, read(l)]));
const bullets = (t) => t.Description.split('\n').filter((x) => x.startsWith('• ')).length;
for (const [l, t] of Object.entries(texts)) {
  const long = Object.entries(LIMITS).filter(([k, max]) => !t[k] || [...t[k]].length > max);
  check(`${l}: every field is there and fits`, long.length === 0,
    long.map(([k, max]) => `${k}: ${t[k] ? [...t[k]].length : 'missing'}, at most ${max}`).join('; '));
  const all = Object.values(t).join('\n');
  check(`${l}: no store, no phone maker, nothing for sale`,
    !/Google|Android|Apple|App ?Store|Play Store|iPhone|Korb Plus|Abo\b|abonnement|abbonamento|suscripci|subskrypcj|subscription/i.test(all));
  check(`${l}: says as much as the others`, bullets(t) === bullets(texts.en));
  check(`${l}: says that Korb asks before using an AI`, /\b(AI|KI|IA)\b/.test(t.Description));
  const words = t['Keywords (Apple)'].split(',');
  const title = t.Title.toLowerCase().split(/[^\p{L}]+/u);
  check(`${l}: no keyword twice, none that the title already has`,
    new Set(words).size === words.length && !words.some((w) => title.includes(w) || w !== w.trim()),
    words.filter((w) => title.includes(w)).join());
}

/* ------------------------------------------- the reviewers' way in */

const access = readFileSync(join(ROOT, 'apps', 'mobile', 'src', 'lib', 'review-access.ts'), 'utf8');
const email = access.match(/REVIEW_EMAIL = '([^']+)'/)?.[1] ?? '?';
check('the app, the guide and the sample data mean the same account',
  readFileSync(join(STORE, 'REVIEW.md'), 'utf8').includes(email) &&
    readFileSync(join(ROOT, 'supabase', 'review-account.sql'), 'utf8').includes(email));
// The repository is public. The code belongs in the dashboard and the forms.
check('the code itself is in none of them', !/\b\d{10}\b/.test(
  access + readFileSync(join(STORE, 'REVIEW.md'), 'utf8').replace('1234567890', '') +
    readFileSync(join(ROOT, 'supabase', 'review-account.sql'), 'utf8')));
for (const page of ['privacy', 'support', 'delete-account']) {
  check(`the page the forms point to exists: ${page}`,
    readFileSync(join(STORE, 'FORMS.md'), 'utf8').includes(`https://korb.app/${page}/`) &&
      existsSync(join(ROOT, 'site', page, 'index.html')));
}

/* ----------------------------------------------------- Google's icon */

const png = readFileSync(join(STORE, 'pictures', 'google-icon.png'));
check('Google’s icon is 512 × 512 with 32 bits', png.readUInt32BE(16) === 512 && png.readUInt32BE(20) === 512 && png[24] === 8 && png[25] === 6);
check('Google’s icon is under 1 MB', png.length < 1024 * 1024);

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
