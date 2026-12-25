/**
 * Lets invented people use Korb and writes down what happened.
 *
 *   node tester/run.mjs                 every story
 *   node tester/run.mjs couple recipe   only these
 *   node tester/run.mjs --lang de       phones set to another language; only “wander” knows its way there
 *
 * The report is tester/out/report/index.html, with pictures and films.
 */
import { execFile } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { HERE, OUT, startApp } from './app.mjs';
import { alex, signedIn } from './homes.mjs';
import { Phone, playwright } from './phone.mjs';
import { report, serious } from './report.mjs';
import { Server } from './server.mjs';

const REPORT = join(OUT, 'report');
const LIMIT = 110e3;
const all = readdirSync(join(HERE, 'stories')).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4));
const argv = process.argv.slice(2);
const at = argv.indexOf('--lang');
const language = at < 0 ? 'en' : argv.splice(at, 2)[1];
const names = argv.length ? argv : all;
for (const n of names) if (!all.includes(n)) throw new Error(`no story called ${n}; there are: ${all.join(', ')}`);

const from = Date.now();
const stopApp = await startApp();
const browser = await playwright().chromium.launch();
rmSync(REPORT, { recursive: true, force: true });
mkdirSync(REPORT, { recursive: true });

/** A receipt to photograph: printed by the browser, laid on a table a little crooked. */
async function photographReceipt() {
  const pg = await browser.newPage({ viewport: { width: 620, height: 900 } });
  const rows = [['WEIHENST. H-MILCH 3,5%', ''], ['  2 Stk x 1,19', '2,38 A'], ['BANANEN', '1,69 A'], ['BIO EIER 10ER', '2,99 A'], ['KAFFEE GEMAHLEN', '5,99 A']];
  await pg.setContent(`<body style="margin:0;background:#8a6f52;display:grid;place-items:center;height:100vh"><pre style="background:#fdfcf7;padding:34px 30px;font:19px/29px monospace;transform:rotate(-1.6deg);box-shadow:0 6px 30px #0007;margin:0">        REWE Markt
     Musterstr. 1, Berlin

${rows.map(([a, b]) => a.padEnd(26) + b.padStart(8)).join('\n')}
${'-'.repeat(34)}
SUMME EUR                    13,05
${'='.repeat(34)}
Geg. Karte                   13,05

      Vielen Dank</pre>`);
  const file = join(OUT, 'receipt.jpg');
  await pg.screenshot({ path: file, type: 'jpeg', quality: 80 });
  await pg.close();
  return file;
}
const receiptPhoto = await photographReceipt();

async function tell(name) {
  const { default: story } = await import(`./stories/${name}.mjs`);
  const server = new Server();
  const phones = [];
  const began = Date.now();
  const phone = async (who, { holds, ai, ...o } = {}) => {
    const have = holds === 'guest' ? signedIn(server, null, { language }) : holds ? signedIn(server, holds, { language, ai }) : null;
    const p = await Phone.open(browser, server, { name: who, out: join(REPORT, name), language, holds: have, ...o });
    phones.push(p);
    return p;
  };
  let end;
  let ended = null;
  try {
    await Promise.race([
      story.run({ phone, server, receiptPhoto, language, alex: (o) => alex(server, o) }),
      new Promise((_, no) => (end = setTimeout(() => no(new Error(`still not finished after ${LIMIT / 1000} seconds`)), LIMIT))),
    ]);
  } catch (e) {
    if (!e.told) ended = String(e.message ?? e).split('\n')[0];
  }
  clearTimeout(end);
  for (const p of phones) await p.close().catch(() => {});
  const r = {
    name, title: story.title, person: story.person, promise: story.promise, seconds: (Date.now() - began) / 1000,
    steps: phones.flatMap((p) => p.steps).sort((a, b) => a.at - b.at),
    findings: phones.flatMap((p) => p.findings), films: [], log: server.log.length,
  };
  if (ended) r.findings.push({ kind: 'stuck', text: ended, step: r.steps.at(-1)?.title ?? 'the start', phone: '' });
  r.ok = r.steps.length > 0 && !r.findings.some(serious);
  for (const p of phones) {
    if (!p.film) continue;
    const file = `${name}/${p.name}.mp4`;
    // H.264 plays everywhere, also on an iPhone.
    const made = await promisify(execFile)('ffmpeg', ['-v', 'error', '-y', '-i', p.film, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', join(REPORT, file)]).then(() => true, () => false);
    if (made) rmSync(p.film, { force: true });
    r.films.push({ who: p.name, file: made ? file : `${name}/${p.film.split(/[\\/]/).pop()}` });
  }
  console.log(`${r.ok ? 'ok   ' : 'LOOK '} ${name.padEnd(12)} ${r.steps.filter((s) => s.ok).length}/${r.steps.length} steps  ${r.seconds.toFixed(0)} s`);
  for (const f of r.findings) console.log(`        ${f.kind}: ${f.text}\n           while: ${f.step}${f.phone ? ` (${f.phone})` : ''}`);
  return r;
}

const queue = [...names].sort((a, b) => (b === 'wander') - (a === 'wander') || (b === 'couple') - (a === 'couple'));
const results = [];
const hands = Math.max(1, Math.min(4, (availableParallelism?.() ?? cpus().length)));
await Promise.all(Array.from({ length: hands }, async () => {
  for (let n; (n = queue.shift()); ) results.push(await tell(n));
}));
results.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
await browser.close();
stopApp();

writeFileSync(join(REPORT, 'result.json'), JSON.stringify(results, null, 1));
writeFileSync(join(REPORT, 'index.html'), report(results, { language, seconds: (Date.now() - from) / 1000 }));
const bad = results.filter((r) => !r.ok);
console.log(`\n${results.length - bad.length} of ${results.length} stories went as they should, ${((Date.now() - from) / 1000).toFixed(0)} s\nreport: ${join(REPORT, 'index.html')}`);
process.exitCode = bad.length ? 1 : 0;
